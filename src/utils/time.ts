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
