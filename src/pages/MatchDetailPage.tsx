import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { StateMessage } from '../components/StateMessage'
import { TeamBadge } from '../components/TeamBadge'
import { footballDataService } from '../services'
import type { League, Match, MatchEventType, Team } from '../types/football'
import { formatDateTime } from '../utils/time'
import './MatchDetailPage.css'

const EVENT_LABELS: Record<MatchEventType, string> = {
  goal: '进球',
  yellow: '黄牌',
  red: '红牌',
  sub: '换人',
}

type DetailTab = 'events' | 'lineups'

/** 比赛详情页：展示双方球队比分、实时事件时间线与双方首发/替补阵容 */
export function MatchDetailPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()

  const [match, setMatch] = useState<Match | null>(null)
  const [leagueMap, setLeagueMap] = useState<Map<string, League>>(new Map())
  const [teamMap, setTeamMap] = useState<Map<string, Team>>(new Map())
  const [activeTab, setActiveTab] = useState<DetailTab>('events')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const loadDetail = useCallback(async () => {
    if (!id) {
      setMatch(null)
      setLoading(false)
      return
    }
    setLoading(true)
    setError(null)
    try {
      const [foundMatch, leagues, teams] = await Promise.all([
        footballDataService.getMatchById(id),
        footballDataService.getLeagues(),
        footballDataService.getTeams(),
      ])
      setMatch(foundMatch)
      setLeagueMap(new Map(leagues.map((l) => [l.id, l])))
      setTeamMap(new Map(teams.map((t) => [t.id, t])))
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
            actionLabel="返回比分列表"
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

            <div className="detail-tabs" role="tablist" aria-label="比赛详情视图">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'events'}
                className={`detail-tab${activeTab === 'events' ? ' active' : ''}`}
                onClick={() => setActiveTab('events')}
              >
                实时事件（{sortedEvents.length}）
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'lineups'}
                className={`detail-tab${activeTab === 'lineups' ? ' active' : ''}`}
                onClick={() => setActiveTab('lineups')}
              >
                双方阵容
              </button>
            </div>

            {activeTab === 'events' && (
              <div className="timeline-card">
                <h2 className="timeline-heading">比赛事件时间线</h2>
                {sortedEvents.length === 0 ? (
                  <p className="timeline-empty">暂无详细数据</p>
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
            )}

            {activeTab === 'lineups' && (
              <div className="lineups-wrap">
                {!match.lineups ? (
                  <div className="timeline-card">
                    <p className="timeline-empty">
                      暂无阵容数据（通常在赛前约 1 小时公布）
                    </p>
                  </div>
                ) : (
                  <>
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

                      <h3 className="lineup-sub-heading">首发阵容</h3>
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
          </>
        )}
      </div>
    </section>
  )
}
