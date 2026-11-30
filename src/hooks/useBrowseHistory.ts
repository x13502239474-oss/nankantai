import { useCallback, useEffect, useState } from 'react'

export interface BrowseHistoryItem {
  type: 'news' | 'match'
  id: string
  title: string
  subtitle: string
  visitedAt: string
}

const STORAGE_KEY = 'nankantai:browse_history_v1'
const EVENT_NAME = 'nankantai:browse-history-changed'
const MAX_HISTORY_ITEMS = 50

function readHistory(): BrowseHistoryItem[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (item): item is BrowseHistoryItem =>
        Boolean(item) &&
        (item.type === 'news' || item.type === 'match') &&
        typeof item.id === 'string' &&
        typeof item.title === 'string',
    )
  } catch {
    return []
  }
}

function writeHistory(items: BrowseHistoryItem[]) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items))
    window.dispatchEvent(new CustomEvent(EVENT_NAME))
  } catch {
    // 忽略隐私模式或存储受限错误
  }
}

/** 记录一条浏览历史（资讯或比赛），自动去重并置顶 */
export function recordBrowseHistory(
  item: Omit<BrowseHistoryItem, 'visitedAt'>,
) {
  const current = readHistory()
  const filtered = current.filter(
    (entry) => !(entry.type === item.type && entry.id === item.id),
  )
  const next: BrowseHistoryItem[] = [
    { ...item, visitedAt: new Date().toISOString() },
    ...filtered,
  ].slice(0, MAX_HISTORY_ITEMS)
  writeHistory(next)
}

/** 浏览历史 Hook：监听跨页面变化并支持单条删除/清空 */
export function useBrowseHistory() {
  const [history, setHistory] = useState<BrowseHistoryItem[]>(() =>
    readHistory(),
  )

  useEffect(() => {
    const sync = () => setHistory(readHistory())
    window.addEventListener(EVENT_NAME, sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener(EVENT_NAME, sync)
      window.removeEventListener('storage', sync)
    }
  }, [])

  const removeHistoryItem = useCallback(
    (type: 'news' | 'match', id: string) => {
      const next = readHistory().filter(
        (entry) => !(entry.type === type && entry.id === id),
      )
      writeHistory(next)
      setHistory(next)
    },
    [],
  )

  const clearHistory = useCallback(() => {
    writeHistory([])
    setHistory([])
  }, [])

  return { history, removeHistoryItem, clearHistory }
}
