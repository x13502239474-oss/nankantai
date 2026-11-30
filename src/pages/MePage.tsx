import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { StateMessage } from '../components/StateMessage'
import { TeamBadge } from '../components/TeamBadge'
import { useBrowseHistory } from '../hooks/useBrowseHistory'
import { useFollowedTeams } from '../hooks/useFollowedTeams'
import { footballDataService } from '../services'
import type { League, Team } from '../types/football'
import { formatRelativeTime } from '../utils/time'
import './MePage.css'

type MeTab = 'teams' | 'history'

/** 我的页：主队关注（完整各联赛球队筛查）+ 浏览历史（资讯与比赛） */
export function MePage() {
  const { followedTeamIds, isFollowed, toggleFollow } = useFollowedTeams()
  const { history, removeHistoryItem, clearHistory } = useBrowseHistory()

  const initialCache = useMemo(
    () => footballDataService.peekCache?.() ?? null,
    [],
  )
  const [activeTab, setActiveTab] = useState<MeTab>('teams')
  const [leagues, setLeagues] = useState<League[]>(
    () => initialCache?.leagues ?? [],
  )
  const [teams, setTeams] = useState<Team[]>(() => initialCache?.teams ?? [])
  const [selectedLeague, setSelectedLeague] = useState<string>('eng.1')
  const [searchText, setSearchText] = useState('')
  const [loading, setLoading] = useState(
    () => (initialCache?.teams.length ?? 0) === 0,
  )
  const [error, setError] = useState<string | null>(null)

  const loadData = useCallback(async () => {
    setError(null)
    try {
      const [leagueList, teamList] = await Promise.all([
        footballDataService.getLeagues(),
        footballDataService.getTeams(),
      ])
      setLeagues(leagueList)
      setTeams(teamList)
      if (
        leagueList.length > 0 &&
        !leagueList.some((l) => l.id === selectedLeague)
      ) {
        setSelectedLeague(leagueList[0].id)
      }
    } catch {
      setError('球队列表加载失败，请稍后重试')
    } finally {
      setLoading(false)
    }
  }, [selectedLeague])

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

  const teamCountByLeague = useMemo(() => {
    const map = new Map<string, number>()
    for (const t of teams) {
      map.set(t.leagueId, (map.get(t.leagueId) ?? 0) + 1)
    }
    return map
  }, [teams])

  const filteredLeagueTeams = useMemo(() => {
    const keyword = searchText.trim().toLowerCase()
    if (keyword) {
      return teams.filter(
        (t) =>
          t.name.toLowerCase().includes(keyword) ||
          t.shortName.toLowerCase().includes(keyword),
      )
    }
    return teams.filter((t) => t.leagueId === selectedLeague)
  }, [teams, selectedLeague, searchText])

  return (
    <section>
      <header className="page-header me-header">
        <div className="me-header-top">
          <h1 className="page-title">我的</h1>
          <div className="segment-control" role="tablist" aria-label="我的板块">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'teams'}
              className={`segment-btn${activeTab === 'teams' ? ' active' : ''}`}
              onClick={() => setActiveTab('teams')}
            >
              主队关注
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'history'}
              className={`segment-btn${activeTab === 'history' ? ' active' : ''}`}
              onClick={() => setActiveTab('history')}
            >
              浏览历史{history.length > 0 ? ` (${history.length})` : ''}
            </button>
          </div>
        </div>
      </header>

      <div className="page-content">
        {activeTab === 'history' && (
          <div className="me-section">
            <div className="me-section-header">
              <h2 className="me-section-title">最近浏览记录</h2>
              {history.length > 0 && (
                <button
                  type="button"
                  className="me-clear-btn"
                  onClick={clearHistory}
                >
                  清空历史
                </button>
              )}
            </div>

            {history.length === 0 ? (
              <div className="me-empty-hint">
                暂无浏览记录，去看看资讯或比赛详情吧
              </div>
            ) : (
              <div className="history-list">
                {history.map((item) => (
                  <div
                    key={`${item.type}-${item.id}`}
                    className="history-row"
                  >
                    <Link
                      to={
                        item.type === 'news'
                          ? `/news/${item.id}`
                          : `/matches/${item.id}`
                      }
                      className="history-link"
                    >
                      <div className="history-top">
                        <span
                          className={`history-type-badge history-type-badge--${item.type}`}
                        >
                          {item.type === 'news' ? '资讯' : '比赛'}
                        </span>
                        <span className="history-time">
                          {formatRelativeTime(item.visitedAt)}
                        </span>
                      </div>
                      <div className="history-title">{item.title}</div>
                      <div className="history-sub">{item.subtitle}</div>
                    </Link>
                    <button
                      type="button"
                      className="history-del-btn"
                      onClick={() => removeHistoryItem(item.type, item.id)}
                      aria-label="删除该条记录"
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'teams' && (
          <>
            {loading && (
              <StateMessage type="loading" title="正在加载全部联赛球队..." />
            )}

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
                    <h2 className="me-section-title">我的主队（已关注）</h2>
                    <span className="me-section-count">
                      {followedTeams.length} 支
                    </span>
                  </div>

                  {followedTeams.length === 0 ? (
                    <div className="me-empty-hint">
                      还没有关注任何球队，从下方各联赛中选择你的主队吧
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

                <div className="me-section">
                  <div className="me-section-header">
                    <h2 className="me-section-title">
                      {searchText.trim()
                        ? `搜索结果`
                        : `${leagueMap.get(selectedLeague) ?? '全部'}球队`}
                    </h2>
                    <span className="me-section-count">
                      {filteredLeagueTeams.length} 支
                    </span>
                  </div>

                  <input
                    type="search"
                    className="me-search-input"
                    placeholder="搜索球队名称（如 阿森纳、皇马、海港）"
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                  />

                  {!searchText.trim() && (
                    <div className="me-league-chips" role="tablist">
                      {leagues.map((league) => {
                        const count = teamCountByLeague.get(league.id) ?? 0
                        if (count === 0) return null
                        return (
                          <button
                            key={league.id}
                            type="button"
                            role="tab"
                            aria-selected={selectedLeague === league.id}
                            className={`me-league-chip${selectedLeague === league.id ? ' active' : ''}`}
                            onClick={() => setSelectedLeague(league.id)}
                          >
                            {league.name} ({count})
                          </button>
                        )
                      })}
                    </div>
                  )}

                  {filteredLeagueTeams.length === 0 ? (
                    <div className="me-empty-hint">未找到匹配的球队</div>
                  ) : (
                    <div className="team-list">
                      {filteredLeagueTeams.map((team) => {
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
                                <span className="team-row-name">
                                  {team.name}
                                </span>
                                <span className="team-row-sub">
                                  {leagueMap.get(team.leagueId) ??
                                    team.leagueId}{' '}
                                  · {team.shortName}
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
                  )}
                </div>
              </>
            )}
          </>
        )}
      </div>
    </section>
  )
}
