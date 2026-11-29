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

type MatchScope = 'all' | 'following'

/** 赛程与比分页：支持日期切换、“全部 / 关注”切换、联赛筛选与按联赛分组展示 */
export function MatchesPage() {
  const navigate = useNavigate()
  const { followedTeamIds } = useFollowedTeams()
  const [leagues, setLeagues] = useState<League[]>([])
  const [teams, setTeams] = useState<Team[]>([])
  const [matches, setMatches] = useState<Match[]>([])
  const [selectedDate, setSelectedDate] = useState<string>('')
  const [selectedLeagueId, setSelectedLeagueId] = useState<string>('all')
  const [scope, setScope] = useState<MatchScope>('all')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const todayKey = useMemo(() => getTodayDateKey(), [])

  const loadData = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [leagueList, teamList, matchList] = await Promise.all([
        footballDataService.getLeagues(),
        footballDataService.getTeams(),
        footballDataService.getMatches(),
      ])
      setLeagues(leagueList)
      setTeams(teamList)
      setMatches(matchList)

      const dateKeys = Array.from(
        new Set(matchList.map((m) => getDateKey(m.kickoff))),
      ).sort()
      setSelectedDate((prev) => {
        if (prev && dateKeys.includes(prev)) return prev
        if (dateKeys.includes(todayKey)) return todayKey
        return dateKeys[0] ?? todayKey
      })
    } catch {
      setError('赛程加载失败，请稍后重试')
    } finally {
      setLoading(false)
    }
  }, [todayKey])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const teamMap = useMemo(
    () => new Map(teams.map((t) => [t.id, t])),
    [teams],
  )

  const dateKeys = useMemo(
    () =>
      Array.from(new Set(matches.map((m) => getDateKey(m.kickoff)))).sort(),
    [matches],
  )

  const groupedMatches = useMemo(() => {
    const followedSet = new Set(followedTeamIds)
    const filtered = matches.filter((m) => {
      if (getDateKey(m.kickoff) !== selectedDate) return false
      if (selectedLeagueId !== 'all' && m.leagueId !== selectedLeagueId) {
        return false
      }
      if (
        scope === 'following' &&
        !followedSet.has(m.homeTeamId) &&
        !followedSet.has(m.awayTeamId)
      ) {
        return false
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
  }, [leagues, matches, selectedDate, selectedLeagueId, scope, followedTeamIds])

  return (
    <section>
      <header className="page-header">
        <h1 className="page-title">比分</h1>
        <div className="matches-header-actions">
          <div className="segment-control" role="tablist" aria-label="赛程范围">
            <button
              type="button"
              role="tab"
              aria-selected={scope === 'all'}
              className={`segment-btn${scope === 'all' ? ' active' : ''}`}
              onClick={() => setScope('all')}
            >
              全部
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={scope === 'following'}
              className={`segment-btn${scope === 'following' ? ' active' : ''}`}
              onClick={() => setScope('following')}
            >
              关注
            </button>
          </div>
          <Link to="/standings" className="header-link-btn">
            积分榜
          </Link>
        </div>
      </header>

      {!loading && !error && dateKeys.length > 0 && (
        <div className="date-strip" role="tablist" aria-label="选择日期">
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
      )}

      <div className="page-content">
        {loading && <StateMessage type="loading" title="正在加载赛程..." />}

        {!loading && error && (
          <StateMessage
            type="error"
            title={error}
            actionLabel="重新加载"
            onAction={loadData}
          />
        )}

        {!loading && !error && (
          <>
            <div className="league-filter" role="group" aria-label="联赛筛选">
              <button
                type="button"
                className={`filter-chip${selectedLeagueId === 'all' ? ' active' : ''}`}
                onClick={() => setSelectedLeagueId('all')}
              >
                全部联赛
              </button>
              {leagues.map((league) => (
                <button
                  key={league.id}
                  type="button"
                  className={`filter-chip${selectedLeagueId === league.id ? ' active' : ''}`}
                  onClick={() => setSelectedLeagueId(league.id)}
                >
                  {league.name}
                </button>
              ))}
            </div>

            {scope === 'following' && followedTeamIds.length === 0 ? (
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
                title={scope === 'following' ? '当天暂无关注球队的比赛' : '当天暂无比赛'}
                description="可以切换其他日期或切回“全部”查看赛程"
              />
            ) : (
              groupedMatches.map(({ league, items }) => (
                <div key={league.id} className="league-group">
                  <h2 className="league-group-title">{league.name}</h2>
                  <div className="match-list">
                    {items.map((match) => {
                      const home = teamMap.get(match.homeTeamId)
                      const away = teamMap.get(match.awayTeamId)
                      const homeName = home?.name ?? match.homeTeamId
                      const awayName = away?.name ?? match.awayTeamId

                      return (
                        <Link
                          key={match.id}
                          to={`/matches/${match.id}`}
                          className="match-card"
                        >
                          <div className="match-team match-team--home">
                            <span className="match-team-name">{homeName}</span>
                            <TeamBadge
                              teamId={match.homeTeamId}
                              teamName={homeName}
                              size="sm"
                            />
                          </div>

                          <div className="match-center">
                            {match.status === 'scheduled' ? (
                              <>
                                <span className="match-time">
                                  {formatKickoffTime(match.kickoff)}
                                </span>
                                <span className="match-status">未开始</span>
                              </>
                            ) : match.status === 'live' ? (
                              <>
                                <span className="match-score match-score--live">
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
                                <span className="match-score">
                                  {match.homeScore} - {match.awayScore}
                                </span>
                                <span className="match-status">已结束</span>
                              </>
                            )}
                          </div>

                          <div className="match-team match-team--away">
                            <TeamBadge
                              teamId={match.awayTeamId}
                              teamName={awayName}
                              size="sm"
                            />
                            <span className="match-team-name">{awayName}</span>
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
