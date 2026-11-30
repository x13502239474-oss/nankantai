import {
  ESPN_LEAGUES,
  translateEspnTeamName,
  translateStandingGroupName,
} from './_espnNames'

interface CfContext {
  request: Request
}

interface EspnStandingEntry {
  team: {
    id: string
    displayName?: string
    shortDisplayName?: string
    abbreviation?: string
  }
  stats?: Array<{
    name?: string
    value?: number
  }>
}

function getStat(entry: EspnStandingEntry, name: string): number {
  const found = entry.stats?.find((s) => s.name === name)
  return typeof found?.value === 'number' ? found.value : 0
}

export async function onRequestGet(context: CfContext): Promise<Response> {
  const reqUrl = new URL(context.request.url)
  const rawLeague = reqUrl.searchParams.get('league') || 'eng.1'
  const validCodes = new Set<string>(
    ESPN_LEAGUES.filter((l) => l.hasStandings).map((l) => l.id),
  )
  const leagueId = validCodes.has(rawLeague) ? rawLeague : 'eng.1'

  const upstream = await fetch(
    `https://site.api.espn.com/apis/v2/sports/soccer/${leagueId}/standings`,
    {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Nankantai/1.0)' },
      signal: AbortSignal.timeout(6500),
    },
  )

  if (!upstream.ok) {
    return Response.json(
      { error: `积分榜请求失败 (${upstream.status})` },
      { status: upstream.status },
    )
  }

  const data = (await upstream.json()) as {
    children?: Array<{
      name?: string
      standings?: {
        entries?: EspnStandingEntry[]
      }
    }>
  }

  const children = data.children ?? []
  const teamMap = new Map<
    string,
    { id: string; name: string; shortName: string; leagueId: string }
  >()

  const parseEntries = (entries: EspnStandingEntry[]) => {
    const rows = entries.map((entry, idx) => {
      const teamId = `espn_${entry.team.id}`
      if (!teamMap.has(teamId)) {
        teamMap.set(teamId, {
          id: teamId,
          name: translateEspnTeamName(
            entry.team.displayName,
            entry.team.shortDisplayName,
          ),
          shortName:
            entry.team.abbreviation || entry.team.shortDisplayName || 'CLUB',
          leagueId,
        })
      }

      const rank = getStat(entry, 'rank') || idx + 1
      return {
        rank,
        teamId,
        played: getStat(entry, 'gamesPlayed'),
        won: getStat(entry, 'wins'),
        drawn: getStat(entry, 'ties'),
        lost: getStat(entry, 'losses'),
        goalsFor: getStat(entry, 'pointsFor'),
        goalsAgainst: getStat(entry, 'pointsAgainst'),
        points: getStat(entry, 'points'),
      }
    })
    rows.sort((a, b) => a.rank - b.rank || b.points - a.points)
    return rows
  }

  const groups = children
    .map((child) => ({
      name: translateStandingGroupName(child.name),
      rows: parseEntries(child.standings?.entries ?? []),
    }))
    .filter((g) => g.rows.length > 0)

  const primaryRows = groups[0]?.rows ?? []

  return Response.json(
    {
      standing: {
        leagueId,
        rows: primaryRows,
        groups: groups.length > 1 ? groups : undefined,
      },
      teams: Array.from(teamMap.values()),
    },
    {
      headers: {
        'Cache-Control': 'public, max-age=300, s-maxage=300',
      },
    },
  )
}
