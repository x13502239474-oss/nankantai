import { useCallback, useEffect, useMemo, useState } from 'react'
import { StateMessage } from '../components/StateMessage'
import { TeamBadge } from '../components/TeamBadge'
import { useFollowedTeams } from '../hooks/useFollowedTeams'
import { footballDataService } from '../services'
import type { League, Team } from '../types/football'
import './MePage.css'

/** 我的页：管理已关注球队，支持从全部球队中添加或取消关注 */
export function MePage() {
  const { followedTeamIds, isFollowed, toggleFollow } = useFollowedTeams()
  const [leagues, setLeagues] = useState<League[]>([])
  const [teams, setTeams] = useState<Team[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const loadData = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [leagueList, teamList] = await Promise.all([
        footballDataService.getLeagues(),
        footballDataService.getTeams(),
      ])
      setLeagues(leagueList)
      setTeams(teamList)
    } catch {
      setError('球队列表加载失败，请稍后重试')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const leagueMap = useMemo(
    () => new Map(leagues.map((l) => [l.id, l.name])),
    [leagues],
  )

  const followedTeams = useMemo(
    () => teams.filter((t) => followedTeamIds.includes(t.id)),
    [teams, followedTeamIds],
  )

  return (
    <section>
      <header className="page-header">
        <h1 className="page-title">我的</h1>
      </header>

      <div className="page-content">
        {loading && <StateMessage type="loading" title="正在加载球队列表..." />}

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
            <div className="me-section">
              <div className="me-section-header">
                <h2 className="me-section-title">已关注球队</h2>
                <span className="me-section-count">
                  {followedTeams.length} 支
                </span>
              </div>

              {followedTeams.length === 0 ? (
                <div className="me-empty-hint">
                  还没有关注任何球队，从下方列表中选择你的主队吧
                </div>
              ) : (
                <div className="team-list">
                  {followedTeams.map((team) => (
                    <div key={team.id} className="team-row">
                      <div className="team-row-left">
                        <TeamBadge
                          teamId={team.id}
                          teamName={team.name}
                          size="md"
                        />
                        <div className="team-row-info">
                          <span className="team-row-name">{team.name}</span>
                          <span className="team-row-sub">
                            {leagueMap.get(team.leagueId) ?? team.leagueId} ·{' '}
                            {team.shortName}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="follow-btn followed"
                        onClick={() => toggleFollow(team.id)}
                      >
                        取消关注
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {leagues.map((league) => {
              const leagueTeams = teams.filter((t) => t.leagueId === league.id)
              return (
                <div key={league.id} className="me-section">
                  <div className="me-section-header">
                    <h2 className="me-section-title">{league.name}全部球队</h2>
                    <span className="me-section-count">
                      {leagueTeams.length} 支
                    </span>
                  </div>
                  <div className="team-list">
                    {leagueTeams.map((team) => {
                      const followed = isFollowed(team.id)
                      return (
                        <div key={team.id} className="team-row">
                          <div className="team-row-left">
                            <TeamBadge
                              teamId={team.id}
                              teamName={team.name}
                              size="md"
                            />
                            <div className="team-row-info">
                              <span className="team-row-name">{team.name}</span>
                              <span className="team-row-sub">
                                {team.shortName}
                              </span>
                            </div>
                          </div>
                          <button
                            type="button"
                            className={`follow-btn${followed ? ' followed' : ''}`}
                            onClick={() => toggleFollow(team.id)}
                          >
                            {followed ? '已关注' : '+ 关注'}
                          </button>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </>
        )}
      </div>
    </section>
  )
}
