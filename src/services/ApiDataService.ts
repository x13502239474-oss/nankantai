import type {
  Article,
  League,
  LeagueStandings,
  Match,
  Team,
} from '../types/football'
import type { FootballDataService } from './FootballDataService'
import { MockDataService } from './MockDataService'

const LIVE_LEAGUES: League[] = [
  { id: 'eng.1', name: '英超' },
  { id: 'esp.1', name: '西甲' },
  { id: 'ita.1', name: '意甲' },
  { id: 'ger.1', name: '德甲' },
  { id: 'fra.1', name: '法甲' },
  { id: 'uefa.champions', name: '欧冠' },
  { id: 'uefa.europa', name: '欧联' },
  { id: 'uefa.europa.conf', name: '欧协联' },
  { id: 'chn.1', name: '中超' },
  { id: 'afc.champions', name: '亚冠' },
  { id: 'fifa.world.u17', name: 'U17世界杯' },
  { id: 'uefa.nations', name: '欧国联' },
  { id: 'intl', name: '国家队' },
  { id: 'jpn.1', name: '日职联' },
  { id: 'ksa.1', name: '沙特联' },
  { id: 'ned.1', name: '荷甲' },
  { id: 'por.1', name: '葡超' },
  { id: 'tur.1', name: '土超' },
  { id: 'eng.2', name: '英冠' },
  { id: 'usa.1', name: '美职联' },
  { id: 'fifa.worldq.afc', name: '亚预赛' },
  { id: 'fifa.worldq.uefa', name: '欧预赛' },
  { id: 'fifa.world', name: '世界杯' },
  { id: 'afc.cup', name: '亚冠二级' },
]

/** 检测响应是否为合法 JSON（本地 Vite dev 无 Pages Functions 时会返回 HTML，用于优雅回退） */
async function fetchApiJson<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url)
    const contentType = res.headers.get('content-type') || ''
    if (!res.ok || !contentType.includes('application/json')) {
      return null
    }
    return (await res.json()) as T
  } catch {
    return null
  }
}

const DOMESTIC_LEAGUE_IDS = new Set([
  'eng.1',
  'esp.1',
  'ita.1',
  'ger.1',
  'fra.1',
  'chn.1',
  'jpn.1',
  'ksa.1',
  'ned.1',
  'por.1',
  'tur.1',
  'eng.2',
])

const ARTICLES_CACHE_KEY = 'nankantai:articles_cache_v6'
const ARTICLES_CACHE_TTL_MS = 30 * 60 * 1000 // 30 分钟
const MATCHES_CACHE_TTL_MS = 3 * 60 * 1000 // 3 分钟（大幅加快页面切换速度）
const STANDINGS_CACHE_TTL_MS = 10 * 60 * 1000 // 10 分钟
const MATCH_DETAIL_TTL_MS = 45 * 1000 // 45 秒
const TEAM_NEWS_TTL_MS = 15 * 60 * 1000 // 15 分钟

function readPersistedArticles(): { articles: Article[]; cachedAt: number } | null {
  try {
    const raw = window.localStorage.getItem(ARTICLES_CACHE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { articles?: Article[]; cachedAt?: number }
    if (!Array.isArray(parsed.articles) || typeof parsed.cachedAt !== 'number') {
      return null
    }
    return { articles: parsed.articles, cachedAt: parsed.cachedAt }
  } catch {
    return null
  }
}

function writePersistedArticles(articles: Article[], cachedAt: number) {
  try {
    window.localStorage.setItem(
      ARTICLES_CACHE_KEY,
      JSON.stringify({ articles, cachedAt }),
    )
  } catch {
    // 忽略存储空间不足错误
  }
}

/**
 * 真实实时数据服务实现（带多级内存 + localStorage 缓存，页面切换 0 延迟秒开）
 */
export class ApiDataService implements FootballDataService {
  private readonly fallback = new MockDataService()
  private readonly teamCache = new Map<string, Team>()
  private readonly standingsCache = new Map<
    string,
    { data: LeagueStandings; at: number }
  >()
  private readonly matchesByDateCache = new Map<
    string,
    { data: Match[]; at: number }
  >()
  private readonly teamScheduleCache = new Map<
    string,
    { data: Match[]; at: number }
  >()
  private readonly matchDetailCache = new Map<
    string,
    { data: Match; at: number }
  >()
  private readonly teamNewsCache = new Map<
    string,
    { data: Article[]; at: number }
  >()
  private readonly extraArticlesById = new Map<string, Article>()
  private matchesCache: Match[] | null = null
  private articlesCache: Article[] | null = null
  private articlesCachedAt = 0
  private allTeamsLoaded = false
  private teamsLoadingPromise: Promise<Team[]> | null = null
  private usingFallback = false

  constructor() {
    const persisted = readPersistedArticles()
    if (persisted && persisted.articles.length > 0) {
      this.articlesCache = persisted.articles
      this.articlesCachedAt = persisted.cachedAt
    }
  }

  private mergeTeams(teams: Team[]) {
    for (const team of teams) {
      const existing = this.teamCache.get(team.id)
      if (
        existing &&
        DOMESTIC_LEAGUE_IDS.has(existing.leagueId) &&
        !DOMESTIC_LEAGUE_IDS.has(team.leagueId)
      ) {
        this.teamCache.set(team.id, {
          ...team,
          leagueId: existing.leagueId,
        })
      } else {
        this.teamCache.set(team.id, team)
      }
    }
  }

  peekCache() {
    const matchesByDate: Record<string, Match[]> = {}
    for (const [dk, entry] of this.matchesByDateCache.entries()) {
      matchesByDate[dk] = entry.data
    }
    return {
      leagues: [...LIVE_LEAGUES],
      teams: Array.from(this.teamCache.values()),
      articles: this.articlesCache ? [...this.articlesCache] : [],
      matchesByDate,
    }
  }

  async getLeagues(): Promise<League[]> {
    if (this.usingFallback) {
      return this.fallback.getLeagues()
    }
    return [...LIVE_LEAGUES]
  }

  async getTeams(): Promise<Team[]> {
    if (this.usingFallback) {
      return this.fallback.getTeams()
    }
    if (this.allTeamsLoaded) {
      return Array.from(this.teamCache.values())
    }
    if (!this.teamsLoadingPromise) {
      this.teamsLoadingPromise = (async () => {
        await Promise.all([
          this.getStandings('eng.1'),
          this.getStandings('esp.1'),
          this.getStandings('ita.1'),
          this.getStandings('ger.1'),
          this.getStandings('fra.1'),
          this.getStandings('chn.1'),
          this.getStandings('uefa.champions'),
        ])
        if (!this.usingFallback) {
          this.allTeamsLoaded = true
        }
        this.teamsLoadingPromise = null
        return this.usingFallback
          ? this.fallback.getTeams()
          : Array.from(this.teamCache.values())
      })()
    }
    return this.teamsLoadingPromise
  }

  async getArticles(forceRefresh = false): Promise<Article[]> {
    const now = Date.now()
    if (!forceRefresh) {
      if (
        this.articlesCache &&
        now - this.articlesCachedAt < ARTICLES_CACHE_TTL_MS
      ) {
        return [...this.articlesCache]
      }
      const persisted = readPersistedArticles()
      if (
        persisted &&
        persisted.articles.length > 0 &&
        now - persisted.cachedAt < ARTICLES_CACHE_TTL_MS
      ) {
        this.articlesCache = persisted.articles
        this.articlesCachedAt = persisted.cachedAt
        return [...persisted.articles]
      }
    }

    const endpoint = forceRefresh ? `/api/news?force=1&t=${now}` : '/api/news'
    const videosEndpoint = forceRefresh
      ? `/api/videos?force=1&t=${now}`
      : '/api/videos'
    const [data, videosData] = await Promise.all([
      fetchApiJson<{ articles: Article[] }>(endpoint),
      fetchApiJson<{ articles: Article[] }>(videosEndpoint),
    ])
    const mainArticles = Array.isArray(data?.articles) ? data.articles : []
    const biliArticles = Array.isArray(videosData?.articles)
      ? videosData.articles
      : []
    const mergedMap = new Map<string, Article>()
    for (const a of [...biliArticles, ...mainArticles]) {
      if (!mergedMap.has(a.id)) mergedMap.set(a.id, a)
    }
    const merged = Array.from(mergedMap.values())

    if (merged.length === 0) {
      if (this.articlesCache) return [...this.articlesCache]
      const persisted = readPersistedArticles()
      if (persisted && persisted.articles.length > 0) {
        this.articlesCache = persisted.articles
        this.articlesCachedAt = persisted.cachedAt
        return [...persisted.articles]
      }
      return this.fallback.getArticles()
    }
    this.articlesCache = merged
    this.articlesCachedAt = now
    writePersistedArticles(merged, now)
    return [...merged]
  }

  async getTeamNews(
    teams: Array<{ id: string; name: string }>,
    forceRefresh = false,
  ): Promise<Article[]> {
    if (teams.length === 0) return []
    const cacheKey = teams
      .map((t) => `${t.id}:${t.name}`)
      .sort()
      .join('|')
    const now = Date.now()
    const cached = this.teamNewsCache.get(cacheKey)
    if (!forceRefresh && cached && now - cached.at < TEAM_NEWS_TTL_MS) {
      return [...cached.data]
    }

    const param = encodeURIComponent(
      teams
        .slice(0, 5)
        .map((t) => `${t.id}::${t.name}`)
        .join(','),
    )
    const endpoint = forceRefresh
      ? `/api/team-news?teams=${param}&force=1&t=${now}`
      : `/api/team-news?teams=${param}`
    const data = await fetchApiJson<{ articles: Article[] }>(endpoint)
    if (!data || !Array.isArray(data.articles)) {
      return cached ? [...cached.data] : []
    }
    for (const a of data.articles) {
      this.extraArticlesById.set(a.id, a)
    }
    this.teamNewsCache.set(cacheKey, { data: data.articles, at: now })
    return [...data.articles]
  }

  async getArticleById(id: string): Promise<Article | null> {
    const extra = this.extraArticlesById.get(id)
    if (extra) return extra
    if (!this.articlesCache) {
      await this.getArticles()
    }
    const found = this.articlesCache?.find((a) => a.id === id)
    if (found) return found
    // 回退检查本地主队历史归档，确保从“关注”页历史文章点进详情永不 404
    try {
      const raw = window.localStorage.getItem(
        'nankantai:followed_news_archive_v1',
      )
      if (raw) {
        const archive = JSON.parse(raw) as Record<string, Article[]>
        for (const list of Object.values(archive)) {
          const hit = list.find((a) => a.id === id)
          if (hit) return hit
        }
      }
    } catch {
      // 忽略异常
    }
    return this.fallback.getArticleById(id)
  }

  async getMatches(dateKey?: string): Promise<Match[]> {
    const key = dateKey || '__today__'
    const now = Date.now()
    const cached = this.matchesByDateCache.get(key)
    if (cached && now - cached.at < MATCHES_CACHE_TTL_MS) {
      return [...cached.data]
    }

    const query = dateKey ? `?date=${encodeURIComponent(dateKey)}` : ''
    const data = await fetchApiJson<{
      matches: Match[]
      teams: Team[]
    }>(`/api/matches${query}`)

    if (!data || !Array.isArray(data.matches)) {
      if (cached) return [...cached.data]
      if (this.matchesCache) return [...this.matchesCache]
      this.usingFallback = true
      return this.fallback.getMatches(dateKey)
    }

    this.usingFallback = false
    this.matchesByDateCache.set(key, { data: data.matches, at: now })
    this.matchesCache = data.matches
    if (Array.isArray(data.teams)) {
      this.mergeTeams(data.teams)
    }
    return [...data.matches]
  }

  async getTeamSchedule(teamIds: string[]): Promise<Match[]> {
    if (teamIds.length === 0) return []
    if (this.usingFallback) {
      return this.fallback.getTeamSchedule(teamIds)
    }
    const cacheKey = [...teamIds].sort().join(',')
    const now = Date.now()
    const cached = this.teamScheduleCache.get(cacheKey)
    if (cached && now - cached.at < MATCHES_CACHE_TTL_MS) {
      return [...cached.data]
    }

    const query = encodeURIComponent(teamIds.join(','))
    const data = await fetchApiJson<{
      matches: Match[]
      teams: Team[]
    }>(`/api/team-schedule?ids=${query}`)

    if (!data || !Array.isArray(data.matches)) {
      return cached ? [...cached.data] : this.fallback.getTeamSchedule(teamIds)
    }
    if (Array.isArray(data.teams)) {
      this.mergeTeams(data.teams)
    }
    if (data.matches.length > 0) {
      this.teamScheduleCache.set(cacheKey, { data: data.matches, at: now })
    }
    return [...data.matches]
  }

  async getMatchById(id: string): Promise<Match | null> {
    const now = Date.now()
    const cached = this.matchDetailCache.get(id)
    if (cached && now - cached.at < MATCH_DETAIL_TTL_MS) {
      return cached.data
    }

    if (id.includes('__')) {
      const detail = await fetchApiJson<{ match: Match; teams: Team[] }>(
        `/api/match?id=${encodeURIComponent(id)}`,
      )
      if (detail?.match) {
        if (Array.isArray(detail.teams)) {
          this.mergeTeams(detail.teams)
        }
        this.matchDetailCache.set(id, { data: detail.match, at: now })
        return detail.match
      }
    }

    if (!this.matchesCache) {
      await this.getMatches()
    }
    const found = this.matchesCache?.find((m) => m.id === id)
    if (found) return found
    return this.fallback.getMatchById(id)
  }

  async getStandings(leagueId?: string): Promise<LeagueStandings[]> {
    if (this.usingFallback) {
      return this.fallback.getStandings(leagueId)
    }
    const targetLeague = leagueId || 'eng.1'
    const now = Date.now()
    const cached = this.standingsCache.get(targetLeague)
    if (cached && now - cached.at < STANDINGS_CACHE_TTL_MS) {
      return [cached.data]
    }

    const data = await fetchApiJson<{
      standing: LeagueStandings
      teams: Team[]
    }>(`/api/standings?league=${encodeURIComponent(targetLeague)}`)

    if (!data || !data.standing) {
      if (cached) return [cached.data]
      if (this.standingsCache.size === 0) {
        this.usingFallback = true
        return this.fallback.getStandings(leagueId)
      }
      return []
    }

    this.standingsCache.set(targetLeague, { data: data.standing, at: now })
    if (Array.isArray(data.teams)) {
      this.mergeTeams(data.teams)
    }
    return [data.standing]
  }
}
