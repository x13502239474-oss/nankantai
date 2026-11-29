import { SUPPORTED_LEAGUES, translateTeamName } from './_teamNames'

interface Env {
  FOOTBALL_DATA_API_KEY?: string
}

interface CfContext {
  request: Request
  env: Env
}

export async function onRequestGet(context: CfContext): Promise<Response> {
  const apiKey = context.env.FOOTBALL_DATA_API_KEY
  if (!apiKey) {
    return Response.json(
      { error: '未配置 FOOTBALL_DATA_API_KEY 环境变量' },
      { status: 500 },
    )
  }

  const reqUrl = new URL(context.request.url)
  const rawLeague = (reqUrl.searchParams.get('league') || 'PL').toUpperCase()
  const validCodes = new Set<string>(SUPPORTED_LEAGUES.map((l) => l.id))
  const leagueId = validCodes.has(rawLeague) ? rawLeague : 'PL'

  const upstream = await fetch(
    `https://api.football-data.org/v4/competitions/${leagueId}/standings`,
    {
      headers: { 'X-Auth-Token': apiKey },
    },
  )

  if (!upstream.ok) {
    return Response.json(
      { error: `积分榜请求失败 (${upstream.status})` },
      { status: upstream.status },
    )
  }

  const data = (await upstream.json()) as {
    standings?: Array<{
      type: string
      table: Array<{
        position: number
        team: { id: number; name: string; shortName?: string; tla?: string }
        playedGames: number
        won: number
        draw: number
        lost: number
        goalsFor: number
        goalsAgainst: number
        points: number
      }>
    }>
  }

  const totalTable =
    data.standings?.find((s) => s.type === 'TOTAL')?.table ??
    data.standings?.[0]?.table ??
    []

  const teams: Array<{
    id: string
    name: string
    shortName: string
    leagueId: string
  }> = []

  const rows = totalTable.map((row) => {
    const teamId = `team_${row.team.id}`
    teams.push({
      id: teamId,
      name: translateTeamName(row.team.id, row.team.shortName, row.team.name),
      shortName: row.team.tla || row.team.shortName || 'CLUB',
      leagueId,
    })

    return {
      rank: row.position,
      teamId,
      played: row.playedGames,
      won: row.won,
      drawn: row.draw,
      lost: row.lost,
      goalsFor: row.goalsFor,
      goalsAgainst: row.goalsAgainst,
      points: row.points,
    }
  })

  return Response.json(
    {
      standing: { leagueId, rows },
      teams,
    },
    {
      headers: {
        'Cache-Control': 'public, max-age=300, s-maxage=300',
      },
    },
  )
}
