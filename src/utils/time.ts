/** 将 ISO 时间字符串格式化为中文相对时间（如“15 分钟前”“3 小时前”“2 天前”） */
export function formatRelativeTime(isoString: string): string {
  const target = new Date(isoString).getTime()
  if (Number.isNaN(target)) {
    return ''
  }
  const now = Date.now()
  const diffSeconds = Math.floor((now - target) / 1000)

  if (diffSeconds < 60) {
    return '刚刚'
  }
  const diffMinutes = Math.floor(diffSeconds / 60)
  if (diffMinutes < 60) {
    return `${diffMinutes} 分钟前`
  }
  const diffHours = Math.floor(diffMinutes / 60)
  if (diffHours < 24) {
    return `${diffHours} 小时前`
  }
  const diffDays = Math.floor(diffHours / 24)
  if (diffDays <= 7) {
    return `${diffDays} 天前`
  }

  const date = new Date(target)
  return `${date.getMonth() + 1}月${date.getDate()}日`
}

/** 将 ISO 时间格式化为完整日期时间（如“2026-11-30 01:10”） */
export function formatDateTime(isoString: string): string {
  const date = new Date(isoString)
  if (Number.isNaN(date.getTime())) {
    return isoString
  }
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** 从带 +08:00 时区的 ISO 时间中提取本地日期键（YYYY-MM-DD） */
export function getDateKey(isoString: string): string {
  return isoString.slice(0, 10)
}

/** 获取今天的日期键（YYYY-MM-DD） */
export function getTodayDateKey(): string {
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

/** 从 ISO 时间中提取开球时间（HH:mm） */
export function formatKickoffTime(isoString: string): string {
  const date = new Date(isoString)
  if (Number.isNaN(date.getTime())) {
    return ''
  }
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`
}

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

/** 将 YYYY-MM-DD 格式化为日期选择器的中文标签（含“今天/昨天/明天”提示） */
export function formatDateTabLabel(dateKey: string, todayKey: string): {
  top: string
  bottom: string
} {
  const date = new Date(`${dateKey}T12:00:00+08:00`)
  const today = new Date(`${todayKey}T12:00:00+08:00`)
  const diffDays = Math.round(
    (date.getTime() - today.getTime()) / (24 * 60 * 60 * 1000),
  )

  let top = WEEKDAYS[date.getDay()] ?? ''
  if (diffDays === 0) top = '今天'
  else if (diffDays === -1) top = '昨天'
  else if (diffDays === 1) top = '明天'

  const bottom = `${date.getMonth() + 1}/${date.getDate()}`
  return { top, bottom }
}
