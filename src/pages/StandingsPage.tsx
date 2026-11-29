import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { StateMessage } from '../components/StateMessage'
import { TeamBadge } from '../components/TeamBadge'
import { footballDataService } from '../services'
import type { League, LeagueStandings, Team } from '../types/football'
import './StandingsPage.css'

/** 积分榜页：支持切换联赛，按积分倒序展示完整排名 */
export function StandingsPage() {
  const navigate = useNavigate()
  const [leagues, setLeagues] = useState<League[]>([])
  const [teams, setTeams] = useState<Team[]>([])
  const [standing, setStanding] = useState<LeagueStandings | null>(null)
  const [activeLeagueId, setActiveLeagueId] = useState<string>('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const loadLeagues = useCallback(async () => {
    try {
      const leagueList = (await footballDataService.getLeagues()).filter(
        (l) => l.id !== 'intl',
      )
      setLeagues(leagueList)
      setActiveLeagueId((prev) =>
        prev && leagueList.some((l) => l.id === prev)
          ? prev
          : (leagueList[0]?.id ?? 'eng.1'),
      )
    } catch {
      setError('联赛列表加载失败，请稍后重试')
      setLoading(false)
    }
  }, [])

  const loadStanding = useCallback(async (leagueId: string) => {
    if (!leagueId) return
    setLoading(true)
    setError(null)
    try {
      const [standingList, teamList] = await Promise.all([
        footballDataService.getStandings(leagueId),
        footballDataService.getTeams(),
      ])
      const found =
        standingList.find((s) => s.leagueId === leagueId) ??
        standingList[0] ??
        null
      setStanding(found)
      setTeams(teamList)
    } catch {
      setError('积分榜加载失败，请稍后重试')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    window.scrollTo(0, 0)
    void loadLeagues()
  }, [loadLeagues])

  useEffect(() => {
    if (activeLeagueId) {
      void loadStanding(activeLeagueId)
    }
  }, [activeLeagueId, loadStanding])

  const teamMap = useMemo(
    () => new Map(teams.map((t) => [t.id, t])),
    [teams],
  )

  const currentRows = useMemo(() => {
    if (!standing) return []
    return [...standing.rows].sort(
      (a, b) => b.points - a.points || a.rank - b.rank,
    )
  }, [standing])

  const handleBack = () => {
    if (window.history.length > 1) {
      navigate(-1)
    } else {
      navigate('/matches')
    }
  }

  return (
    <section>
      <header className="page-header detail-header">
        <button
          type="button"
          className="back-btn"
          onClick={handleBack}
          aria-label="返回比分页"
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
        <h1 className="detail-header-title">积分榜</h1>
      </header>

      <div className="page-content">
        {leagues.length > 0 && (
          <div className="standings-tabs" role="tablist" aria-label="选择联赛">
            {leagues.map((league) => (
              <button
                key={league.id}
                type="button"
                role="tab"
                aria-selected={activeLeagueId === league.id}
                className={`standings-tab${activeLeagueId === league.id ? ' active' : ''}`}
                onClick={() => setActiveLeagueId(league.id)}
              >
                {league.name}
              </button>
            ))}
          </div>
        )}

        {loading && <StateMessage type="loading" title="正在加载积分榜..." />}

        {!loading && error && (
          <StateMessage
            type="error"
            title={error}
            actionLabel="重新加载"
            onAction={() => loadStanding(activeLeagueId)}
          />
        )}

        {!loading && !error && currentRows.length === 0 && (
          <StateMessage type="empty" title="暂无积分榜数据" />
        )}

        {!loading && !error && currentRows.length > 0 && (
          <div className="standings-card">
            <table className="standings-table">
              <thead>
                <tr>
                  <th className="standings-col-rank">排名</th>
                  <th className="standings-col-team">球队</th>
                  <th>赛</th>
                  <th>胜</th>
                  <th>平</th>
                  <th>负</th>
                  <th>进</th>
                  <th>失</th>
                  <th className="standings-col-points">积分</th>
                </tr>
              </thead>
              <tbody>
                {currentRows.map((row) => {
                  const teamName = teamMap.get(row.teamId)?.name ?? row.teamId
                  return (
                    <tr key={row.teamId}>
                      <td
                        className={`standings-col-rank${row.rank <= 4 ? ' top-zone' : ''}`}
                      >
                        {row.rank}
                      </td>
                      <td className="standings-col-team">
                        <div className="standings-team-cell">
                          <TeamBadge
                            teamId={row.teamId}
                            teamName={teamName}
                            size="sm"
                          />
                          <span className="standings-team-name">
                            {teamName}
                          </span>
                        </div>
                      </td>
                      <td>{row.played}</td>
                      <td>{row.won}</td>
                      <td>{row.drawn}</td>
                      <td>{row.lost}</td>
                      <td>{row.goalsFor}</td>
                      <td>{row.goalsAgainst}</td>
                      <td className="standings-col-points">{row.points}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  )
}
