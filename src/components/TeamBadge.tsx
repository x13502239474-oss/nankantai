import './TeamBadge.css'

/** 12 种高对比度深色球衣色板，供所有真实球队稳定分配占位圆徽颜色 */
const BADGE_PALETTE = [
  '#c8102e',
  '#1557b0',
  '#12492b',
  '#b45309',
  '#6f1d46',
  '#1f2d4a',
  '#0369a1',
  '#991b1b',
  '#15803d',
  '#4b5563',
  '#7c2d12',
  '#3730a3',
]

function pickColor(key: string): string {
  let hash = 0
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) | 0
  }
  return BADGE_PALETTE[Math.abs(hash) % BADGE_PALETTE.length]
}

interface TeamBadgeProps {
  teamId: string
  teamName: string
  size?: 'sm' | 'md' | 'lg'
}

/** 球队占位圆徽：使用队名首字 + 颜色圆形（不使用真实队徽图片） */
export function TeamBadge({ teamId, teamName, size = 'md' }: TeamBadgeProps) {
  const initial = teamName.trim().charAt(0) || '?'
  const backgroundColor = pickColor(teamId)

  return (
    <span
      className={`team-badge team-badge--${size}`}
      style={{ backgroundColor }}
      aria-hidden="true"
    >
      {initial}
    </span>
  )
}
