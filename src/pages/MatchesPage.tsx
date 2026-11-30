import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { StateMessage } from '../components/StateMessage'
import { TeamBadge } from '../components/TeamBadge'
import { useFollowedTeams } from '../hooks/useFollowedTeams'
import { footballDataService } from '../services'
import type { League, Match, Team } from '../types/football'
import {
  formatDateTabLabel,
  formatKickoffTime,
  getTodayDateKey,
} from '../utils/time'
import './MatchesPage.css'

type MatchScope = 'hot' | 'all' | 'following'

/** 热门板块精选焦点球队（对标虎扑热门赛程） */
const HOT_TEAM_NAMES = new Set([
  '阿森纳',
  '曼城',
  '利物浦',
  '切尔西',
  '曼联',
  '热刺',
  '纽卡斯尔',
  '皇家马德里',
  '巴塞罗那',
  '马德里竞技',
  '国际米兰',
  'AC米兰',
  '尤文图斯',
  '那不勒斯',
  '罗马',
  '拜仁慕尼黑',
  '多特蒙德',
  '勒沃库森',
  '巴黎圣日耳曼',
  '中国',
  '上海海港',
  '上海申花',
  '北京国安',
  '山东泰山',
  '成都蓉城',
  '利雅得胜利',
  '迈阿密国际',
])

/** 热门板块直接入选的重点大赛 */
const HOT_LEAGUE_IDS = new Set([
  'uefa.champions',
  'chn.1',
  'afc.champions',
  'fifa.world.u17',
  'uefa.nations',
  'fifa.worldq.afc',
  'fifa.world',
  'afc.cup',
])

/** 生成以北京今天为中心的连续 7 天日期键（前 3 天 ~ 后 3 天） */
function buildSevenDateKeys(todayKey: string): string[] {
  const [y, m, d] = todayKey.split('-').map(Number)
  const base = Date.UTC(y, m - 1, d)
  const pad = (n: number) => String(n).padStart(2, '0')
  const keys: string[] = []
  for (let offset = -3; offset <= 3; offset += 1) {
    const dt = new Date(base + offset * 24 * 60 * 60 * 1000)
    keys.push(
      `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`,
    )
  }
  return keys
}

/** 赛程与比分页：热门 / 全部 / 关注 + 7 天北京时间精准查赛 + 快捷搜索 + 20+ 联赛筛选 */
export function MatchesPage() {
  const navigate = useNavigate()
  const { followedTeamIds } = useFollowedTeams()
  const todayKey = useMemo(() => getTodayDateKey(), [])
  const dateKeys = useMemo(() => buildSevenDateKeys(todayKey), [todayKey])

  const [leagues, setLeagues] = useState<League[]>([])
  const [teams, setTeams] = useState<Team[]>([])
  const [matches, setMatches] = useState<Match[]>([])
  const [selectedDate, setSelectedDate] = useState<string>(todayKey)
  const [selectedLeagueId, setSelectedLeagueId] = useState<string>('all')
  const [scope, setScope] = useState<MatchScope>('hot')
  const [searchText, setSearchText] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const loadData = useCallback(async (dateKey: string) => {
    setLoading(true)
    setError(null)
    try {
      const [leagueList, matchList, teamList] = await Promise.all([
        footballDataService.getLeagues(),
        footballDataService.getMatches(dateKey),
        footballDataService.getTeams(),
      ])
      setLeagues(leagueList)
      setMatches(matchList)
      setTeams(teamList)
    } catch {
      setError('赛程加载失败，请稍后重试')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadData(selectedDate)
  }, [selectedDate, loadData])

  const teamMap = useMemo(
    () => new Map(teams.map((t) => [t.id, t])),
    [teams],
  )

  const leagueMap = useMemo(
    () => new Map(leagues.map((l) => [l.id, l.name])),
    [leagues],
  )

  const isHotMatch = useCallback(
    (m: Match) => {
      if (HOT_LEAGUE_IDS.has(m.leagueId)) return true
      const hName = teamMap.get(m.homeTeamId)?.name ?? ''
      const aName = teamMap.get(m.awayTeamId)?.name ?? ''
      return HOT_TEAM_NAMES.has(hName) || HOT_TEAM_NAMES.has(aName)
    },
    [teamMap],
  )

  /** 统计当天各联赛的比赛数量，方便筛选条标注 */
  const matchCountByLeague = useMemo(() => {
    const map = new Map<string, number>()
    for (const m of matches) {
      map.set(m.leagueId, (map.get(m.leagueId) ?? 0) + 1)
    }
    return map
  }, [matches])

  const groupedMatches = useMemo(() => {
    const followedSet = new Set(followedTeamIds)
    const keyword = searchText.trim().toLowerCase()

    const filtered = matches.filter((m) => {
      const hName = (teamMap.get(m.homeTeamId)?.name ?? '').toLowerCase()
      const aName = (teamMap.get(m.awayTeamId)?.name ?? '').toLowerCase()
      const lName = (leagueMap.get(m.leagueId) ?? '').toLowerCase()

      // 有搜索关键词时，全量检索当天所有联赛与球队
      if (keyword) {
        return (
          hName.includes(keyword) ||
          aName.includes(keyword) ||
          lName.includes(keyword)
        )
      }

      if (scope === 'following') {
        if (!followedSet.has(m.homeTeamId) && !followedSet.has(m.awayTeamId)) {
          return false
        }
      } else if (selectedLeagueId !== 'all') {
        // 点进具体联赛时，完整展示该联赛当天的所有比赛
        if (m.leagueId !== selectedLeagueId) return false
      } else if (scope === 'hot') {
        // 热门板块且未选特定联赛：仅展示焦点战与大赛
        if (!isHotMatch(m)) return false
      }

      return true
    })

    return leagues
      .map((league) => ({
        league,
        items: filtered
          .filter((m) => m.leagueId === league.id)
          .sort(
            (a, b) =>
              new Date(a.kickoff).getTime() - new Date(b.kickoff).getTime(),
          ),
      }))
      .filter((group) => group.items.length > 0)
  }, [
    leagues,
    matches,
    selectedLeagueId,
    scope,
    followedTeamIds,
    searchText,
    teamMap,
    leagueMap,
    isHotMatch,
  ])

  const handleSelectScope = (nextScope: MatchScope) => {
    setScope(nextScope)
    setSelectedLeagueId('all')
  }

  const handleSelectLeague = (leagueId: string) => {
    setSelectedLeagueId(leagueId)
    if (leagueId !== 'all' && scope === 'hot') {
      // 点进具体联赛时自动切到完整联赛视图
      setScope('all')
    }
  }

  return (
    <section>
      <header className="page-header">
        <h1 className="page-title">比分</h1>
        <div className="matches-header-actions">
          <div className="segment-control" role="tablist" aria-label="赛程范围">
            <button
              type="button"
              role="tab"
              aria-selected={scope === 'hot'}
              className={`segment-btn${scope === 'hot' ? ' active' : ''}`}
              onClick={() => handleSelectScope('hot')}
            >
              热门
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={scope === 'all'}
              className={`segment-btn${scope === 'all' ? ' active' : ''}`}
              onClick={() => handleSelectScope('all')}
            >
              全部
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={scope === 'following'}
              className={`segment-btn${scope === 'following' ? ' active' : ''}`}
              onClick={() => handleSelectScope('following')}
            >
              关注
            </button>
          </div>
          <Link to="/standings" className="header-link-btn">
            积分榜
          </Link>
        </div>
      </header>

      <div className="date-strip" role="tablist" aria-label="选择北京时间日期">
        {dateKeys.map((dateKey) => {
          const label = formatDateTabLabel(dateKey, todayKey)
          const active = dateKey === selectedDate
          return (
            <button
              key={dateKey}
              type="button"
              role="tab"
              aria-selected={active}
              className={`date-pill${active ? ' active' : ''}`}
              onClick={() => setSelectedDate(dateKey)}
            >
              <span className="date-pill-top">{label.top}</span>
              <span className="date-pill-bottom">{label.bottom}</span>
            </button>
          )
        })}
      </div>

      <div className="page-content">
        <div className="match-search-bar">
          <input
            type="search"
            className="match-search-input"
            placeholder="搜索当天比赛（如 阿森纳、曼城、U17、中国）"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
          />
          <span className="bj-tz-badge">北京时间</span>
        </div>

        {!searchText.trim() && scope !== 'following' && (
          <div
            className="league-filter league-filter--scroll"
            role="group"
            aria-label="联赛筛选"
          >
            <button
              type="button"
              className={`filter-chip${selectedLeagueId === 'all' ? ' active' : ''}`}
              onClick={() => handleSelectLeague('all')}
            >
              {scope === 'hot' ? '热门精选' : `全部联赛 (${matches.length})`}
            </button>
            {leagues.map((league) => {
              const count = matchCountByLeague.get(league.id) ?? 0
              return (
                <button
                  key={league.id}
                  type="button"
                  className={`filter-chip${selectedLeagueId === league.id ? ' active' : ''}${count === 0 ? ' filter-chip--muted' : ''}`}
                  onClick={() => handleSelectLeague(league.id)}
                >
                  {league.name}
                  {count > 0 ? ` (${count})` : ''}
                </button>
              )
            })}
          </div>
        )}

        {loading && (
          <StateMessage type="loading" title="正在加载北京时间赛程..." />
        )}

        {!loading && error && (
          <StateMessage
            type="error"
            title={error}
            actionLabel="重新加载"
            onAction={() => void loadData(selectedDate)}
          />
        )}

        {!loading && !error && (
          <>
            {scope === 'following' &&
            !searchText.trim() &&
            followedTeamIds.length === 0 ? (
              <StateMessage
                type="empty"
                title="你还没有关注任何球队"
                description="关注主队后，这里会只显示他们的赛程与比分"
                actionLabel="去关注球队"
                onAction={() => navigate('/me')}
              />
            ) : groupedMatches.length === 0 ? (
              <StateMessage
                type="empty"
                title={
                  searchText.trim()
                    ? '当天未搜到相关比赛'
                    : scope === 'hot'
                      ? '当天暂无热门焦点赛程'
                      : scope === 'following'
                        ? '当天暂无关注球队的比赛'
                        : '当天该联赛暂无比赛'
                }
                description={
                  scope === 'hot' && matches.length > 0
                    ? `当天共有 ${matches.length} 场其他赛事，可切到“全部”查看`
                    : '可以切换上方其他日期（支持前3天~后3天）查看赛程'
                }
                actionLabel={
                  scope === 'hot' && matches.length > 0
                    ? '查看当天全部比赛'
                    : undefined
                }
                onAction={
                  scope === 'hot' && matches.length > 0
                    ? () => setScope('all')
                    : undefined
                }
              />
            ) : (
              groupedMatches.map(({ league, items }) => (
                <div key={league.id} className="league-group">
                  <div className="league-group-head">
                    <h2 className="league-group-title">{league.name}</h2>
                    <span className="league-group-count">
                      {items.length} 场
                    </span>
                  </div>
                  <div className="match-list">
                    {items.map((match) => {
                      const home = teamMap.get(match.homeTeamId)
                      const away = teamMap.get(match.awayTeamId)
                      const homeName = home?.name ?? match.homeTeamId
                      const awayName = away?.name ?? match.awayTeamId
                      const bjTime = formatKickoffTime(match.kickoff)

                      return (
                        <Link
                          key={match.id}
                          to={`/matches/${match.id}`}
                          className="match-card match-card--with-time"
                        >
                          <div className="match-card-meta">
                            <span className="match-bj-time">
                              北京时间 {bjTime}
                            </span>
                            {match.status === 'live' ? (
                              <span className="match-status match-status--live">
                                {match.statusDetail
                                  ? `进行中 ${match.statusDetail}`
                                  : '进行中'}
                              </span>
                            ) : match.status === 'finished' ? (
                              <span className="match-status">已结束</span>
                            ) : (
                              <span className="match-status">未开始</span>
                            )}
                          </div>

                          <div className="match-card-body">
                            <div className="match-team match-team--home">
                              <span className="match-team-name">
                                {homeName}
                              </span>
                              <TeamBadge
                                teamId={match.homeTeamId}
                                teamName={homeName}
                                size="sm"
                              />
                            </div>

                            <div className="match-center">
                              {match.status === 'scheduled' ? (
                                <span className="match-vs">VS</span>
                              ) : (
                                <span
                                  className={`match-score${match.status === 'live' ? ' match-score--live' : ''}`}
                                >
                                  {match.homeScore} - {match.awayScore}
                                </span>
                              )}
                            </div>

                            <div className="match-team match-team--away">
                              <TeamBadge
                                teamId={match.awayTeamId}
                                teamName={awayName}
                                size="sm"
                              />
                              <span className="match-team-name">
                                {awayName}
                              </span>
                            </div>
                          </div>
                        </Link>
                      )
                    })}
                  </div>
                </div>
              ))
            )}
          </>
        )}
      </div>
    </section>
  )
}
