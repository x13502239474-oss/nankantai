import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { StateMessage } from '../components/StateMessage'
import { useFollowedTeams } from '../hooks/useFollowedTeams'
import { footballDataService } from '../services'
import type { Article } from '../types/football'
import { formatRelativeTime } from '../utils/time'
import './NewsPage.css'

type FeedFilter = 'all' | 'following'

/** 资讯列表页：按发布时间倒序展示足球资讯，支持“全部 / 关注”切换 */
export function NewsPage() {
  const navigate = useNavigate()
  const { followedTeamIds } = useFollowedTeams()
  const [articles, setArticles] = useState<Article[]>([])
  const [filter, setFilter] = useState<FeedFilter>('all')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const loadArticles = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await footballDataService.getArticles()
      const sorted = [...data].sort(
        (a, b) =>
          new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime(),
      )
      setArticles(sorted)
    } catch {
      setError('资讯加载失败，请稍后重试')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadArticles()
  }, [loadArticles])

  const visibleArticles = useMemo(() => {
    if (filter === 'all') return articles
    const followedSet = new Set(followedTeamIds)
    return articles.filter((article) =>
      article.relatedTeamIds.some((teamId) => followedSet.has(teamId)),
    )
  }, [articles, filter, followedTeamIds])

  return (
    <section>
      <header className="page-header">
        <h1 className="page-title">南看台</h1>
        <div className="segment-control" role="tablist" aria-label="资讯范围">
          <button
            type="button"
            role="tab"
            aria-selected={filter === 'all'}
            className={`segment-btn${filter === 'all' ? ' active' : ''}`}
            onClick={() => setFilter('all')}
          >
            全部
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={filter === 'following'}
            className={`segment-btn${filter === 'following' ? ' active' : ''}`}
            onClick={() => setFilter('following')}
          >
            关注
          </button>
        </div>
      </header>

      <div className="page-content">
        {loading && <StateMessage type="loading" title="正在加载资讯..." />}

        {!loading && error && (
          <StateMessage
            type="error"
            title={error}
            actionLabel="重新加载"
            onAction={loadArticles}
          />
        )}

        {!loading && !error && filter === 'following' && followedTeamIds.length === 0 && (
          <StateMessage
            type="empty"
            title="你还没有关注任何球队"
            description="关注喜欢的球队后，这里会只显示相关资讯"
            actionLabel="去关注球队"
            onAction={() => navigate('/me')}
          />
        )}

        {!loading &&
          !error &&
          !(filter === 'following' && followedTeamIds.length === 0) &&
          visibleArticles.length === 0 && (
            <StateMessage
              type="empty"
              title="暂无相关资讯"
              description={
                filter === 'following'
                  ? '已关注的球队近期暂无新资讯，可以切回“全部”看看'
                  : '稍后再来看看最新足球动态'
              }
            />
          )}

        {!loading && !error && visibleArticles.length > 0 && (
          <div className="news-list">
            {visibleArticles.map((article) => (
              <Link
                key={article.id}
                to={`/news/${article.id}`}
                className="news-card"
              >
                <h2 className="news-card-title">{article.title}</h2>
                <p className="news-card-summary">{article.summary}</p>
                <div className="news-card-meta">
                  <div className="news-meta-left">
                    {article.mediaType === 'video' && (
                      <span className="news-video-badge">▶ 视频</span>
                    )}
                    <span className="news-tag" data-tag={article.tag}>
                      {article.tag}
                    </span>
                    <span>{article.source}</span>
                  </div>
                  <time dateTime={article.publishedAt}>
                    {formatRelativeTime(article.publishedAt)}
                  </time>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}
