import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { StateMessage } from '../components/StateMessage'
import { footballDataService } from '../services'
import type { Article, Team } from '../types/football'
import { formatDateTime } from '../utils/time'
import './NewsDetailPage.css'

/** 资讯详情页：展示完整标题、来源、发布时间与分段正文 */
export function NewsDetailPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()

  const [article, setArticle] = useState<Article | null>(null)
  const [teamMap, setTeamMap] = useState<Map<string, Team>>(new Map())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const loadDetail = useCallback(async () => {
    if (!id) {
      setArticle(null)
      setLoading(false)
      return
    }
    setLoading(true)
    setError(null)
    try {
      const [foundArticle, teams] = await Promise.all([
        footballDataService.getArticleById(id),
        footballDataService.getTeams(),
      ])
      setArticle(foundArticle)
      setTeamMap(new Map(teams.map((t) => [t.id, t])))
    } catch {
      setError('资讯详情加载失败，请稍后重试')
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
      navigate('/news')
    }
  }

  const paragraphs = article
    ? article.body.split(/\n+/).filter((p) => p.trim().length > 0)
    : []

  return (
    <section>
      <header className="page-header detail-header">
        <button
          type="button"
          className="back-btn"
          onClick={handleBack}
          aria-label="返回资讯列表"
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
        <h1 className="detail-header-title">资讯详情</h1>
      </header>

      <div className="page-content">
        {loading && <StateMessage type="loading" title="正在加载正文..." />}

        {!loading && error && (
          <StateMessage
            type="error"
            title={error}
            actionLabel="重新加载"
            onAction={loadDetail}
          />
        )}

        {!loading && !error && !article && (
          <StateMessage
            type="empty"
            title="未找到该篇资讯"
            description="文章可能已被移除或链接有误"
            actionLabel="返回资讯列表"
            onAction={() => navigate('/news')}
          />
        )}

        {!loading && !error && article && (
          <article className="article-container">
            <h2 className="article-title">{article.title}</h2>
            <div className="article-meta">
              <span className="news-tag" data-tag={article.tag}>
                {article.tag}
              </span>
              <span>{article.source}</span>
              <time dateTime={article.publishedAt}>
                {formatDateTime(article.publishedAt)}
              </time>
            </div>

            {article.videoUrl && (
              <div className="article-video-wrap">
                <iframe
                  className="article-video-frame"
                  src={article.videoUrl}
                  title={article.title}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                />
              </div>
            )}

            <p className="article-summary">{article.summary}</p>

            <div className="article-body">
              {paragraphs.map((paragraph, index) => (
                <p key={index} className="article-paragraph">
                  {paragraph}
                </p>
              ))}
            </div>

            {article.sourceUrl &&
              (() => {
                const isForeignArticle =
                  article.mediaType !== 'video' &&
                  article.source !== '虎扑足球' &&
                  article.source !== '直播吧' &&
                  article.source !== '示例数据'

                if (isForeignArticle) {
                  const translatedUrl = `https://translate.google.com/translate?sl=auto&tl=zh-CN&u=${encodeURIComponent(article.sourceUrl)}`
                  return (
                    <div className="article-link-group">
                      <a
                        href={translatedUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="article-source-link"
                      >
                        中文翻译阅读原报道 ↗
                      </a>
                      <a
                        href={article.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="article-source-link article-source-link--secondary"
                      >
                        查看外语原页 ↗
                      </a>
                    </div>
                  )
                }

                return (
                  <a
                    href={article.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="article-source-link"
                  >
                    {article.mediaType === 'video'
                      ? '前往原频道观看 ↗'
                      : '阅读原报道 ↗'}
                  </a>
                )
              })()}

            {article.relatedTeamIds.length > 0 && (
              <div className="article-teams">
                <span className="article-teams-label">相关球队：</span>
                {article.relatedTeamIds.map((teamId) => (
                  <span key={teamId} className="article-team-chip">
                    {teamMap.get(teamId)?.name ?? teamId}
                  </span>
                ))}
              </div>
            )}
          </article>
        )}
      </div>
    </section>
  )
}
