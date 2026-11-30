import {
  ESPN_LEAGUES,
  INTL_ESPN_CODES,
  translateEspnTeamName,
} from './_espnNames'

interface EspnCompetitor {
  id: string
  homeAway: 'home' | 'away'
  score?: string
  team: {
    id: string
    displayName?: string
    shortDisplayName?: string
    abbreviation?: string
  }
}

interface EspnEvent {
  id: string
  date: string
  status?: {
    displayClock?: string
    type?: {
      state?: 'pre' | 'in' | 'post'
      shortDetail?: string
      completed?: boolean
    }
  }
  competitions?: Array<{
    competitors?: EspnCompetitor[]
  }>
}

/** 将 UTC ISO 时间转换为 +08:00 北京时间 ISO 字符串 */
function toBeijingIso(utcIso: string): string {
  const ms = new Date(utcIso).getTime()
  if (Number.isNaN(ms)) return utcIso
  const bj = new Date(ms + 8 * 60 * 60 * 1000)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${bj.getUTCFullYear()}-${pad(bj.getUTCMonth() + 1)}-${pad(bj.getUTCDate())}T${pad(bj.getUTCHours())}:${pad(bj.getUTCMinutes())}:${pad(bj.getUTCSeconds())}+08:00`
}

function mapStatus(state?: string, completed?: boolean): 'scheduled' | 'live' | 'finished' {
  if (state === 'in') return 'live'
  if (state === 'post' || completed) return 'finished'
  return 'scheduled'
}

function mapStatusDetail(shortDetail?: string): string | undefined {
  if (!shortDetail) return undefined
  if (/^HT$/i.test(shortDetail)) return '半场'
  if (/^FT$/i.test(shortDetail)) return '完场'
  return shortDetail
}

async function fetchLeagueScoreboard(espnCode: string, displayLeagueId: string) {
  const res = await fetch(
    `https://site.api.espn.com/apis/site/v2/sports/soccer/${espnCode}/scoreboard`,
    {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Nankantai/1.0)' },
      signal: AbortSignal.timeout(5500),
    },
  )
  if (!res.ok) return { matches: [], teams: [] }

  const data = (await res.json()) as { events?: EspnEvent[] }
  const matches: Array<{
    id: string
    leagueId: string
    homeTeamId: string
    awayTeamId: string
    kickoff: string
    status: 'scheduled' | 'live' | 'finished'
    statusDetail?: string
    homeScore: number | null
    awayScore: number | null
    events: []
  }> = []
  const teams: Array<{
    id: string
    name: string
    shortName: string
    leagueId: string
  }> = []

  for (const ev of data.events ?? []) {
    const comp = ev.competitions?.[0]
    const home = comp?.competitors?.find((c) => c.homeAway === 'home')
    const away = comp?.competitors?.find((c) => c.homeAway === 'away')
    if (!home || !away) continue

    const homeTeamId = `espn_${home.team.id}`
    const awayTeamId = `espn_${away.team.id}`

    teams.push({
      id: homeTeamId,
      name: translateEspnTeamName(
        home.team.displayName,
        home.team.shortDisplayName,
      ),
      shortName: home.team.abbreviation || home.team.shortDisplayName || 'HOME',
      leagueId: displayLeagueId,
    })
    teams.push({
      id: awayTeamId,
      name: translateEspnTeamName(
        away.team.displayName,
        away.team.shortDisplayName,
      ),
      shortName: away.team.abbreviation || away.team.shortDisplayName || 'AWAY',
      leagueId: displayLeagueId,
    })

    const status = mapStatus(ev.status?.type?.state, ev.status?.type?.completed)
    const homeScore =
      status === 'scheduled' ? null : Number(home.score ?? 0)
    const awayScore =
      status === 'scheduled' ? null : Number(away.score ?? 0)

    matches.push({
      id: `${espnCode}__${ev.id}`,
      leagueId: displayLeagueId,
      homeTeamId,
      awayTeamId,
      kickoff: toBeijingIso(ev.date),
      status,
      statusDetail:
        status === 'live'
          ? mapStatusDetail(ev.status?.type?.shortDetail || ev.status?.displayClock)
          : undefined,
      homeScore: Number.isNaN(homeScore) ? 0 : homeScore,
      awayScore: Number.isNaN(awayScore) ? 0 : awayScore,
      events: [],
    })
  }

  return { matches, teams }
}

export async function onRequestGet(): Promise<Response> {
  const fetchList: Array<{ espnCode: string; displayLeagueId: string }> = [
    ...ESPN_LEAGUES.filter((l) => l.id !== 'intl').map((l) => ({
      espnCode: l.id,
      displayLeagueId: l.id,
    })),
    ...INTL_ESPN_CODES.map((code) => ({
      espnCode: code,
      displayLeagueId: 'intl',
    })),
  ]

  const results = await Promise.allSettled(
    fetchList.map((item) =>
      fetchLeagueScoreboard(item.espnCode, item.displayLeagueId),
    ),
  )

  const teamMap = new Map<
    string,
    { id: string; name: string; shortName: string; leagueId: string }
  >()
  const matches = []

  const domesticSet = new Set([
    'eng.1',
    'esp.1',
    'ita.1',
    'ger.1',
    'fra.1',
    'chn.1',
  ])

  for (const r of results) {
    if (r.status !== 'fulfilled') continue
    for (const m of r.value.matches) {
      matches.push(m)
    }
    for (const t of r.value.teams) {
      const existing = teamMap.get(t.id)
      if (!existing) {
        teamMap.set(t.id, t)
      } else if (
        !domesticSet.has(existing.leagueId) &&
        domesticSet.has(t.leagueId)
      ) {
        teamMap.set(t.id, t)
      }
    }
  }

  return Response.json(
    {
      leagues: ESPN_LEAGUES.map(({ id, name }) => ({ id, name })),
      matches,
      teams: Array.from(teamMap.values()),
    },
    {
      headers: {
        'Cache-Control': 'public, max-age=45, s-maxage=45',
      },
    },
  )
}
