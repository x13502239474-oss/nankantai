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
}

/** 单支球队的出场阵容 */
export interface TeamLineup {
  teamId: string
  formation?: string
  starters: LineupPlayer[]
  substitutes: LineupPlayer[]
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
}

/** 资讯分类标签 */
export type ArticleTag = '转会' | '赛事' | '深度' | '数据'

/** 足球资讯文章 */
export interface Article {
  id: string
  title: string
  summary: string
  /** 正文 3–6 段，使用换行符分隔 */
  body: string
  source: string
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

/** 单个联赛的完整积分榜 */
export interface LeagueStandings {
  leagueId: string
  rows: StandingRow[]
}
