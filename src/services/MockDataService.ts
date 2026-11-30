import articlesData from '../mock/articles.json'
import leaguesData from '../mock/leagues.json'
import matchesData from '../mock/matches.json'
import standingsData from '../mock/standings.json'
import teamsData from '../mock/teams.json'
import type {
  Article,
  League,
  LeagueStandings,
  Match,
  Team,
} from '../types/football'
import type { FootballDataService } from './FootballDataService'

/** 本地假数据服务实现：直接读取 src/mock/ 下的 JSON 文件 */
export class MockDataService implements FootballDataService {
  private readonly leagues: League[] = leaguesData as League[]
  private readonly teams: Team[] = teamsData as Team[]
  private readonly articles: Article[] = articlesData as Article[]
  private readonly matches: Match[] = matchesData as Match[]
  private readonly standings: LeagueStandings[] =
    standingsData as LeagueStandings[]

  async getLeagues(): Promise<League[]> {
    return [...this.leagues]
  }

  async getTeams(): Promise<Team[]> {
    return [...this.teams]
  }

  async getArticles(_forceRefresh?: boolean): Promise<Article[]> {
    return [...this.articles]
  }

  async getTeamNews(
    teams: Array<{ id: string; name: string }>,
    _forceRefresh?: boolean,
  ): Promise<Article[]> {
    const idSet = new Set(teams.map((t) => t.id))
    return this.articles.filter((a) =>
      a.relatedTeamIds.some((tid) => idSet.has(tid)),
    )
  }

  async getArticleById(id: string): Promise<Article | null> {
    return this.articles.find((item) => item.id === id) ?? null
  }

  async getMatches(_dateKey?: string): Promise<Match[]> {
    return [...this.matches]
  }

  async getTeamSchedule(teamIds: string[]): Promise<Match[]> {
    const set = new Set(teamIds)
    return this.matches.filter(
      (m) => set.has(m.homeTeamId) || set.has(m.awayTeamId),
    )
  }

  async getMatchById(id: string): Promise<Match | null> {
    return this.matches.find((item) => item.id === id) ?? null
  }

  async getStandings(leagueId?: string): Promise<LeagueStandings[]> {
    if (!leagueId) {
      return [...this.standings]
    }
    return this.standings.filter((item) => item.leagueId === leagueId)
  }
}
