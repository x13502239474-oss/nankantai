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
  getDateKey,
  getTodayDateKey,
} from '../utils/time'
import './MatchesPage.css'

type MatchScope = 'hot' | 'all' | 'following'

/** 热门俱乐部豪门（五大联赛豪门 + 中超/沙特/美职焦点） */
const HOT_CLUB_NAMES = new Set([
  '阿森纳',
  '曼城',
  '利物浦',
  '切尔西',
  '曼联',
  '热刺',
  '纽卡斯尔',
  '阿斯顿维拉',
  '皇家马德里',
  '巴塞罗那',
  '马德里竞技',
  '国际米兰',
  'AC米兰',
  '尤文图斯',
  '那不勒斯',
  '罗马',
  '亚特兰大',
  '拜仁慕尼黑',
  '多特蒙德',
  '勒沃库森',
  '莱比锡',
  '巴黎圣日耳曼',
  '马赛',
  '摩纳哥',
  '上海海港',
  '上海申花',
  '北京国安',
  '山东泰山',
  '成都蓉城',
  '利雅得胜利',
  '利雅得新月',
  '迈阿密国际',
])

/** 热门国家队豪门 + 中国队（自动兼容成年队、热身赛、U17/U20/U23 等 U 系列） */
const HOT_NATIONAL_PREFIXES = [
  '中国',
  '英格兰',
  '西班牙',
  '法国',
  '德国',
  '意大利',
  '葡萄牙',
  '荷兰',
  '比利时',
  '克罗地亚',
  '阿根廷',
  '巴西',
  '乌拉圭',
  '哥伦比亚',
  '日本',
  '韩国',
]

/** 热门板块直接入选的重点俱乐部大赛 */
const HOT_LEAGUE_IDS = new Set([
  'uefa.champions',
  'chn.1',
  'afc.champions',
  'fifa.worldq.afc',
  'fifa.world',
])

function isHotTeamName(name: string): boolean {
  if (!name) return false
  if (HOT_CLUB_NAMES.has(name)) return true
  // 去掉 U17 / U20 / U23 后缀匹配国家队豪门及中国队
  const base = name.replace(/U\d{2}$/i, '').trim()
  return HOT_NATIONAL_PREFIXES.some(
    (prefix) => base === prefix || name.startsWith(prefix),
  )
}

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

/** 赛程与比分页：热门（支持近7天豪门+国足汇总）/ 全部 / 关注 + 北京时间标注 + 快捷搜索 */
export function MatchesPage() {
  const navigate = useNavigate()
  const { followedTeamIds } = useFollowedTeams()
  const todayKey = useMemo(() => getTodayDateKey(), [])
  const dateKeys = useMemo(() => buildSevenDateKeys(todayKey), [todayKey])

  const [leagues, setLeagues] = useState<League[]>([])
  const [teams, setTeams] = useState<Team[]>([])
  const [matches, setMatches] = useState<Match[]>([])
  /** 'week' 表示近 7 天热门汇总，否则为具体北京时间日期 YYYY-MM-DD */
  const [selectedDate, setSelectedDate] = useState<string>(todayKey)
  const [selectedLeagueId, setSelectedLeagueId] = useState<string>('all')
  const [scope, setScope] = useState<MatchScope>('hot')
  const [searchText, setSearchText] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const loadData = useCallback(
    async (dateKey: string) => {
      setLoading(true)
      setError(null)
      try {
        if (dateKey === 'week') {
          const [leagueList, ...weekResults] = await Promise.all([
            footballDataService.getLeagues(),
            ...dateKeys.map((dk) => footballDataService.getMatches(dk)),
          ])
          const teamList = await footballDataService.getTeams()
          const dedup = new Map<string, Match>()
          for (const dayMatches of weekResults) {
            for (const m of dayMatches) {
              if (!dedup.has(m.id)) dedup.set(m.id, m)
            }
          }
          setLeagues(leagueList)
          setMatches(Array.from(dedup.values()))
          setTeams(teamList)
        } else {
          const [leagueList, matchList] = await Promise.all([
            footballDataService.getLeagues(),
            footballDataService.getMatches(dateKey),
          ])
          // 必须在 getMatches 合并完当日所有赛事球队（含 U17/日职/荷甲等）后再读取 getTeams，避免出现 espn_xxx 乱码
          const teamList = await footballDataService.getTeams()
          setLeagues(leagueList)
          setMatches(matchList)
          setTeams(teamList)
        }
      } catch {
        setError('赛程加载失败，请稍后重试')
      } finally {
        setLoading(false)
      }
    },
    [dateKeys],
  )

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
      return isHotTeamName(hName) || isHotTeamName(aName)
    },
    [teamMap],
  )

  const matchCountByLeague = useMemo(() => {
    const map = new Map<string, number>()
    for (const m of matches) {
      map.set(m.leagueId, (map.get(m.leagueId) ?? 0) + 1)
    }
    return map
  }, [matches])

  const filteredMatches = useMemo(() => {
    const followedSet = new Set(followedTeamIds)
    const keyword = searchText.trim().toLowerCase()

    return matches.filter((m) => {
      const hName = (teamMap.get(m.homeTeamId)?.name ?? '').toLowerCase()
      const aName = (teamMap.get(m.awayTeamId)?.name ?? '').toLowerCase()
      const lName = (leagueMap.get(m.leagueId) ?? '').toLowerCase()

      if (keyword) {
        return (
          hName.includes(keyword) ||
          aName.includes(keyword) ||
          lName.includes(keyword)
        )
      }

      if (scope === 'following') {
        return followedSet.has(m.homeTeamId) || followedSet.has(m.awayTeamId)
      }

      if (selectedLeagueId !== 'all') {
        return m.leagueId === selectedLeagueId
      }

      if (scope === 'hot' || selectedDate === 'week') {
        return isHotMatch(m)
      }

      return true
    })
  }, [
    matches,
    selectedLeagueId,
    scope,
    selectedDate,
    followedTeamIds,
    searchText,
    teamMap,
    leagueMap,
    isHotMatch,
  ])

  /** 单日模式按联赛分组；近7天热门模式按北京时间日期分组 */
  const groupedSections = useMemo(() => {
    if (selectedDate === 'week') {
      return dateKeys
        .map((dk) => {
          const label = formatDateTabLabel(dk, todayKey)
          const items = filteredMatches
            .filter((m) => getDateKey(m.kickoff) === dk)
            .sort(
              (a, b) =>
                new Date(a.kickoff).getTime() - new Date(b.kickoff).getTime(),
            )
          return {
            key: dk,
            title: `${label.top}（${label.bottom}）`,
            items,
            showLeagueTag: true,
          }
        })
        .filter((g) => g.items.length > 0)
    }

    return leagues
      .map((league) => ({
        key: league.id,
        title: league.name,
        items: filteredMatches
          .filter((m) => m.leagueId === league.id)
          .sort(
            (a, b) =>
              new Date(a.kickoff).getTime() - new Date(b.kickoff).getTime(),
          ),
        showLeagueTag: false,
      }))
      .filter((group) => group.items.length > 0)
  }, [selectedDate, dateKeys, todayKey, leagues, filteredMatches])

  const handleSelectScope = (nextScope: MatchScope) => {
    setScope(nextScope)
    setSelectedLeagueId('all')
    if (nextScope !== 'hot' && selectedDate === 'week') {
      setSelectedDate(todayKey)
    }
  }

  const handleSelectLeague = (leagueId: string) => {
    setSelectedLeagueId(leagueId)
    if (leagueId !== 'all' && scope === 'hot') {
      setScope('all')
      if (selectedDate === 'week') setSelectedDate(todayKey)
    }
  }

  return (
    <section>
      <header className="page-header">
        <h1 className="page-title">比赛</h1>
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
        {scope === 'hot' && (
          <button
            type="button"
            role="tab"
            aria-selected={selectedDate === 'week'}
            className={`date-pill${selectedDate === 'week' ? ' active' : ''}`}
            onClick={() => setSelectedDate('week')}
          >
            <span className="date-pill-top">近7天</span>
            <span className="date-pill-bottom">豪门汇总</span>
          </button>
        )}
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
            placeholder="搜索比赛（如 阿森纳、曼城、U17、中国）"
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
          <StateMessage
            type="loading"
            title={
              selectedDate === 'week'
                ? '正在汇总近 7 天豪门与国家队热门赛程...'
                : '正在加载北京时间赛程...'
            }
          />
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
            ) : groupedSections.length === 0 ? (
              <StateMessage
                type="empty"
                title={
                  searchText.trim()
                    ? '未搜到相关比赛'
                    : scope === 'hot'
                      ? '当天暂无热门焦点赛程'
                      : scope === 'following'
                        ? '当天暂无关注球队的比赛'
                        : '当天该联赛暂无比赛'
                }
                description={
                  scope === 'hot' && selectedDate !== 'week'
                    ? '可点左上角「近7天豪门汇总」一次看全近一周五大联赛豪门与国家队比赛'
                    : '可以切换上方其他日期查看赛程'
                }
                actionLabel={
                  scope === 'hot' && selectedDate !== 'week'
                    ? '查看近7天热门汇总'
                    : undefined
                }
                onAction={
                  scope === 'hot' && selectedDate !== 'week'
                    ? () => setSelectedDate('week')
                    : undefined
                }
              />
            ) : (
              groupedSections.map((group) => (
                <div key={group.key} className="league-group">
                  <div className="league-group-head">
                    <h2 className="league-group-title">{group.title}</h2>
                    <span className="league-group-count">
                      {group.items.length} 场
                    </span>
                  </div>
                  <div className="match-list">
                    {group.items.map((match) => {
                      const home = teamMap.get(match.homeTeamId)
                      const away = teamMap.get(match.awayTeamId)
                      const homeName = home?.name ?? match.homeTeamId
                      const awayName = away?.name ?? match.awayTeamId
                      const bjTime = formatKickoffTime(match.kickoff)
                      const lName =
                        leagueMap.get(match.leagueId) ?? match.leagueId

                      return (
                        <Link
                          key={match.id}
                          to={`/matches/${match.id}`}
                          className="match-card match-card--with-time"
                        >
                          <div className="match-card-meta">
                            <span className="match-bj-time">
                              {group.showLeagueTag ? `${lName} · ` : ''}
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
