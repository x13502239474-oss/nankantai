import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { StateMessage } from '../components/StateMessage'
import { TeamBadge } from '../components/TeamBadge'
import { recordBrowseHistory } from '../hooks/useBrowseHistory'
import { footballDataService } from '../services'
import type {
  League,
  LineupPlayer,
  Match,
  MatchEventType,
  Team,
} from '../types/football'
import { formatDateTime } from '../utils/time'
import './MatchDetailPage.css'

const EVENT_LABELS: Record<MatchEventType, string> = {
  goal: '进球',
  yellow: '黄牌',
  red: '红牌',
  sub: '换人',
}

type DetailTab =
  | 'live'
  | 'lineups'
  | 'stats'
  | 'analysis'
  | 'report'
  | 'discussion'

interface LocalFanComment {
  id: string
  author: string
  content: string
  createdAt: string
  likes: number
}

function commentStorageKey(matchId: string): string {
  return `nankantai:match_comments:${matchId}`
}

function readLocalComments(matchId: string): LocalFanComment[] {
  try {
    const raw = window.localStorage.getItem(commentStorageKey(matchId))
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as LocalFanComment[]) : []
  } catch {
    return []
  }
}

function writeLocalComments(matchId: string, list: LocalFanComment[]) {
  try {
    window.localStorage.setItem(commentStorageKey(matchId), JSON.stringify(list))
  } catch {
    // 忽略异常
  }
}

/** 按阵型字符串（如 4-2-3-1）把 11 名首发分组为 [门将, 后卫线, 中场线..., 前锋线] */
function groupStartersByFormation(
  starters: LineupPlayer[],
  formation?: string,
): LineupPlayer[][] {
  if (starters.length === 0) return []
  const sorted = [...starters].sort(
    (a, b) => (a.formationPlace ?? 99) - (b.formationPlace ?? 99),
  )

  const nums = (formation || '')
    .split('-')
    .map((n) => Number(n.trim()))
    .filter((n) => Number.isFinite(n) && n > 0)

  const sum = nums.reduce((acc, n) => acc + n, 0)
  const lineSizes =
    nums.length >= 2 && sum === sorted.length - 1 ? [1, ...nums] : [1, 4, 3, 3]

  const rows: LineupPlayer[][] = []
  let cursor = 0
  for (const size of lineSizes) {
    if (cursor >= sorted.length) break
    rows.push(sorted.slice(cursor, cursor + size))
    cursor += size
  }
  if (cursor < sorted.length) {
    rows.push(sorted.slice(cursor))
  }
  return rows
}

function shortPlayerLabel(name: string): string {
  const parts = name.trim().split(/\s+/)
  if (parts.length <= 1) return name.slice(0, 8)
  return parts[parts.length - 1].slice(0, 10)
}

/** 常见豪门球队直达虎扑足球专区映射，其他球队自动回退虎扑精准搜索 */
const HUPU_TEAM_FORUM_URL: Record<string, string> = {
  阿森纳: 'https://bbs.hupu.com/arsenal',
  曼城: 'https://bbs.hupu.com/mancity',
  利物浦: 'https://bbs.hupu.com/liverpool',
  曼联: 'https://bbs.hupu.com/manutd',
  切尔西: 'https://bbs.hupu.com/chelsea',
  热刺: 'https://bbs.hupu.com/hotspur',
  皇家马德里: 'https://bbs.hupu.com/realmadrid',
  巴塞罗那: 'https://bbs.hupu.com/barcelona',
  马德里竞技: 'https://bbs.hupu.com/atletico',
  国际米兰: 'https://bbs.hupu.com/inter',
  AC米兰: 'https://bbs.hupu.com/acmilan',
  尤文图斯: 'https://bbs.hupu.com/juventus',
  拜仁慕尼黑: 'https://bbs.hupu.com/bayern',
  多特蒙德: 'https://bbs.hupu.com/bvb',
  巴黎圣日耳曼: 'https://bbs.hupu.com/psg',
  中国: 'https://bbs.hupu.com/china-soccer',
}

function getHupuForumUrl(teamName: string): string {
  return (
    HUPU_TEAM_FORUM_URL[teamName] ??
    `https://m.hupu.com/search?q=${encodeURIComponent(teamName)}`
  )
}

function getTiebaUrl(teamName: string): string {
  return `https://tieba.baidu.com/f?kw=${encodeURIComponent(teamName)}`
}

/** 比赛详情页：文字直播 / 首发阵型图 / 技术统计 / 比赛分析 / 比赛战报 / 球迷讨论 */
export function MatchDetailPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()

  const [match, setMatch] = useState<Match | null>(null)
  const [leagueMap, setLeagueMap] = useState<Map<string, League>>(new Map())
  const [teamMap, setTeamMap] = useState<Map<string, Team>>(new Map())
  const [activeTab, setActiveTab] = useState<DetailTab>('live')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // 球迷本地讨论区状态
  const [localComments, setLocalComments] = useState<LocalFanComment[]>([])
  const [commentInput, setCommentInput] = useState('')

  const loadDetail = useCallback(async () => {
    if (!id) {
      setMatch(null)
      setLoading(false)
      return
    }
    setLoading(true)
    setError(null)
    try {
      const [foundMatch, leagues] = await Promise.all([
        footballDataService.getMatchById(id),
        footballDataService.getLeagues(),
      ])
      const teams = await footballDataService.getTeams()
      const lMap = new Map(leagues.map((l) => [l.id, l]))
      const tMap = new Map(teams.map((t) => [t.id, t]))
      setMatch(foundMatch)
      setLeagueMap(lMap)
      setTeamMap(tMap)
      setLocalComments(readLocalComments(id))

      if (foundMatch) {
        const hName = tMap.get(foundMatch.homeTeamId)?.name ?? '主队'
        const aName = tMap.get(foundMatch.awayTeamId)?.name ?? '客队'
        const lName = lMap.get(foundMatch.leagueId)?.name ?? foundMatch.leagueId
        const scoreStr =
          foundMatch.status === 'scheduled'
            ? 'VS'
            : `${foundMatch.homeScore ?? 0} - ${foundMatch.awayScore ?? 0}`
        recordBrowseHistory({
          type: 'match',
          id: foundMatch.id,
          title: `${hName} ${scoreStr} ${aName}`,
          subtitle: `${lName} · ${formatDateTime(foundMatch.kickoff)}`,
        })
      }
    } catch {
      setError('比赛详情加载失败，请稍后重试')
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => {
    window.scrollTo(0, 0)
    void loadDetail()
  }, [loadDetail])

  const handleBack = () => {
    if (window.history.length > 1) {
      navigate(-1)
    } else {
      navigate('/matches')
    }
  }

  const handlePostComment = (e: React.FormEvent) => {
    e.preventDefault()
    if (!id || !commentInput.trim()) return
    const nextItem: LocalFanComment = {
      id: `c_${Date.now()}`,
      author: '南看台球迷',
      content: commentInput.trim(),
      createdAt: new Date().toLocaleTimeString('zh-CN', {
        hour: '2-digit',
        minute: '2-digit',
      }),
      likes: 0,
    }
    const nextList = [nextItem, ...localComments]
    setLocalComments(nextList)
    writeLocalComments(id, nextList)
    setCommentInput('')
  }

  const handleLikeComment = (commentId: string) => {
    if (!id) return
    const nextList = localComments.map((c) =>
      c.id === commentId ? { ...c, likes: c.likes + 1 } : c,
    )
    setLocalComments(nextList)
    writeLocalComments(id, nextList)
  }

  const sortedEvents = match
    ? [...match.events].sort((a, b) => a.minute - b.minute)
    : []

  const homeName = match
    ? (teamMap.get(match.homeTeamId)?.name ?? match.homeTeamId)
    : ''
  const awayName = match
    ? (teamMap.get(match.awayTeamId)?.name ?? match.awayTeamId)
    : ''
  const leagueName = match
    ? (leagueMap.get(match.leagueId)?.name ?? match.leagueId)
    : ''

  const homePitchRows = match?.lineups
    ? groupStartersByFormation(
        match.lineups.home.starters,
        match.lineups.home.formation,
      )
    : []
  const awayPitchRows = match?.lineups
    ? groupStartersByFormation(
        match.lineups.away.starters,
        match.lineups.away.formation,
      ).reverse()
    : []

  const tabs: Array<{ key: DetailTab; label: string }> = [
    { key: 'live', label: '文字直播' },
    { key: 'lineups', label: '首发阵型' },
    { key: 'stats', label: '技术统计' },
    { key: 'analysis', label: '比赛分析' },
    { key: 'report', label: '比赛战报' },
    { key: 'discussion', label: '球迷讨论' },
  ]

  return (
    <section>
      <header className="page-header detail-header">
        <button
          type="button"
          className="back-btn"
          onClick={handleBack}
          aria-label="返回赛程列表"
        >
          <svg
            className="back-icon"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="m15 18-6-6 6-6" />
          </svg>
          <span>返回</span>
        </button>
        <h1 className="detail-header-title">比赛详情</h1>
      </header>

      <div className="page-content">
        {loading && <StateMessage type="loading" title="正在加载比赛数据..." />}

        {!loading && error && (
          <StateMessage
            type="error"
            title={error}
            actionLabel="重新加载"
            onAction={loadDetail}
          />
        )}

        {!loading && !error && !match && (
          <StateMessage
            type="empty"
            title="未找到该场比赛"
            description="比赛信息不存在或链接有误"
            actionLabel="返回比赛列表"
            onAction={() => navigate('/matches')}
          />
        )}

        {!loading && !error && match && (
          <>
            <div className="scoreboard-card">
              <div className="scoreboard-top">
                <span>{leagueName}</span>
                <time dateTime={match.kickoff}>
                  {formatDateTime(match.kickoff)}
                </time>
              </div>

              <div className="scoreboard-main">
                <div className="scoreboard-side">
                  <TeamBadge
                    teamId={match.homeTeamId}
                    teamName={homeName}
                    size="lg"
                  />
                  <span className="scoreboard-team-name">{homeName}</span>
                  <span className="scoreboard-team-role">主队</span>
                </div>

                <div className="scoreboard-center">
                  {match.status === 'scheduled' ? (
                    <>
                      <span className="scoreboard-vs">VS</span>
                      <span className="match-status">未开始</span>
                    </>
                  ) : match.status === 'live' ? (
                    <>
                      <span className="scoreboard-score scoreboard-score--live">
                        {match.homeScore} - {match.awayScore}
                      </span>
                      <span className="match-status match-status--live">
                        {match.statusDetail
                          ? `进行中 ${match.statusDetail}`
                          : '进行中'}
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="scoreboard-score">
                        {match.homeScore} - {match.awayScore}
                      </span>
                      <span className="match-status">已结束</span>
                    </>
                  )}
                </div>

                <div className="scoreboard-side">
                  <TeamBadge
                    teamId={match.awayTeamId}
                    teamName={awayName}
                    size="lg"
                  />
                  <span className="scoreboard-team-name">{awayName}</span>
                  <span className="scoreboard-team-role">客队</span>
                </div>
              </div>
            </div>

            <div
              className="detail-tabs-scroll"
              role="tablist"
              aria-label="比赛详情板块"
            >
              {tabs.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === tab.key}
                  className={`detail-tab-pill${activeTab === tab.key ? ' active' : ''}`}
                  onClick={() => setActiveTab(tab.key)}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* 1. 文字直播 + 关键事件 */}
            {activeTab === 'live' && (
              <div className="detail-stack">
                <div className="timeline-card">
                  <h2 className="timeline-heading">
                    关键事件（{sortedEvents.length}）
                  </h2>
                  {sortedEvents.length === 0 ? (
                    <p className="timeline-empty">
                      {match.status === 'scheduled'
                        ? '比赛尚未开始，开赛后自动更新关键事件'
                        : '暂无关键事件记录'}
                    </p>
                  ) : (
                    <ol className="timeline-list">
                      {sortedEvents.map((event, index) => {
                        const isHome = event.teamId === match.homeTeamId
                        const teamName =
                          teamMap.get(event.teamId)?.name ?? event.teamId
                        return (
                          <li
                            key={`${event.minute}-${event.type}-${index}`}
                            className="timeline-item"
                          >
                            <span className="timeline-minute">
                              {event.minute}&apos;
                            </span>
                            <span
                              className={`timeline-badge timeline-badge--${event.type}`}
                            >
                              {EVENT_LABELS[event.type]}
                            </span>
                            <div className="timeline-info">
                              <span className="timeline-player">
                                {event.playerName}
                              </span>
                              <span className="timeline-team">
                                {teamName}（{isHome ? '主队' : '客队'}）
                              </span>
                            </div>
                          </li>
                        )
                      })}
                    </ol>
                  )}
                </div>

                <div className="timeline-card">
                  <h2 className="timeline-heading">实时文字直播</h2>
                  {!match.commentary || match.commentary.length === 0 ? (
                    <p className="timeline-empty">
                      {match.status === 'scheduled'
                        ? '开赛后将在这里同步实时中文文字直播'
                        : '本场暂无文字直播解说'}
                    </p>
                  ) : (
                    <ol className="commentary-list">
                      {match.commentary.map((item, idx) => (
                        <li
                          key={idx}
                          className={`commentary-item${item.isKey ? ' commentary-item--key' : ''}`}
                        >
                          <span className="commentary-min">{item.minute}</span>
                          <p className="commentary-text">{item.text}</p>
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              </div>
            )}

            {/* 2. 首发阵型图 + 双方阵容 */}
            {activeTab === 'lineups' && (
              <div className="lineups-wrap">
                {!match.lineups ? (
                  <div className="timeline-card">
                    <p className="timeline-empty">
                      暂无首发阵型数据（通常在赛前约 1 小时公布）
                    </p>
                  </div>
                ) : (
                  <>
                    {/* 可视化绿茵阵型图 */}
                    <div className="pitch-card">
                      <div className="pitch-team-bar">
                        <span>
                          {homeName}（主）{match.lineups.home.formation ?? ''}
                        </span>
                      </div>
                      <div className="pitch-field">
                        <div className="pitch-half pitch-half--home">
                          {homePitchRows.map((row, rIdx) => (
                            <div key={rIdx} className="pitch-row">
                              {row.map((p) => (
                                <div key={p.id} className="pitch-player">
                                  <span className="pitch-dot pitch-dot--home">
                                    {p.jersey}
                                  </span>
                                  <span className="pitch-name">
                                    {shortPlayerLabel(p.name)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          ))}
                        </div>
                        <div className="pitch-midline" />
                        <div className="pitch-half pitch-half--away">
                          {awayPitchRows.map((row, rIdx) => (
                            <div key={rIdx} className="pitch-row">
                              {row.map((p) => (
                                <div key={p.id} className="pitch-player">
                                  <span className="pitch-dot pitch-dot--away">
                                    {p.jersey}
                                  </span>
                                  <span className="pitch-name">
                                    {shortPlayerLabel(p.name)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          ))}
                        </div>
                      </div>
                      <div className="pitch-team-bar pitch-team-bar--away">
                        <span>
                          {awayName}（客）{match.lineups.away.formation ?? ''}
                        </span>
                      </div>
                    </div>

                    <div className="lineup-card">
                      <div className="lineup-header-row">
                        <div className="lineup-team-head">
                          <span className="lineup-team-name">{homeName}</span>
                          {match.lineups.home.formation && (
                            <span className="lineup-formation">
                              {match.lineups.home.formation}
                            </span>
                          )}
                        </div>
                        <div className="lineup-team-head lineup-team-head--away">
                          <span className="lineup-team-name">{awayName}</span>
                          {match.lineups.away.formation && (
                            <span className="lineup-formation">
                              {match.lineups.away.formation}
                            </span>
                          )}
                        </div>
                      </div>

                      <h3 className="lineup-sub-heading">首发名单</h3>
                      <div className="lineup-grid">
                        <ul className="lineup-col">
                          {match.lineups.home.starters.map((p) => (
                            <li key={p.id} className="lineup-player">
                              <span className="lineup-jersey">{p.jersey}</span>
                              <div className="lineup-player-text">
                                <span className="lineup-player-name">
                                  {p.name}
                                </span>
                                {p.position && (
                                  <span className="lineup-player-pos">
                                    {p.position}
                                  </span>
                                )}
                              </div>
                            </li>
                          ))}
                        </ul>

                        <ul className="lineup-col">
                          {match.lineups.away.starters.map((p) => (
                            <li key={p.id} className="lineup-player">
                              <span className="lineup-jersey lineup-jersey--away">
                                {p.jersey}
                              </span>
                              <div className="lineup-player-text">
                                <span className="lineup-player-name">
                                  {p.name}
                                </span>
                                {p.position && (
                                  <span className="lineup-player-pos">
                                    {p.position}
                                  </span>
                                )}
                              </div>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>

                    {(match.lineups.home.substitutes.length > 0 ||
                      match.lineups.away.substitutes.length > 0) && (
                      <div className="lineup-card">
                        <h3 className="lineup-sub-heading">替补席</h3>
                        <div className="lineup-grid">
                          <ul className="lineup-col">
                            {match.lineups.home.substitutes.map((p) => (
                              <li key={p.id} className="lineup-player">
                                <span className="lineup-jersey lineup-jersey--sub">
                                  {p.jersey}
                                </span>
                                <div className="lineup-player-text">
                                  <span className="lineup-player-name">
                                    {p.name}
                                  </span>
                                  {p.position && (
                                    <span className="lineup-player-pos">
                                      {p.position}
                                    </span>
                                  )}
                                </div>
                              </li>
                            ))}
                          </ul>

                          <ul className="lineup-col">
                            {match.lineups.away.substitutes.map((p) => (
                              <li key={p.id} className="lineup-player">
                                <span className="lineup-jersey lineup-jersey--sub">
                                  {p.jersey}
                                </span>
                                <div className="lineup-player-text">
                                  <span className="lineup-player-name">
                                    {p.name}
                                  </span>
                                  {p.position && (
                                    <span className="lineup-player-pos">
                                      {p.position}
                                    </span>
                                  )}
                                </div>
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* 3. 技术统计 */}
            {activeTab === 'stats' && (
              <div className="timeline-card">
                <div className="stats-header">
                  <span className="stats-team-label">{homeName}</span>
                  <h2 className="timeline-heading stats-center-title">
                    {match.status === 'scheduled' ? '赛季攻防对比' : '全场技术统计'}
                  </h2>
                  <span className="stats-team-label stats-team-label--away">
                    {awayName}
                  </span>
                </div>
                {!match.stats || match.stats.length === 0 ? (
                  <p className="timeline-empty">暂无技术统计数据</p>
                ) : (
                  <div className="stats-list">
                    {match.stats.map((item) => (
                      <div key={item.label} className="stat-row">
                        <div className="stat-numbers">
                          <span className="stat-val stat-val--home">
                            {item.homeValue}
                          </span>
                          <span className="stat-label">{item.label}</span>
                          <span className="stat-val stat-val--away">
                            {item.awayValue}
                          </span>
                        </div>
                        <div className="stat-bar">
                          <div
                            className="stat-bar-home"
                            style={{ width: `${item.homePct}%` }}
                          />
                          <div
                            className="stat-bar-away"
                            style={{ width: `${item.awayPct}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* 4. 比赛分析 */}
            {activeTab === 'analysis' && (
              <div className="detail-stack">
                {(match.analysis?.venue || match.analysis?.oddsSummary) && (
                  <div className="timeline-card">
                    <h2 className="timeline-heading">比赛信息与指数</h2>
                    {match.analysis.venue && (
                      <div className="analysis-info-row">
                        <span className="analysis-info-key">比赛球场</span>
                        <span className="analysis-info-val">
                          {match.analysis.venue}
                        </span>
                      </div>
                    )}
                    {match.analysis.oddsSummary && (
                      <div className="analysis-info-row">
                        <span className="analysis-info-key">机构参考</span>
                        <span className="analysis-info-val">
                          {match.analysis.oddsSummary}
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {(match.analysis?.homeStanding ||
                  match.analysis?.awayStanding) && (
                  <div className="timeline-card">
                    <h2 className="timeline-heading">联赛排名对比</h2>
                    <div className="standing-compare-grid">
                      <div className="standing-box">
                        <span className="standing-box-name">{homeName}</span>
                        <span className="standing-box-rank">
                          第 {match.analysis.homeStanding?.rank ?? '-'} 名
                        </span>
                        <span className="standing-box-meta">
                          {match.analysis.homeStanding?.points ?? 0} 分 ·{' '}
                          {match.analysis.homeStanding?.record ?? '-'}
                        </span>
                      </div>
                      <div className="standing-box">
                        <span className="standing-box-name">{awayName}</span>
                        <span className="standing-box-rank">
                          第 {match.analysis.awayStanding?.rank ?? '-'} 名
                        </span>
                        <span className="standing-box-meta">
                          {match.analysis.awayStanding?.points ?? 0} 分 ·{' '}
                          {match.analysis.awayStanding?.record ?? '-'}
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                <div className="timeline-card">
                  <h2 className="timeline-heading">双方近 5 场战绩</h2>
                  {(!match.analysis?.homeRecent.length &&
                    !match.analysis?.awayRecent.length) ? (
                    <p className="timeline-empty">暂无近期战绩数据</p>
                  ) : (
                    <div className="recent-wrap">
                      <div className="recent-team-block">
                        <h3 className="recent-team-title">{homeName}（主）</h3>
                        <ul className="recent-list">
                          {match.analysis.homeRecent.map((g, idx) => (
                            <li key={idx} className="recent-item">
                              <span
                                className={`recent-badge recent-badge--${g.result}`}
                              >
                                {g.result === 'W'
                                  ? '胜'
                                  : g.result === 'D'
                                    ? '平'
                                    : '负'}
                              </span>
                              <span className="recent-opp">vs {g.opponent}</span>
                              <span className="recent-score">{g.score}</span>
                              <span className="recent-date">{g.date}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                      <div className="recent-team-block">
                        <h3 className="recent-team-title">{awayName}（客）</h3>
                        <ul className="recent-list">
                          {match.analysis.awayRecent.map((g, idx) => (
                            <li key={idx} className="recent-item">
                              <span
                                className={`recent-badge recent-badge--${g.result}`}
                              >
                                {g.result === 'W'
                                  ? '胜'
                                  : g.result === 'D'
                                    ? '平'
                                    : '负'}
                              </span>
                              <span className="recent-opp">vs {g.opponent}</span>
                              <span className="recent-score">{g.score}</span>
                              <span className="recent-date">{g.date}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* 5. 比赛战报（纯国内虎扑/直播吧/微博中文战报与大V点评） */}
            {activeTab === 'report' && (
              <div className="detail-stack">
                <div className="timeline-card">
                  <h2 className="timeline-heading">
                    虎扑 / 直播吧 / 微博 中文赛事战报
                  </h2>
                  {!match.discussions || match.discussions.length === 0 ? (
                    <p className="timeline-empty">
                      {match.status === 'scheduled'
                        ? '比赛尚未结束，完场后将同步虎扑、直播吧与微博中文战报'
                        : '暂未抓取到本场中文战报，可前往下方双方专区查看'}
                    </p>
                  ) : (
                    <div className="discussion-links">
                      {match.discussions.map((thread) => (
                        <a
                          key={thread.id}
                          href={thread.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="discussion-thread"
                        >
                          <span
                            className={`platform-badge platform-badge--${thread.platform === '虎扑' ? 'hupu' : thread.platform === '微博' ? 'weibo' : 'zhibo8'}`}
                          >
                            {thread.platform}
                          </span>
                          <span className="discussion-thread-title">
                            {thread.title}
                          </span>
                          <span className="discussion-arrow">↗</span>
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* 6. 球迷讨论（虎扑双方专区 + 百度贴吧双方吧 + 虎扑/直播吧热帖 + 南看台聊球） */}
            {activeTab === 'discussion' && (
              <div className="detail-stack">
                <div className="timeline-card">
                  <h2 className="timeline-heading">双方球迷专区直达</h2>
                  <div className="forum-shortcuts-grid">
                    <a
                      href={getHupuForumUrl(homeName)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="forum-shortcut-card"
                    >
                      <span className="platform-badge platform-badge--hupu">
                        虎扑专区
                      </span>
                      <span className="forum-shortcut-name">
                        {homeName}专区 ↗
                      </span>
                    </a>
                    <a
                      href={getHupuForumUrl(awayName)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="forum-shortcut-card"
                    >
                      <span className="platform-badge platform-badge--hupu">
                        虎扑专区
                      </span>
                      <span className="forum-shortcut-name">
                        {awayName}专区 ↗
                      </span>
                    </a>
                    <a
                      href={getTiebaUrl(homeName)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="forum-shortcut-card"
                    >
                      <span className="platform-badge platform-badge--tieba">
                        百度贴吧
                      </span>
                      <span className="forum-shortcut-name">
                        {homeName}吧 ↗
                      </span>
                    </a>
                    <a
                      href={getTiebaUrl(awayName)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="forum-shortcut-card"
                    >
                      <span className="platform-badge platform-badge--tieba">
                        百度贴吧
                      </span>
                      <span className="forum-shortcut-name">
                        {awayName}吧 ↗
                      </span>
                    </a>
                  </div>
                </div>

                <div className="timeline-card">
                  <h2 className="timeline-heading">
                    虎扑 / 直播吧 / 微博 球迷热议
                  </h2>
                  {!match.discussions || match.discussions.length === 0 ? (
                    <p className="timeline-empty">暂无关联平台热帖</p>
                  ) : (
                    <div className="discussion-links">
                      {match.discussions.map((thread) => (
                        <a
                          key={thread.id}
                          href={thread.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="discussion-thread"
                        >
                          <span
                            className={`platform-badge platform-badge--${thread.platform === '虎扑' ? 'hupu' : thread.platform === '微博' ? 'weibo' : 'zhibo8'}`}
                          >
                            {thread.platform}
                          </span>
                          <span className="discussion-thread-title">
                            {thread.title}
                          </span>
                          <span className="discussion-arrow">↗</span>
                        </a>
                      ))}
                    </div>
                  )}
                </div>

                <div className="timeline-card">
                  <h2 className="timeline-heading">
                    南看台聊球区（{localComments.length}）
                  </h2>
                  <form className="comment-form" onSubmit={handlePostComment}>
                    <input
                      type="text"
                      className="comment-input"
                      placeholder={`聊聊 ${homeName} vs ${awayName} 这场比赛...`}
                      value={commentInput}
                      onChange={(e) => setCommentInput(e.target.value)}
                      maxLength={200}
                    />
                    <button
                      type="submit"
                      className="comment-submit"
                      disabled={!commentInput.trim()}
                    >
                      发送
                    </button>
                  </form>

                  {localComments.length === 0 ? (
                    <p className="timeline-empty">
                      还没有球迷发言，快来抢占沙发吧
                    </p>
                  ) : (
                    <ul className="comment-list">
                      {localComments.map((c) => (
                        <li key={c.id} className="comment-item">
                          <div className="comment-top">
                            <span className="comment-author">{c.author}</span>
                            <span className="comment-time">{c.createdAt}</span>
                          </div>
                          <p className="comment-content">{c.content}</p>
                          <button
                            type="button"
                            className="comment-like-btn"
                            onClick={() => handleLikeComment(c.id)}
                          >
                            👍 {c.likes}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  )
}
