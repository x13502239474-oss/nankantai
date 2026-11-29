import type { FootballDataService } from './FootballDataService'
import { MockDataService } from './MockDataService'

/** 当前应用使用的数据服务实例（阶段一使用本地假数据） */
export const footballDataService: FootballDataService = new MockDataService()

export type { FootballDataService } from './FootballDataService'
export { MockDataService } from './MockDataService'
