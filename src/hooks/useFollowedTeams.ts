import { useCallback, useEffect, useState } from 'react'

const STORAGE_KEY = 'nankantai_followed_teams'
const CHANGE_EVENT = 'nankantai:followed-teams-changed'

/** 从 localStorage 安全读取已关注球队 ID 列表 */
function readFollowedTeams(): string[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((item): item is string => typeof item === 'string')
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
