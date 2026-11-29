import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { StateMessage } from '../components/StateMessage'
import { footballDataService } from '../services'
import type { Article } from '../types/football'
import { formatRelativeTime } from '../utils/time'
import './NewsPage.css'

/** 资讯列表页：按发布时间倒序展示足球资讯 */
export function NewsPage() {
  const [articles, setArticles] = useState<Article[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const loadArticles = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await footballDataService.getArticles()
      // 按发布时间从新到旧倒序排列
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

  return (
    <section>
      <header className="page-header">
        <h1 className="page-title">南看台</h1>
        {!loading && !error && (
          <span className="news-count">共 {articles.length} 篇</span>
        )}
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

        {!loading && !error && articles.length === 0 && (
          <StateMessage
            type="empty"
            title="暂无资讯"
            description="稍后再来看看最新足球动态"
          />
        )}

        {!loading && !error && articles.length > 0 && (
          <div className="news-list">
            {articles.map((article) => (
              <Link
                key={article.id}
                to={`/news/${article.id}`}
                className="news-card"
              >
                <h2 className="news-card-title">{article.title}</h2>
                <p className="news-card-summary">{article.summary}</p>
                <div className="news-card-meta">
                  <div className="news-meta-left">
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
