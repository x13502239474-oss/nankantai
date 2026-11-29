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
  { id: 'PL', name: '英超' },
  { id: 'PD', name: '西甲' },
  { id: 'SA', name: '意甲' },
  { id: 'BL1', name: '德甲' },
  { id: 'FL1', name: '法甲' },
  { id: 'CL', name: '欧冠' },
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

/**
 * 真实实时数据服务实现（通过 Cloudflare Pages Functions `/api/*` 中转）
 * 本地 `npm run dev` 未启动 Cloudflare Functions 时自动回退到 MockDataService
 */
export class ApiDataService implements FootballDataService {
  private readonly fallback = new MockDataService()
  private readonly teamCache = new Map<string, Team>()
  private readonly standingsCache = new Map<string, LeagueStandings>()
  private matchesCache: Match[] | null = null
  private articlesCache: Article[] | null = null
  private usingFallback = false

  private mergeTeams(teams: Team[]) {
    for (const team of teams) {
      this.teamCache.set(team.id, team)
    }
  }

  async getLeagues(): Promise<League[]> {
    if (this.usingFallback) {
      return this.fallback.getLeagues()
    }
    // 尝试探测一次接口可用性
    if (this.matchesCache === null) {
      await this.getMatches()
    }
    return this.usingFallback ? this.fallback.getLeagues() : [...LIVE_LEAGUES]
  }

  async getTeams(): Promise<Team[]> {
    if (this.usingFallback) {
      return this.fallback.getTeams()
    }
    // 先确保拉过赛程和英超/西甲积分榜，这样“我的”页能展示完整 40+ 支真实球队
    if (this.teamCache.size === 0) {
      await Promise.all([
        this.getMatches(),
        this.getStandings('PL'),
        this.getStandings('PD'),
      ])
    }
    if (this.usingFallback) {
      return this.fallback.getTeams()
    }
    return Array.from(this.teamCache.values())
  }

  async getArticles(): Promise<Article[]> {
    const data = await fetchApiJson<{ articles: Article[] }>('/api/news')
    if (!data || !Array.isArray(data.articles) || data.articles.length === 0) {
      if (this.articlesCache) return [...this.articlesCache]
      return this.fallback.getArticles()
    }
    this.articlesCache = data.articles
    return [...data.articles]
  }

  async getArticleById(id: string): Promise<Article | null> {
    if (!this.articlesCache) {
      await this.getArticles()
    }
    const found = this.articlesCache?.find((a) => a.id === id)
    if (found) return found
    return this.fallback.getArticleById(id)
  }

  async getMatches(): Promise<Match[]> {
    const data = await fetchApiJson<{
      matches: Match[]
      teams: Team[]
    }>('/api/matches')

    if (!data || !Array.isArray(data.matches)) {
      if (this.matchesCache) return [...this.matchesCache]
      this.usingFallback = true
      return this.fallback.getMatches()
    }

    this.usingFallback = false
    this.matchesCache = data.matches
    if (Array.isArray(data.teams)) {
      this.mergeTeams(data.teams)
    }
    return [...data.matches]
  }

  async getMatchById(id: string): Promise<Match | null> {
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
    const targetLeague = leagueId || 'PL'
    const cached = this.standingsCache.get(targetLeague)
    if (cached) {
      return [cached]
    }

    const data = await fetchApiJson<{
      standing: LeagueStandings
      teams: Team[]
    }>(`/api/standings?league=${encodeURIComponent(targetLeague)}`)

    if (!data || !data.standing) {
      if (this.standingsCache.size === 0) {
        this.usingFallback = true
        return this.fallback.getStandings(leagueId)
      }
      return []
    }

    this.standingsCache.set(targetLeague, data.standing)
    if (Array.isArray(data.teams)) {
      this.mergeTeams(data.teams)
    }
    return [data.standing]
  }
}
