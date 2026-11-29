import { SUPPORTED_LEAGUES, translateTeamName } from './_teamNames'

interface Env {
  FOOTBALL_DATA_API_KEY?: string
}

interface CfContext {
  request: Request
  env: Env
}

/** 将 UTC ISO 时间转换为 +08:00 北京时间 ISO 字符串（方便前端按国内日期分组） */
function toBeijingIso(utcIso: string): string {
  const ms = new Date(utcIso).getTime()
  if (Number.isNaN(ms)) return utcIso
  const bj = new Date(ms + 8 * 60 * 60 * 1000)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${bj.getUTCFullYear()}-${pad(bj.getUTCMonth() + 1)}-${pad(bj.getUTCDate())}T${pad(bj.getUTCHours())}:${pad(bj.getUTCMinutes())}:${pad(bj.getUTCSeconds())}+08:00`
}

/** 获取相对于今天（北京时间）偏移 offsetDays 天的 YYYY-MM-DD */
function getBeijingDateOffset(offsetDays: number): string {
  const nowBj = new Date(Date.now() + 8 * 60 * 60 * 1000 + offsetDays * 86400000)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${nowBj.getUTCFullYear()}-${pad(nowBj.getUTCMonth() + 1)}-${pad(nowBj.getUTCDate())}`
}

function mapStatus(raw: string): 'scheduled' | 'live' | 'finished' {
  if (raw === 'IN_PLAY' || raw === 'PAUSED' || raw === 'LIVE') return 'live'
  if (raw === 'FINISHED') return 'finished'
  return 'scheduled'
}

export async function onRequestGet(context: CfContext): Promise<Response> {
  const apiKey = context.env.FOOTBALL_DATA_API_KEY
  if (!apiKey) {
    return Response.json(
      { error: '未配置 FOOTBALL_DATA_API_KEY 环境变量' },
      { status: 500 },
    )
  }

  const dateFrom = getBeijingDateOffset(-3)
  const dateTo = getBeijingDateOffset(3)
  const codes = SUPPORTED_LEAGUES.map((l) => l.id).join(',')
  const url = `https://api.football-data.org/v4/matches?competitions=${codes}&dateFrom=${dateFrom}&dateTo=${dateTo}`

  const upstream = await fetch(url, {
    headers: { 'X-Auth-Token': apiKey },
  })

  if (!upstream.ok) {
    return Response.json(
      { error: `赛程接口请求失败 (${upstream.status})` },
      { status: upstream.status },
    )
  }

  const data = (await upstream.json()) as {
    matches?: Array<{
      id: number
      utcDate: string
      status: string
      competition: { code: string }
      homeTeam: { id: number; name: string; shortName?: string; tla?: string }
      awayTeam: { id: number; name: string; shortName?: string; tla?: string }
      score?: {
        fullTime?: { home: number | null; away: number | null }
      }
    }>
  }

  const teamMap = new Map<
    string,
    { id: string; name: string; shortName: string; leagueId: string }
  >()

  const matches = (data.matches ?? []).map((m) => {
    const leagueId = m.competition.code
    const homeId = `team_${m.homeTeam.id}`
    const awayId = `team_${m.awayTeam.id}`

    if (!teamMap.has(homeId)) {
      teamMap.set(homeId, {
        id: homeId,
        name: translateTeamName(
          m.homeTeam.id,
          m.homeTeam.shortName,
          m.homeTeam.name,
        ),
        shortName: m.homeTeam.tla || m.homeTeam.shortName || 'HOME',
        leagueId,
      })
    }
    if (!teamMap.has(awayId)) {
      teamMap.set(awayId, {
        id: awayId,
        name: translateTeamName(
          m.awayTeam.id,
          m.awayTeam.shortName,
          m.awayTeam.name,
        ),
        shortName: m.awayTeam.tla || m.awayTeam.shortName || 'AWAY',
        leagueId,
      })
    }

    const status = mapStatus(m.status)
    const homeScore =
      status === 'scheduled' ? null : (m.score?.fullTime?.home ?? 0)
    const awayScore =
      status === 'scheduled' ? null : (m.score?.fullTime?.away ?? 0)

    return {
      id: `fd_${m.id}`,
      leagueId,
      homeTeamId: homeId,
      awayTeamId: awayId,
      kickoff: toBeijingIso(m.utcDate),
      status,
      homeScore,
      awayScore,
      events: [],
    }
  })

  return Response.json(
    {
      leagues: SUPPORTED_LEAGUES,
      matches,
      teams: Array.from(teamMap.values()),
    },
    {
      headers: {
        'Cache-Control': 'public, max-age=60, s-maxage=60',
      },
    },
  )
}
