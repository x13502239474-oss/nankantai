import './TeamBadge.css'

/** 根据球队 ID 生成稳定的深色背景，确保白色首字高对比度 */
const TEAM_COLORS: Record<string, string> = {
  arsenal: '#c8102e',
  mancity: '#3b82c4',
  liverpool: '#b71c1c',
  chelsea: '#1557b0',
  manutd: '#a61c1c',
  tottenham: '#1f2d4a',
  newcastle: '#2c3034',
  astonvilla: '#6f1d46',
  realmadrid: '#4b5563',
  barcelona: '#1e3a8a',
  atletico: '#b91c1c',
  sevilla: '#c2410c',
  realsociedad: '#0369a1',
  villarreal: '#b45309',
  athletic: '#991b1b',
  betis: '#15803d',
}

interface TeamBadgeProps {
  teamId: string
  teamName: string
  size?: 'sm' | 'md' | 'lg'
}

/** 球队占位圆徽：使用队名首字 + 颜色圆形（不使用真实队徽图片） */
export function TeamBadge({ teamId, teamName, size = 'md' }: TeamBadgeProps) {
  const initial = teamName.trim().charAt(0) || '?'
  const backgroundColor = TEAM_COLORS[teamId] ?? '#12492b'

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
