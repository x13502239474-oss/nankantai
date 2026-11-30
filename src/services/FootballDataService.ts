import type {
  Article,
  League,
  LeagueStandings,
  Match,
  Team,
} from '../types/football'

/**
 * 足球数据服务统一接口
 * 阶段一由 MockDataService 读取本地 JSON，后续接入真实 API 时只需新增实现类，界面代码无需改动
 */
export interface FootballDataService {
  /** 获取全部联赛列表 */
  getLeagues(): Promise<League[]>
  /** 获取全部球队列表 */
  getTeams(): Promise<Team[]>
  /** 获取全部资讯列表（forceRefresh 为 true 时跳过 30 分钟缓存强制拉取最新） */
  getArticles(forceRefresh?: boolean): Promise<Article[]>
  /** 根据 ID 获取单篇资讯详情 */
  getArticleById(id: string): Promise<Article | null>
  /** 获取赛程与比分列表（可选传入北京时间日期 YYYY-MM-DD） */
  getMatches(dateKey?: string): Promise<Match[]>
  /** 获取主队上下一个月的完整赛程（支持多支已关注球队 ID） */
  getTeamSchedule(teamIds: string[]): Promise<Match[]>
  /** 根据 ID 获取单场比赛详情 */
  getMatchById(id: string): Promise<Match | null>
  /** 获取积分榜（不传 leagueId 则返回全部联赛积分榜） */
  getStandings(leagueId?: string): Promise<LeagueStandings[]>
}
