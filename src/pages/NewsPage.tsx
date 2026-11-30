import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { StateMessage } from '../components/StateMessage'
import { useFollowedTeams } from '../hooks/useFollowedTeams'
import { footballDataService } from '../services'
import type { Article, ArticleRegion } from '../types/football'
import { formatRelativeTime } from '../utils/time'
import './NewsPage.css'

type FeedTab = 'all' | 'hot' | 'international' | 'domestic' | 'following' | 'video'

const DOMESTIC_SOURCES = new Set(['虎扑足球', '直播吧', '新浪足球'])

/** 常见豪门与中超主队虎扑专区直达映射，未收录球队自动回退虎扑精准搜索 */
const HUPU_TEAM_ZONE_URL: Record<string, string> = {
  阿森纳: 'https://bbs.hupu.com/arsenal',
  曼城: 'https://bbs.hupu.com/mancity',
  利物浦: 'https://bbs.hupu.com/liverpool',
  曼联: 'https://bbs.hupu.com/manutd',
  切尔西: 'https://bbs.hupu.com/chelsea',
  热刺: 'https://bbs.hupu.com/hotspur',
  托特纳姆热刺: 'https://bbs.hupu.com/hotspur',
  纽卡斯尔联: 'https://bbs.hupu.com/newcastle',
  纽卡斯尔: 'https://bbs.hupu.com/newcastle',
  阿斯顿维拉: 'https://bbs.hupu.com/astonvilla',
  皇家马德里: 'https://bbs.hupu.com/realmadrid',
  皇马: 'https://bbs.hupu.com/realmadrid',
  巴塞罗那: 'https://bbs.hupu.com/barcelona',
  巴萨: 'https://bbs.hupu.com/barcelona',
  马德里竞技: 'https://bbs.hupu.com/atletico',
  国际米兰: 'https://bbs.hupu.com/inter',
  AC米兰: 'https://bbs.hupu.com/acmilan',
  尤文图斯: 'https://bbs.hupu.com/juventus',
  那不勒斯: 'https://bbs.hupu.com/napoli',
  罗马: 'https://bbs.hupu.com/roma',
  拜仁慕尼黑: 'https://bbs.hupu.com/bayern',
  多特蒙德: 'https://bbs.hupu.com/bvb',
  勒沃库森: 'https://bbs.hupu.com/leverkusen',
  巴黎圣日耳曼: 'https://bbs.hupu.com/psg',
  上海海港: 'https://bbs.hupu.com/shanghaiport',
  上海申花: 'https://bbs.hupu.com/shenhua',
  北京国安: 'https://bbs.hupu.com/guoan',
  山东泰山: 'https://bbs.hupu.com/taishan',
  中国: 'https://bbs.hupu.com/china-soccer',
  中国男足: 'https://bbs.hupu.com/china-soccer',
}

function getHupuZoneUrl(teamName: string): string {
  return (
    HUPU_TEAM_ZONE_URL[teamName] ??
    `https://bbs.hupu.com/search?q=${encodeURIComponent(teamName)}`
  )
}
const TAB_STORAGE_KEY = 'nankantai:news_tab'
const AUTO_REFRESH_MS = 30 * 60 * 1000
const PULL_THRESHOLD = 64

/** 热门推荐关键词：豪门球队、顶级球星与焦点大战（对标虎扑热门） */
const HOT_NEWS_REGEX =
  /阿森纳|枪手|曼城|利物浦|红军|曼联|红魔|切尔西|蓝军|热刺|皇马|皇家马德里|巴萨|巴塞罗那|马竞|国米|国际米兰|AC米兰|米兰|尤文|拜仁|多特|勒沃库森|巴黎|大巴黎|梅西|C罗|罗纳尔多|姆巴佩|哈兰德|贝林厄姆|维尼修斯|亚马尔|萨拉赫|凯恩|德布劳内|罗德里|萨卡|帕尔默|劳塔罗|莱万|佩德里|维尔茨|穆西亚拉|孙兴慜|武磊|国足|中国男足|中国U17|上海海港|上海申花|北京国安|山东泰山|欧冠|世界杯|国家德比|曼市德比|北伦敦德比|绝杀|官宣|Here we go/i

function isHotArticle(article: Article): boolean {
  if (article.mediaType === 'video') return false
  if (article.relatedTeamIds.length > 0) return true
  return HOT_NEWS_REGEX.test(`${article.title} ${article.summary}`)
}

function getArticleRegion(article: Article): ArticleRegion {
  if (article.region) return article.region
  return DOMESTIC_SOURCES.has(article.source) ? 'domestic' : 'international'
}

function readInitialTab(): FeedTab {
  try {
    const saved = window.sessionStorage.getItem(TAB_STORAGE_KEY)
    if (
      saved === 'all' ||
      saved === 'hot' ||
      saved === 'international' ||
      saved === 'domestic' ||
      saved === 'following' ||
      saved === 'video'
    ) {
      return saved
    }
  } catch {
    // 忽略 sessionStorage 异常
  }
  return 'all'
}

function formatClock(ts: number): string {
  const d = new Date(ts)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

const FOLLOWED_ARCHIVE_KEY = 'nankantai:followed_news_archive_v1'

function readFollowedArchive(): Record<string, Article[]> {
  try {
    const raw = window.localStorage.getItem(FOLLOWED_ARCHIVE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, Article[]>)
      : {}
  } catch {
    return {}
  }
}

function writeFollowedArchive(archive: Record<string, Article[]>) {
  try {
    window.localStorage.setItem(FOLLOWED_ARCHIVE_KEY, JSON.stringify(archive))
  } catch {
    // 忽略存储空间限制
  }
}

/** 资讯列表页：30 分钟缓存秒开 + 下拉刷新最新 + 动态主队关注(保底10条) + B站视频 */
export function NewsPage() {
  const navigate = useNavigate()
  const { followedTeamIds } = useFollowedTeams()
  const initialCache = useMemo(
    () => footballDataService.peekCache?.() ?? null,
    [],
  )
  const [articles, setArticles] = useState<Article[]>(
    () => initialCache?.articles ?? [],
  )
  const [followedExtraArticles, setFollowedExtraArticles] = useState<Article[]>(
    [],
  )
  const [followedTeamsInfo, setFollowedTeamsInfo] = useState<
    Array<{ id: string; name: string }>
  >([])
  const [loadingFollowed, setLoadingFollowed] = useState(false)
  const [followedRefreshTick, setFollowedRefreshTick] = useState(0)
  const [activeTab, setActiveTab] = useState<FeedTab>(readInitialTab)
  const [loading, setLoading] = useState(
    () => (initialCache?.articles.length ?? 0) === 0,
  )
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [lastUpdated, setLastUpdated] = useState<number>(() => Date.now())

  // 下拉刷新手势状态
  const touchStartYRef = useRef<number | null>(null)
  const [pullDistance, setPullDistance] = useState(0)

  const handleSelectTab = (tab: FeedTab) => {
    setActiveTab(tab)
    try {
      window.sessionStorage.setItem(TAB_STORAGE_KEY, tab)
    } catch {
      // 忽略异常
    }
  }

  const loadArticles = useCallback(async (forceRefresh = false) => {
    if (forceRefresh) {
      setRefreshing(true)
    }
    setError(null)
    try {
      const data = await footballDataService.getArticles(forceRefresh)
      const sorted = [...data].sort(
        (a, b) =>
          new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime(),
      )
      setArticles(sorted)
      setLastUpdated(Date.now())
      if (forceRefresh) {
        setFollowedRefreshTick((n) => n + 1)
      }
    } catch {
      setError('资讯加载失败，请稍后重试')
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    void loadArticles(false)
    const timer = window.setInterval(() => {
      void loadArticles(false)
    }, AUTO_REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [loadArticles])

  // 动态拉取并归档用户当前所关注任意主队的专属新闻 + 虎扑专区热帖，确保单队稳定 20+ 条
  useEffect(() => {
    if (activeTab !== 'following' || followedTeamIds.length === 0) return
    let cancelled = false

    const loadTeamNews = async () => {
      const archive = readFollowedArchive()
      const archivedForCurrent: Article[] = []
      const seenArchive = new Set<string>()
      for (const tid of followedTeamIds) {
        for (const item of archive[tid] ?? []) {
          if (!seenArchive.has(item.id)) {
            seenArchive.add(item.id)
            archivedForCurrent.push(item)
          }
        }
      }
      if (archivedForCurrent.length > 0 && !cancelled) {
        setFollowedExtraArticles(archivedForCurrent)
      }

      setLoadingFollowed(archivedForCurrent.length === 0)
      try {
        const allTeams = await footballDataService.getTeams()
        const teamMap = new Map(allTeams.map((t) => [t.id, t]))
        const targetTeams = followedTeamIds
          .map((id) => ({ id, name: teamMap.get(id)?.name || '' }))
          .filter((t) => Boolean(t.name))

        if (!cancelled) {
          setFollowedTeamsInfo(targetTeams)
        }
        if (targetTeams.length === 0) return
        const freshTeamArticles = await footballDataService.getTeamNews(
          targetTeams,
          followedRefreshTick > 0,
        )
        if (cancelled) return

        // 更新每个主队的本地历史归档（每队最多保留 40 条，保证 20+ 条稳定可读）
        const nextArchive = { ...archive }
        for (const t of targetTeams) {
          const prevList = nextArchive[t.id] ?? []
          const freshForTeam = freshTeamArticles.filter((a) =>
            a.relatedTeamIds.includes(t.id),
          )
          const mainForTeam = articles.filter((a) =>
            a.relatedTeamIds.includes(t.id),
          )
          const mergedMap = new Map<string, Article>()
          for (const a of [...freshForTeam, ...mainForTeam, ...prevList]) {
            if (!mergedMap.has(a.id)) mergedMap.set(a.id, a)
          }
          nextArchive[t.id] = Array.from(mergedMap.values())
            .sort(
              (a, b) =>
                new Date(b.publishedAt).getTime() -
                new Date(a.publishedAt).getTime(),
            )
            .slice(0, 40)
        }
        writeFollowedArchive(nextArchive)

        const combinedMap = new Map<string, Article>()
        for (const t of targetTeams) {
          for (const a of nextArchive[t.id] ?? []) {
            if (!combinedMap.has(a.id)) combinedMap.set(a.id, a)
          }
        }
        setFollowedExtraArticles(
          Array.from(combinedMap.values()).sort(
            (a, b) =>
              new Date(b.publishedAt).getTime() -
              new Date(a.publishedAt).getTime(),
          ),
        )
      } finally {
        if (!cancelled) setLoadingFollowed(false)
      }
    }

    void loadTeamNews()
    return () => {
      cancelled = true
    }
  }, [activeTab, followedTeamIds, articles, followedRefreshTick])

  const handleTouchStart = (e: React.TouchEvent) => {
    if (window.scrollY <= 0 && !refreshing) {
      touchStartYRef.current = e.touches[0]?.clientY ?? null
    } else {
      touchStartYRef.current = null
    }
  }

  const handleTouchMove = (e: React.TouchEvent) => {
    if (touchStartYRef.current === null || refreshing) return
    const currentY = e.touches[0]?.clientY ?? touchStartYRef.current
    const delta = currentY - touchStartYRef.current
    if (delta > 0 && window.scrollY <= 0) {
      // 阻尼拉动效果，最大 96px
      setPullDistance(Math.min(96, Math.round(delta * 0.45)))
    } else {
      setPullDistance(0)
    }
  }

  const handleTouchEnd = () => {
    if (touchStartYRef.current === null) return
    touchStartYRef.current = null
    if (pullDistance >= PULL_THRESHOLD && !refreshing) {
      setPullDistance(0)
      void loadArticles(true)
    } else {
      setPullDistance(0)
    }
  }

  const visibleArticles = useMemo(() => {
    if (activeTab === 'all') {
      return articles.filter((a) => a.mediaType !== 'video')
    }
    if (activeTab === 'hot') {
      return articles.filter((a) => isHotArticle(a))
    }
    if (activeTab === 'international') {
      return articles.filter(
        (a) => a.mediaType !== 'video' && getArticleRegion(a) === 'international',
      )
    }
    if (activeTab === 'domestic') {
      return articles.filter(
        (a) => a.mediaType !== 'video' && getArticleRegion(a) === 'domestic',
      )
    }
    if (activeTab === 'video') {
      return articles.filter((a) => a.mediaType === 'video')
    }
    const followedSet = new Set(followedTeamIds)
    const map = new Map<string, Article>()
    for (const a of followedExtraArticles) {
      if (a.relatedTeamIds.some((tid) => followedSet.has(tid))) {
        map.set(a.id, a)
      }
    }
    for (const a of articles) {
      if (a.relatedTeamIds.some((tid) => followedSet.has(tid)) && !map.has(a.id)) {
        map.set(a.id, a)
      }
    }
    return Array.from(map.values()).sort(
      (a, b) =>
        new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime(),
    )
  }, [articles, followedExtraArticles, activeTab, followedTeamIds])

  const counts = useMemo(() => {
    let domestic = 0
    let international = 0
    let video = 0
    for (const a of articles) {
      if (a.mediaType === 'video') {
        video += 1
      } else if (getArticleRegion(a) === 'domestic') {
        domestic += 1
      } else {
        international += 1
      }
    }
    return { domestic, international, video }
  }, [articles])

  const pullHint = refreshing
    ? '正在刷新最新资讯...'
    : pullDistance >= PULL_THRESHOLD
      ? '松手立即刷新'
      : '下拉刷新最新资讯'

  return (
    <section
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
    >
      <header className="page-header news-header">
        <div className="news-header-top">
          <h1 className="page-title">南看台</h1>
          <button
            type="button"
            className="news-refresh-btn"
            onClick={() => void loadArticles(true)}
            disabled={refreshing}
            aria-label="刷新最新资讯"
          >
            <span className={refreshing ? 'spin-icon' : ''}>↻</span>
            <span>{refreshing ? '刷新中' : '刷新'}</span>
          </button>
        </div>

        <div className="news-tabs news-tabs--six" role="tablist" aria-label="资讯板块">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'all'}
            className={`news-tab-btn${activeTab === 'all' ? ' active' : ''}`}
            onClick={() => handleSelectTab('all')}
          >
            全部
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'hot'}
            className={`news-tab-btn${activeTab === 'hot' ? ' active' : ''}`}
            onClick={() => handleSelectTab('hot')}
          >
            热门
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'international'}
            className={`news-tab-btn${activeTab === 'international' ? ' active' : ''}`}
            onClick={() => handleSelectTab('international')}
          >
            国际
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'domestic'}
            className={`news-tab-btn${activeTab === 'domestic' ? ' active' : ''}`}
            onClick={() => handleSelectTab('domestic')}
          >
            国内
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'following'}
            className={`news-tab-btn${activeTab === 'following' ? ' active' : ''}`}
            onClick={() => handleSelectTab('following')}
          >
            关注
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'video'}
            className={`news-tab-btn${activeTab === 'video' ? ' active' : ''}`}
            onClick={() => handleSelectTab('video')}
          >
            视频{counts.video > 0 ? `(${counts.video})` : ''}
          </button>
        </div>
      </header>

      {(pullDistance > 0 || refreshing) && (
        <div
          className="pull-refresh-indicator"
          style={{ height: refreshing ? 40 : Math.max(28, pullDistance) }}
        >
          <span>{pullHint}</span>
        </div>
      )}

      <div className="page-content">
        {!loading && !error && articles.length > 0 && (
          <div className="news-status-bar">
            <span>
              更新于 {formatClock(lastUpdated)} · 每 30 分钟自动更新
            </span>
            <span>下拉刷新最新</span>
          </div>
        )}

        {loading && <StateMessage type="loading" title="正在加载资讯..." />}

        {!loading && error && (
          <StateMessage
            type="error"
            title={error}
            actionLabel="重新加载"
            onAction={() => void loadArticles(true)}
          />
        )}

        {!loading &&
          !error &&
          activeTab === 'following' &&
          followedTeamIds.length === 0 && (
            <StateMessage
              type="empty"
              title="你还没有关注任何球队"
              description="在“我的”页面关注主队后，这里会汇总相关资讯"
              actionLabel="去关注主队"
              onAction={() => navigate('/me')}
            />
          )}

        {!loading &&
          !error &&
          activeTab === 'following' &&
          loadingFollowed &&
          visibleArticles.length === 0 && (
            <StateMessage type="loading" title="正在拉取主队专属资讯..." />
          )}

        {!loading &&
          !error &&
          !(activeTab === 'following' && loadingFollowed) &&
          !(activeTab === 'following' && followedTeamIds.length === 0) &&
          visibleArticles.length === 0 && (
            <StateMessage
              type="empty"
              title="暂无相关资讯"
              description={
                activeTab === 'following'
                  ? '已关注的球队近期暂无新资讯，可以切回“全部”看看'
                  : '下拉刷新试试获取最新足球动态'
              }
            />
          )}

        {!loading &&
          !error &&
          activeTab === 'following' &&
          followedTeamsInfo.length > 0 && (
            <div className="followed-zones-bar">
              <div className="followed-zones-head">
                <span className="followed-zones-title">主队虎扑专区</span>
                <span>已聚合 {visibleArticles.length} 条</span>
              </div>
              <div className="followed-zones-links">
                {followedTeamsInfo.map((t) => (
                  <a
                    key={t.id}
                    href={getHupuZoneUrl(t.name)}
                    target="_blank"
                    rel="noreferrer"
                    className="followed-zone-pill"
                  >
                    虎扑 · {t.name}专区 ↗
                  </a>
                ))}
              </div>
            </div>
          )}

        {!loading && !error && visibleArticles.length > 0 && (
          <div className="news-list">
            {visibleArticles.map((article) => {
              const region = getArticleRegion(article)
              return (
                <Link
                  key={article.id}
                  to={`/news/${article.id}`}
                  className="news-card"
                >
                  <h2 className="news-card-title">{article.title}</h2>
                  <p className="news-card-summary">{article.summary}</p>
                  <div className="news-card-meta">
                    <div className="news-meta-left">
                      <span
                        className={`news-region-badge news-region-badge--${region}`}
                      >
                        {region === 'domestic' ? '国内' : '国际'}
                      </span>
                      <span className="news-source-pill">{article.source}</span>
                      {article.mediaType === 'video' && (
                        <span className="news-video-badge">▶ 视频</span>
                      )}
                      <span className="news-tag" data-tag={article.tag}>
                        {article.tag}
                      </span>
                    </div>
                    <time dateTime={article.publishedAt}>
                      {formatRelativeTime(article.publishedAt)}
                    </time>
                  </div>
                </Link>
              )
            })}
          </div>
        )}
      </div>
    </section>
  )
}
