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

interface EspnStatLeaderItem {
  value?: number
  displayValue?: string
  shortDisplayValue?: string
  athlete?: {
    id?: string
    displayName?: string
    shortName?: string
    team?: {
      id?: string
      displayName?: string
      shortDisplayName?: string
      name?: string
      abbreviation?: string
    }
  }
}

interface PlayerLeaderRow {
  rank: number
  playerId: string
  playerName: string
  teamId: string
  teamName: string
  matches: number
  goals: number
  assists: number
  value: number
}

function getStat(entry: EspnStandingEntry, name: string): number {
  const found = entry.stats?.find((s) => s.name === name)
  return typeof found?.value === 'number' ? found.value : 0
}

/** 批量翻译外文名称（球队兜底 + 射手/助攻榜球员名）为简体中文 */
async function translateNamesPost(names: string[]): Promise<Map<string, string>> {
  const unique = Array.from(
    new Set(names.filter((n) => n && !/[\u4e00-\u9fa5]/.test(n))),
  )
  const map = new Map<string, string>()
  if (unique.length === 0) return map

  const CHUNK_SIZE = 35
  const chunks: string[][] = []
  for (let i = 0; i < unique.length; i += CHUNK_SIZE) {
    chunks.push(unique.slice(i, i + CHUNK_SIZE))
  }

  await Promise.all(
    chunks.map(async (chunk) => {
      try {
        const joined = chunk.map((n, i) => `@@${i}@@ ${n}`).join('\n')
        const res = await fetch(
          'https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=zh-CN&dt=t',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/x-www-form-urlencoded',
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
            },
            body: `q=${encodeURIComponent(joined)}`,
            signal: AbortSignal.timeout(4500),
          },
        )
        if (!res.ok) return
        const trData = (await res.json()) as [Array<[string, string]>]
        const full = (trData[0] ?? []).map((seg) => seg[0] ?? '').join('')
        for (const line of full.split('\n')) {
          const m = line.match(/^\s*@@\s*(\d+)\s*@@\s*(.*)$/)
          if (!m) continue
          const idx = Number(m[1])
          const zh = m[2].replace(/@@\s*\d+\s*@@/g, '').trim()
          if (idx >= 0 && idx < chunk.length && zh) {
            map.set(chunk[idx], zh)
          }
        }
      } catch {
        // 忽略翻译超时
      }
    }),
  )

  return map
}

function parseLeaderMetrics(
  item: EspnStatLeaderItem,
  kind: 'goals' | 'assists',
): { matches: number; goals: number; assists: number; value: number } {
  const sdv = item.shortDisplayValue || ''
  const dv = item.displayValue || ''
  const mMatch = sdv.match(/M:\s*(\d+)/i) || dv.match(/Matches:\s*(\d+)/i)
  const gMatch = sdv.match(/G:\s*(\d+)/i) || dv.match(/Goals:\s*(\d+)/i)
  const aMatch = sdv.match(/A:\s*(\d+)/i) || dv.match(/Assists:\s*(\d+)/i)

  const value = typeof item.value === 'number' ? item.value : 0
  const matches = mMatch ? Number(mMatch[1]) : 0
  const goals = gMatch ? Number(gMatch[1]) : kind === 'goals' ? value : 0
  const assists = aMatch ? Number(aMatch[1]) : kind === 'assists' ? value : 0

  return {
    matches,
    goals,
    assists,
    value: value || (kind === 'goals' ? goals : assists),
  }
}

function parseLeaderList(
  items: EspnStatLeaderItem[] | undefined,
  kind: 'goals' | 'assists',
): PlayerLeaderRow[] {
  if (!Array.isArray(items) || items.length === 0) return []
  const rows: PlayerLeaderRow[] = []

  for (const item of items.slice(0, 25)) {
    const rawName = (
      item.athlete?.displayName ||
      item.athlete?.shortName ||
      ''
    ).trim()
    if (!rawName) continue

    const team = item.athlete?.team
    const teamId = team?.id ? `espn_${team.id}` : 'espn_unknown'
    const teamName = translateEspnTeamName(
      team?.displayName || team?.name,
      team?.shortDisplayName || team?.abbreviation,
    )
    const metrics = parseLeaderMetrics(item, kind)

    rows.push({
      rank: rows.length + 1,
      playerId: item.athlete?.id || `${kind}_${rows.length + 1}`,
      playerName: rawName,
      teamId,
      teamName: teamName || '未知球队',
      matches: metrics.matches,
      goals: metrics.goals,
      assists: metrics.assists,
      value: metrics.value,
    })
  }

  return rows
}

export async function onRequestGet(context: CfContext): Promise<Response> {
  const reqUrl = new URL(context.request.url)
  const rawLeague = reqUrl.searchParams.get('league') || 'eng.1'
  const validCodes = new Set<string>(
    ESPN_LEAGUES.filter((l) => l.hasStandings).map((l) => l.id),
  )
  const leagueId = validCodes.has(rawLeague) ? rawLeague : 'eng.1'

  const [standingsRes, statsRes] = await Promise.allSettled([
    fetch(
      `https://site.api.espn.com/apis/v2/sports/soccer/${leagueId}/standings`,
      {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Nankantai/1.0)' },
        signal: AbortSignal.timeout(6500),
      },
    ),
    fetch(
      `https://site.api.espn.com/apis/site/v2/sports/soccer/${leagueId}/statistics`,
      {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Nankantai/1.0)' },
        signal: AbortSignal.timeout(5500),
      },
    ),
  ])

  if (standingsRes.status !== 'fulfilled' || !standingsRes.value.ok) {
    const status =
      standingsRes.status === 'fulfilled' ? standingsRes.value.status : 502
    return Response.json(
      { error: `积分榜请求失败 (${status})` },
      { status },
    )
  }

  const data = (await standingsRes.value.json()) as {
    children?: Array<{
      name?: string
      standings?: {
        entries?: EspnStandingEntry[]
      }
    }>
  }

  let scorers: PlayerLeaderRow[] = []
  let assists: PlayerLeaderRow[] = []

  if (statsRes.status === 'fulfilled' && statsRes.value.ok) {
    try {
      const statsJson = (await statsRes.value.json()) as {
        stats?: Array<{
          name?: string
          leaders?: EspnStatLeaderItem[]
        }>
      }
      const statGroups = statsJson.stats ?? []
      const goalsGroup = statGroups.find((s) =>
        (s.name || '').toLowerCase().includes('goal'),
      )
      const assistsGroup = statGroups.find((s) =>
        (s.name || '').toLowerCase().includes('assist'),
      )
      scorers = parseLeaderList(goalsGroup?.leaders, 'goals')
      assists = parseLeaderList(assistsGroup?.leaders, 'assists')
    } catch {
      // 忽略部分杯赛暂无统计数据的解析异常
    }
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
  const teams = Array.from(teamMap.values())

  // 一次批量翻译：未命中的冷门队名 + 射手榜/助攻榜球员名
  const namesToTranslate: string[] = [
    ...teams.map((t) => t.name),
    ...scorers.map((r) => r.playerName),
    ...scorers.map((r) => r.teamName),
    ...assists.map((r) => r.playerName),
    ...assists.map((r) => r.teamName),
  ]
  const trMap = await translateNamesPost(namesToTranslate)

  for (const t of teams) {
    const zh = trMap.get(t.name)
    if (zh) t.name = zh
  }
  for (const r of scorers) {
    const zhPlayer = trMap.get(r.playerName)
    if (zhPlayer) r.playerName = zhPlayer
    const zhTeam = trMap.get(r.teamName)
    if (zhTeam) r.teamName = zhTeam
  }
  for (const r of assists) {
    const zhPlayer = trMap.get(r.playerName)
    if (zhPlayer) r.playerName = zhPlayer
    const zhTeam = trMap.get(r.teamName)
    if (zhTeam) r.teamName = zhTeam
  }

  return Response.json(
    {
      standing: {
        leagueId,
        rows: primaryRows,
        groups: groups.length > 1 ? groups : undefined,
        scorers,
        assists,
      },
      teams,
    },
    {
      headers: {
        'Cache-Control': 'public, max-age=300, s-maxage=300',
      },
    },
  )
}
