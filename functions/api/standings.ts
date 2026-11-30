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
  const teams = Array.from(teamMap.values())

  // 兜底自动翻译：如仍有未来新升级或冷门球队未命中本地词典，自动批量翻译成简体中文
  const untranslated = teams.filter((t) => !/[\u4e00-\u9fa5]/.test(t.name))
  if (untranslated.length > 0) {
    try {
      const joined = untranslated.map((t, i) => `@@${i}@@ ${t.name}`).join('\n')
      const res = await fetch(
        'https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=zh-CN&dt=t',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
          },
          body: `q=${encodeURIComponent(joined)}`,
          signal: AbortSignal.timeout(4000),
        },
      )
      if (res.ok) {
        const trData = (await res.json()) as [Array<[string, string]>]
        const full = (trData[0] ?? []).map((seg) => seg[0] ?? '').join('')
        for (const line of full.split('\n')) {
          const m = line.match(/^\s*@@\s*(\d+)\s*@@\s*(.*)$/)
          if (!m) continue
          const idx = Number(m[1])
          const zh = m[2].replace(/@@\s*\d+\s*@@/g, '').trim()
          if (idx >= 0 && idx < untranslated.length && zh) {
            untranslated[idx].name = zh
          }
        }
      }
    } catch {
      // 忽略兜底翻译超时
    }
  }

  return Response.json(
    {
      standing: {
        leagueId,
        rows: primaryRows,
        groups: groups.length > 1 ? groups : undefined,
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
