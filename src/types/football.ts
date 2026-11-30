/** 联赛信息 */
export interface League {
  id: string
  name: string
}

/** 球队信息 */
export interface Team {
  id: string
  name: string
  shortName: string
  leagueId: string
}

/** 比赛状态：未开始 / 进行中 / 已结束 */
export type MatchStatus = 'scheduled' | 'live' | 'finished'

/** 比赛事件类型：进球 / 黄牌 / 红牌 / 换人 */
export type MatchEventType = 'goal' | 'yellow' | 'red' | 'sub'

/** 比赛关键事件 */
export interface MatchEvent {
  minute: number
  type: MatchEventType
  teamId: string
  playerName: string
}

/** 阵容单名球员 */
export interface LineupPlayer {
  id: string
  name: string
  jersey: string
  position: string
  starter: boolean
  /** 阵型站位编号（1-11） */
  formationPlace?: number
}

/** 单支球队的出场阵容 */
export interface TeamLineup {
  teamId: string
  formation?: string
  starters: LineupPlayer[]
  substitutes: LineupPlayer[]
}

/** 文字直播单条解说 */
export interface MatchCommentaryItem {
  minute: string
  text: string
  isKey?: boolean
}

/** 单项技术统计对比 */
export interface MatchStatItem {
  label: string
  homeValue: string
  awayValue: string
  homePct: number
  awayPct: number
}

/** 近期战绩单场摘要 */
export interface TeamRecentMatch {
  opponent: string
  score: string
  result: 'W' | 'D' | 'L'
  date: string
}

/** 比赛分析数据 */
export interface MatchAnalysis {
  venue?: string
  homeStanding?: { rank: number; points: number; record: string }
  awayStanding?: { rank: number; points: number; record: string }
  homeRecent: TeamRecentMatch[]
  awayRecent: TeamRecentMatch[]
  oddsSummary?: string
}

/** 比赛战报 */
export interface MatchReport {
  headline: string
  summary: string
  paragraphs: string[]
  source: string
  sourceUrl?: string
}

/** 外部球迷讨论帖与战报（虎扑/直播吧/微博） */
export interface FanDiscussionThread {
  id: string
  platform: '虎扑' | '直播吧' | '微博'
  title: string
  url: string
}

/** 单场比赛信息 */
export interface Match {
  id: string
  leagueId: string
  homeTeamId: string
  awayTeamId: string
  /** 带 +08:00 时区的 ISO 时间字符串 */
  kickoff: string
  status: MatchStatus
  /** 进行中时间提示（如 68' / 半场） */
  statusDetail?: string
  homeScore: number | null
  awayScore: number | null
  events: MatchEvent[]
  /** 比赛双方阵容（比赛详情接口返回） */
  lineups?: {
    home: TeamLineup
    away: TeamLineup
  }
  /** 实时文字直播 */
  commentary?: MatchCommentaryItem[]
  /** 双方技术统计 */
  stats?: MatchStatItem[]
  /** 赛前/赛中比赛分析 */
  analysis?: MatchAnalysis
  /** 比赛战报 */
  report?: MatchReport
  /** 虎扑/直播吧相关球迷讨论帖 */
  discussions?: FanDiscussionThread[]
}

/** 资讯分类标签 */
export type ArticleTag = '转会' | '赛事' | '深度' | '数据'

/** 资讯板块：国内 / 国际 */
export type ArticleRegion = 'domestic' | 'international'

/** 足球资讯文章 */
export interface Article {
  id: string
  title: string
  summary: string
  /** 正文 3–6 段，使用换行符分隔 */
  body: string
  source: string
  /** 资讯板块：国内源（虎扑/直播吧）或国际源（BBC/Sky/ESPN等） */
  region?: ArticleRegion
  /** 原文链接（真实新闻提供跳转） */
  sourceUrl?: string
  /** 内容类型：图文或视频 */
  mediaType?: 'article' | 'video'
  /** 可嵌入播放的视频地址（如 YouTube embed 链接） */
  videoUrl?: string
  publishedAt: string
  tag: ArticleTag
  relatedTeamIds: string[]
}

/** 积分榜单行数据 */
export interface StandingRow {
  rank: number
  teamId: string
  played: number
  won: number
  drawn: number
  lost: number
  goalsFor: number
  goalsAgainst: number
  points: number
}

/** 单个联赛的分组积分榜（如欧国联 A1 组、亚冠东亚区、U17 世界杯 A 组） */
export interface StandingGroup {
  name: string
  rows: StandingRow[]
}

/** 射手榜 / 助攻榜单行球员数据 */
export interface PlayerLeaderRow {
  rank: number
  playerId: string
  playerName: string
  teamId: string
  teamName: string
  matches: number
  goals: number
  assists: number
  value: number
}

/** 单个联赛的完整积分榜（附带射手榜与助攻榜） */
export interface LeagueStandings {
  leagueId: string
  rows: StandingRow[]
  /** 多分组赛事（欧国联/亚冠/U17世界杯/美职联等）按组展示 */
  groups?: StandingGroup[]
  /** 联赛射手榜 */
  scorers?: PlayerLeaderRow[]
  /** 联赛助攻榜 */
  assists?: PlayerLeaderRow[]
}
