import { ApiDataService } from './ApiDataService'
import type { FootballDataService } from './FootballDataService'

/** 当前应用使用的数据服务实例（线上自动读取实时 API，本地无 Functions 时自动回退本地示例数据） */
export const footballDataService: FootballDataService = new ApiDataService()

export { ApiDataService } from './ApiDataService'
export type { FootballDataService } from './FootballDataService'
export { MockDataService } from './MockDataService'
