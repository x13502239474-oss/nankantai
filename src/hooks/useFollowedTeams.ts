import { useCallback, useEffect, useState } from 'react'

const STORAGE_KEY = 'nankantai_followed_teams'
const CHANGE_EVENT = 'nankantai:followed-teams-changed'

/**
 * 历史遗留球队 ID（football-data.org 的 team_* 与阶段一 mock ID）-> 当前 ESPN ID 自动迁移表
 * 避免用户早期关注的旧 ID（如 team_64 利物浦）在主队页显示为乱码 ID 或拉不到赛程
 */
const LEGACY_TEAM_ID_MAP: Record<string, string> = {
  // 英超
  team_57: 'espn_359',
  arsenal: 'espn_359',
  team_58: 'espn_362',
  team_61: 'espn_363',
  chelsea: 'espn_363',
  team_62: 'espn_368',
  team_63: 'espn_370',
  team_64: 'espn_364',
  liverpool: 'espn_364',
  team_65: 'espn_382',
  man_city: 'espn_382',
  team_66: 'espn_360',
  man_utd: 'espn_360',
  team_67: 'espn_361',
  team_73: 'espn_367',
  tottenham: 'espn_367',
  team_76: 'espn_380',
  team_351: 'espn_393',
  team_354: 'espn_384',
  team_397: 'espn_331',
  team_402: 'espn_337',
  team_563: 'espn_371',
  team_1044: 'espn_349',
  // 西甲
  team_86: 'espn_86',
  real_madrid: 'espn_86',
  team_81: 'espn_83',
  barcelona: 'espn_83',
  team_78: 'espn_1068',
  atletico: 'espn_1068',
  team_77: 'espn_93',
  team_90: 'espn_244',
  team_92: 'espn_89',
  team_94: 'espn_102',
  team_559: 'espn_243',
  // 意甲
  team_98: 'espn_103',
  team_108: 'espn_110',
  team_109: 'espn_111',
  team_113: 'espn_114',
  team_100: 'espn_104',
  // 德甲
  team_5: 'espn_132',
  team_4: 'espn_124',
  team_3: 'espn_131',
  // 法甲
  team_524: 'espn_160',
}

/** 从 localStorage 安全读取已关注球队 ID 列表，并自动将旧版 team_* ID 迁移为 espn_* */
function readFollowedTeams(): string[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []

    let changed = false
    const result: string[] = []
    const seen = new Set<string>()

    for (const item of parsed) {
      if (typeof item !== 'string') {
        changed = true
        continue
      }
      let nextId = item
      if (LEGACY_TEAM_ID_MAP[item]) {
        nextId = LEGACY_TEAM_ID_MAP[item]
        changed = true
      } else if (item.startsWith('team_')) {
        // 清理无法映射的废弃 football-data ID，避免界面出现 team_xx 乱码
        changed = true
        continue
      }
      if (!seen.has(nextId)) {
        seen.add(nextId)
        result.push(nextId)
      } else {
        changed = true
      }
    }

    if (changed) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(result))
    }
    return result
  } catch {
    return []
  }
}

/** 写入已关注球队列表到 localStorage 并通知同页其他组件更新 */
function writeFollowedTeams(ids: string[]) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(ids))
    window.dispatchEvent(new Event(CHANGE_EVENT))
  } catch {
    // 忽略无痕模式等存储受限情况
  }
}

/** 关注球队状态管理 Hook（本地 localStorage 持久化） */
export function useFollowedTeams() {
  const [followedTeamIds, setFollowedTeamIds] = useState<string[]>(() =>
    readFollowedTeams(),
  )

  useEffect(() => {
    const sync = () => setFollowedTeamIds(readFollowedTeams())
    window.addEventListener(CHANGE_EVENT, sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener(CHANGE_EVENT, sync)
      window.removeEventListener('storage', sync)
    }
  }, [])

  const toggleFollow = useCallback((teamId: string) => {
    const current = readFollowedTeams()
    const exists = current.includes(teamId)
    const next = exists
      ? current.filter((id) => id !== teamId)
      : [...current, teamId]
    writeFollowedTeams(next)
    setFollowedTeamIds(next)
  }, [])

  const isFollowed = useCallback(
    (teamId: string) => followedTeamIds.includes(teamId),
    [followedTeamIds],
  )

  return {
    followedTeamIds,
    isFollowed,
    toggleFollow,
  }
}
