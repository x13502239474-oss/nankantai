import { translateEspnTeamName } from './_espnNames'

interface CfContext {
  request: Request
}

interface EspnScheduleEvent {
  id: string
  date: string
  league?: { slug?: string; name?: string }
  season?: { slug?: string }
  competitions?: Array<{
    status?: {
      type?: {
        state?: 'pre' | 'in' | 'post'
        shortDetail?: string
        completed?: boolean
      }
    }
    competitors?: Array<{
      id: string
      homeAway: 'home' | 'away'
      score?: { value?: number; displayValue?: string } | string
      team: {
        id: string
        displayName?: string
        shortDisplayName?: string
        abbreviation?: string
      }
    }>
  }>
}

function toBeijingIso(utcIso: string): string {
  const ms = new Date(utcIso).getTime()
  if (Number.isNaN(ms)) return utcIso
  const bj = new Date(ms + 8 * 60 * 60 * 1000)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${bj.getUTCFullYear()}-${pad(bj.getUTCMonth() + 1)}-${pad(bj.getUTCDate())}T${pad(bj.getUTCHours())}:${pad(bj.getUTCMinutes())}:${pad(bj.getUTCSeconds())}+08:00`
}

function parseScore(raw?: { value?: number; displayValue?: string } | string): number {
  if (typeof raw === 'string') return Number(raw) || 0
  if (raw && typeof raw === 'object') {
    if (typeof raw.value === 'number') return raw.value
    if (typeof raw.displayValue === 'string') return Number(raw.displayValue) || 0
  }
  return 0
}

function mapStatus(
  state?: string,
  completed?: boolean,
): 'scheduled' | 'live' | 'finished' {
  if (state === 'in') return 'live'
  if (state === 'post' || completed) return 'finished'
  return 'scheduled'
}

async function fetchSingleTeamSchedule(rawEspnId: string) {
  const baseUrl = `https://site.api.espn.com/apis/site/v2/sports/soccer/all/teams/${encodeURIComponent(rawEspnId)}/schedule`
  const [pastRes, futureRes] = await Promise.allSettled([
    fetch(baseUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Nankantai/1.0)' },
      signal: AbortSignal.timeout(8000),
    }),
    fetch(`${baseUrl}?fixture=true`, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Nankantai/1.0)' },
      signal: AbortSignal.timeout(8000),
    }),
  ])

  const events: EspnScheduleEvent[] = []
  for (const r of [pastRes, futureRes]) {
    if (r.status !== 'fulfilled' || !r.value.ok) continue
    const data = (await r.value.json()) as { events?: EspnScheduleEvent[] }
    if (Array.isArray(data.events)) {
      events.push(...data.events)
    }
  }
  return events
}

export async function onRequestGet(context: CfContext): Promise<Response> {
  const reqUrl = new URL(context.request.url)
  const rawIds = (reqUrl.searchParams.get('ids') || '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^espn_\d+$/.test(s))
    .slice(0, 8)

  if (rawIds.length === 0) {
    return Response.json({ matches: [], teams: [] })
  }

  const nowMs = Date.now()
  // 覆盖过去 62 天 ~ 未来 62 天（前后各两个月）
  const rangeMs = 62 * 24 * 60 * 60 * 1000
  const minMs = nowMs - rangeMs
  const maxMs = nowMs + rangeMs

  const results = await Promise.allSettled(
    rawIds.map((id) => fetchSingleTeamSchedule(id.replace(/^espn_/, ''))),
  )

  const matchMap = new Map<
    string,
    {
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
    }
  >()
  const teamMap = new Map<
    string,
    { id: string; name: string; shortName: string; leagueId: string }
  >()

  for (const res of results) {
    if (res.status !== 'fulfilled') continue
    for (const ev of res.value) {
      const evMs = new Date(ev.date).getTime()
      if (Number.isNaN(evMs) || evMs < minMs || evMs > maxMs) continue

      const comp = ev.competitions?.[0]
      const home = comp?.competitors?.find((c) => c.homeAway === 'home')
      const away = comp?.competitors?.find((c) => c.homeAway === 'away')
      if (!home || !away) continue

      const leagueCode = ev.league?.slug || ev.season?.slug || 'eng.1'
      const matchId = `${leagueCode}__${ev.id}`
      const homeTeamId = `espn_${home.team.id}`
      const awayTeamId = `espn_${away.team.id}`

      if (!teamMap.has(homeTeamId)) {
        teamMap.set(homeTeamId, {
          id: homeTeamId,
          name: translateEspnTeamName(
            home.team.displayName,
            home.team.shortDisplayName,
          ),
          shortName:
            home.team.abbreviation || home.team.shortDisplayName || 'HOME',
          leagueId: leagueCode,
        })
      }
      if (!teamMap.has(awayTeamId)) {
        teamMap.set(awayTeamId, {
          id: awayTeamId,
          name: translateEspnTeamName(
            away.team.displayName,
            away.team.shortDisplayName,
          ),
          shortName:
            away.team.abbreviation || away.team.shortDisplayName || 'AWAY',
          leagueId: leagueCode,
        })
      }

      if (!matchMap.has(matchId)) {
        const status = mapStatus(
          comp?.status?.type?.state,
          comp?.status?.type?.completed,
        )
        matchMap.set(matchId, {
          id: matchId,
          leagueId: leagueCode,
          homeTeamId,
          awayTeamId,
          kickoff: toBeijingIso(ev.date),
          status,
          statusDetail:
            status === 'live' ? comp?.status?.type?.shortDetail : undefined,
          homeScore: status === 'scheduled' ? null : parseScore(home.score),
          awayScore: status === 'scheduled' ? null : parseScore(away.score),
          events: [],
        })
      }
    }
  }

  const teams = Array.from(teamMap.values())
  const untranslated = teams.filter((t) => !/[\u4e00-\u9fa5]/.test(t.name))
  if (untranslated.length > 0) {
    try {
      const joined = untranslated.map((t, i) => `@@${i}@@ ${t.name}`).join('\n')
      const trRes = await fetch(
        'https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=zh-CN&dt=t',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
          },
          body: `q=${encodeURIComponent(joined)}`,
          signal: AbortSignal.timeout(3500),
        },
      )
      if (trRes.ok) {
        const trData = (await trRes.json()) as [Array<[string, string]>]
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

  const matches = Array.from(matchMap.values()).sort(
    (a, b) => new Date(a.kickoff).getTime() - new Date(b.kickoff).getTime(),
  )

  return Response.json(
    { matches, teams },
    {
      headers: {
        // 空结果不缓存，避免偶发上游抖动被边缘缓存锁住
        'Cache-Control':
          matches.length > 0 ? 'public, max-age=180, s-maxage=180' : 'no-store',
      },
    },
  )
}
