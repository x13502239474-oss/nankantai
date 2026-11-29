import { INTL_ESPN_CODES, translateEspnTeamName } from './_espnNames'

interface CfContext {
  request: Request
}

function toBeijingIso(utcIso: string): string {
  const ms = new Date(utcIso).getTime()
  if (Number.isNaN(ms)) return utcIso
  const bj = new Date(ms + 8 * 60 * 60 * 1000)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${bj.getUTCFullYear()}-${pad(bj.getUTCMonth() + 1)}-${pad(bj.getUTCDate())}T${pad(bj.getUTCHours())}:${pad(bj.getUTCMinutes())}:${pad(bj.getUTCSeconds())}+08:00`
}

function parseMinute(clockDisplay?: string, clockValue?: number): number {
  if (clockDisplay) {
    const m = clockDisplay.match(/(\d+)/)
    if (m) return Number(m[1])
  }
  if (typeof clockValue === 'number' && clockValue > 0) {
    return Math.max(1, Math.round(clockValue / 60))
  }
  return 0
}

function mapEventType(
  rawType?: string,
  scoringPlay?: boolean,
): 'goal' | 'yellow' | 'red' | 'sub' | null {
  const t = (rawType || '').toLowerCase()
  if (scoringPlay || t.includes('goal') || t.includes('penalty - scored')) {
    return 'goal'
  }
  if (t.includes('red card') || t.includes('second yellow')) return 'red'
  if (t.includes('yellow card')) return 'yellow'
  if (t.includes('substitution')) return 'sub'
  return null
}

function mapPositionZh(abbr?: string): string {
  const map: Record<string, string> = {
    G: '门将',
    GK: '门将',
    D: '后卫',
    CD: '中卫',
    CB: '中卫',
    LB: '左后卫',
    RB: '右后卫',
    LWB: '左翼卫',
    RWB: '右翼卫',
    M: '中场',
    CM: '中前卫',
    CDM: '后腰',
    DM: '后腰',
    CAM: '前腰',
    AM: '前腰',
    LM: '左中场',
    RM: '右中场',
    F: '前锋',
    FW: '前锋',
    CF: '中锋',
    ST: '中锋',
    LW: '左边锋',
    RW: '右边锋',
    SUB: '替补',
  }
  if (!abbr) return ''
  return map[abbr.toUpperCase()] ?? abbr
}

export async function onRequestGet(context: CfContext): Promise<Response> {
  const reqUrl = new URL(context.request.url)
  const rawId = reqUrl.searchParams.get('id') || ''
  const sepIdx = rawId.indexOf('__')
  if (sepIdx <= 0) {
    return Response.json({ error: '无效的比赛 ID' }, { status: 400 })
  }

  const espnCode = rawId.slice(0, sepIdx)
  const eventId = rawId.slice(sepIdx + 2)
  const displayLeagueId = (INTL_ESPN_CODES as readonly string[]).includes(
    espnCode,
  )
    ? 'intl'
    : espnCode

  const upstream = await fetch(
    `https://site.api.espn.com/apis/site/v2/sports/soccer/${encodeURIComponent(espnCode)}/summary?event=${encodeURIComponent(eventId)}`,
    {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Nankantai/1.0)' },
      signal: AbortSignal.timeout(6500),
    },
  )

  if (!upstream.ok) {
    return Response.json(
      { error: `比赛详情请求失败 (${upstream.status})` },
      { status: upstream.status },
    )
  }

  const data = (await upstream.json()) as {
    header?: {
      competitions?: Array<{
        date?: string
        status?: {
          type?: {
            state?: 'pre' | 'in' | 'post'
            shortDetail?: string
            completed?: boolean
          }
        }
        competitors?: Array<{
          homeAway: 'home' | 'away'
          score?: string
          team: {
            id: string
            displayName?: string
            shortDisplayName?: string
            abbreviation?: string
          }
        }>
      }>
    }
    rosters?: Array<{
      homeAway: 'home' | 'away'
      formation?: string
      team?: { id: string }
      roster?: Array<{
        starter?: boolean
        jersey?: string
        position?: { abbreviation?: string }
        athlete?: {
          id?: string
          displayName?: string
          shortName?: string
        }
      }>
    }>
    keyEvents?: Array<{
      scoringPlay?: boolean
      clock?: { value?: number; displayValue?: string }
      type?: { text?: string; type?: string }
      team?: { id?: string }
      text?: string
      participants?: Array<{
        athlete?: { displayName?: string; shortName?: string }
      }>
    }>
  }

  const comp = data.header?.competitions?.[0]
  const home = comp?.competitors?.find((c) => c.homeAway === 'home')
  const away = comp?.competitors?.find((c) => c.homeAway === 'away')
  if (!home || !away) {
    return Response.json({ error: '未找到比赛详情数据' }, { status: 404 })
  }

  const homeTeamId = `espn_${home.team.id}`
  const awayTeamId = `espn_${away.team.id}`
  const state = comp?.status?.type?.state
  const completed = comp?.status?.type?.completed
  const status =
    state === 'in'
      ? 'live'
      : state === 'post' || completed
        ? 'finished'
        : 'scheduled'

  const events = (data.keyEvents ?? [])
    .map((ev) => {
      const mappedType = mapEventType(
        ev.type?.text || ev.type?.type,
        ev.scoringPlay,
      )
      if (!mappedType) return null
      const teamId = ev.team?.id ? `espn_${ev.team.id}` : homeTeamId
      const pNames = (ev.participants ?? [])
        .map((p) => p.athlete?.displayName || p.athlete?.shortName)
        .filter((n): n is string => Boolean(n))

      let playerName = pNames[0] || ''
      if (mappedType === 'sub' && pNames.length >= 2) {
        playerName = `${pNames[0]} 换下 ${pNames[1]}`
      } else if (!playerName && ev.text) {
        playerName = ev.text.slice(0, 48)
      }

      return {
        minute: parseMinute(ev.clock?.displayValue, ev.clock?.value),
        type: mappedType,
        teamId,
        playerName: playerName || '比赛事件',
      }
    })
    .filter((e): e is NonNullable<typeof e> => e !== null)

  const buildLineup = (side: 'home' | 'away', fallbackTeamId: string) => {
    const r = data.rosters?.find((item) => item.homeAway === side)
    const players = (r?.roster ?? []).map((p, idx) => ({
      id: p.athlete?.id || `${side}_${idx}`,
      name: p.athlete?.displayName || p.athlete?.shortName || '球员',
      jersey: p.jersey || '-',
      position: mapPositionZh(p.position?.abbreviation),
      starter: Boolean(p.starter),
    }))
    return {
      teamId: r?.team?.id ? `espn_${r.team.id}` : fallbackTeamId,
      formation: r?.formation || undefined,
      starters: players.filter((p) => p.starter),
      substitutes: players.filter((p) => !p.starter),
    }
  }

  const homeLineup = buildLineup('home', homeTeamId)
  const awayLineup = buildLineup('away', awayTeamId)
  const hasLineups =
    homeLineup.starters.length > 0 || awayLineup.starters.length > 0

  const teams = [
    {
      id: homeTeamId,
      name: translateEspnTeamName(
        home.team.displayName,
        home.team.shortDisplayName,
      ),
      shortName: home.team.abbreviation || home.team.shortDisplayName || 'HOME',
      leagueId: displayLeagueId,
    },
    {
      id: awayTeamId,
      name: translateEspnTeamName(
        away.team.displayName,
        away.team.shortDisplayName,
      ),
      shortName: away.team.abbreviation || away.team.shortDisplayName || 'AWAY',
      leagueId: displayLeagueId,
    },
  ]

  return Response.json(
    {
      match: {
        id: rawId,
        leagueId: displayLeagueId,
        homeTeamId,
        awayTeamId,
        kickoff: toBeijingIso(comp?.date || new Date().toISOString()),
        status,
        statusDetail:
          status === 'live' ? comp?.status?.type?.shortDetail : undefined,
        homeScore: status === 'scheduled' ? null : Number(home.score ?? 0),
        awayScore: status === 'scheduled' ? null : Number(away.score ?? 0),
        events,
        lineups: hasLineups
          ? { home: homeLineup, away: awayLineup }
          : undefined,
      },
      teams,
    },
    {
      headers: {
        'Cache-Control': 'public, max-age=30, s-maxage=30',
      },
    },
  )
}
