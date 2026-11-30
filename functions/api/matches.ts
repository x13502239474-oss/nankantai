import {
  ESPN_LEAGUES,
  INTL_ESPN_CODES,
  translateEspnTeamName,
} from './_espnNames'

interface CfContext {
  request: Request
}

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

/** 获取当前北京时间的 YYYY-MM-DD */
function getTodayBeijingDateKey(): string {
  const bj = new Date(Date.now() + 8 * 60 * 60 * 1000)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${bj.getUTCFullYear()}-${pad(bj.getUTCMonth() + 1)}-${pad(bj.getUTCDate())}`
}

/** 根据北京时间 YYYY-MM-DD 计算需要查询的两个 UTC 单日（前一天 + 当天），确保覆盖 00:00–23:59 北京时间 */
function getUtcDateParamsForBeijingDay(dateKey: string): [string, string] {
  const [y, m, d] = dateKey.split('-').map(Number)
  const curUtc = new Date(Date.UTC(y, m - 1, d))
  const prevUtc = new Date(curUtc.getTime() - 24 * 60 * 60 * 1000)
  const fmt = (dt: Date) => {
    const pad = (n: number) => String(n).padStart(2, '0')
    return `${dt.getUTCFullYear()}${pad(dt.getUTCMonth() + 1)}${pad(dt.getUTCDate())}`
  }
  return [fmt(prevUtc), fmt(curUtc)]
}

/** 将 UTC ISO 时间转换为 +08:00 北京时间 ISO 字符串 */
function toBeijingIso(utcIso: string): string {
  const ms = new Date(utcIso).getTime()
  if (Number.isNaN(ms)) return utcIso
  const bj = new Date(ms + 8 * 60 * 60 * 1000)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${bj.getUTCFullYear()}-${pad(bj.getUTCMonth() + 1)}-${pad(bj.getUTCDate())}T${pad(bj.getUTCHours())}:${pad(bj.getUTCMinutes())}:${pad(bj.getUTCSeconds())}+08:00`
}

function mapStatus(
  state?: string,
  completed?: boolean,
): 'scheduled' | 'live' | 'finished' {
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

/** 每日赛程查询的 20 项核心赛事（20 × 2 UTC日 = 40 次子请求，严格控制在 Cloudflare 50 次限额内） */
const DAILY_SCOREBOARD_LEAGUES: Array<{
  espnCode: string
  displayLeagueId: string
}> = [
  { espnCode: 'eng.1', displayLeagueId: 'eng.1' },
  { espnCode: 'esp.1', displayLeagueId: 'esp.1' },
  { espnCode: 'ita.1', displayLeagueId: 'ita.1' },
  { espnCode: 'ger.1', displayLeagueId: 'ger.1' },
  { espnCode: 'fra.1', displayLeagueId: 'fra.1' },
  { espnCode: 'uefa.champions', displayLeagueId: 'uefa.champions' },
  { espnCode: 'uefa.europa', displayLeagueId: 'uefa.europa' },
  { espnCode: 'uefa.europa.conf', displayLeagueId: 'uefa.europa.conf' },
  { espnCode: 'chn.1', displayLeagueId: 'chn.1' },
  { espnCode: 'afc.champions', displayLeagueId: 'afc.champions' },
  { espnCode: 'fifa.world.u17', displayLeagueId: 'fifa.world.u17' },
  { espnCode: 'uefa.nations', displayLeagueId: 'uefa.nations' },
  ...INTL_ESPN_CODES.map((code) => ({
    espnCode: code,
    displayLeagueId: 'intl',
  })),
  { espnCode: 'jpn.1', displayLeagueId: 'jpn.1' },
  { espnCode: 'ksa.1', displayLeagueId: 'ksa.1' },
  { espnCode: 'ned.1', displayLeagueId: 'ned.1' },
  { espnCode: 'por.1', displayLeagueId: 'por.1' },
  { espnCode: 'tur.1', displayLeagueId: 'tur.1' },
  { espnCode: 'eng.2', displayLeagueId: 'eng.2' },
  { espnCode: 'fifa.worldq.afc', displayLeagueId: 'fifa.worldq.afc' },
]

async function fetchLeagueScoreboardByUtcDate(
  espnCode: string,
  displayLeagueId: string,
  utcDateParam: string,
  targetBeijingDate: string,
) {
  const res = await fetch(
    `https://site.api.espn.com/apis/site/v2/sports/soccer/${espnCode}/scoreboard?dates=${utcDateParam}`,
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
    const kickoff = toBeijingIso(ev.date)
    // 严格按北京时间日期归类，避免凌晨场次（如 00:30）漏掉或串日
    if (kickoff.slice(0, 10) !== targetBeijingDate) continue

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
      kickoff,
      status,
      statusDetail:
        status === 'live'
          ? mapStatusDetail(
              ev.status?.type?.shortDetail || ev.status?.displayClock,
            )
          : undefined,
      homeScore: Number.isNaN(homeScore) ? 0 : homeScore,
      awayScore: Number.isNaN(awayScore) ? 0 : awayScore,
      events: [],
    })
  }

  return { matches, teams }
}

export async function onRequestGet(context: CfContext): Promise<Response> {
  const reqUrl = new URL(context.request.url)
  const rawDate = reqUrl.searchParams.get('date') || ''
  const targetBeijingDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
    ? rawDate
    : getTodayBeijingDateKey()

  const [utcPrev, utcCur] = getUtcDateParamsForBeijingDay(targetBeijingDate)

  const tasks = DAILY_SCOREBOARD_LEAGUES.flatMap((item) => [
    fetchLeagueScoreboardByUtcDate(
      item.espnCode,
      item.displayLeagueId,
      utcPrev,
      targetBeijingDate,
    ),
    fetchLeagueScoreboardByUtcDate(
      item.espnCode,
      item.displayLeagueId,
      utcCur,
      targetBeijingDate,
    ),
  ])

  const results = await Promise.allSettled(tasks)

  const domesticSet = new Set([
    'eng.1',
    'esp.1',
    'ita.1',
    'ger.1',
    'fra.1',
    'chn.1',
    'jpn.1',
    'ksa.1',
    'ned.1',
    'por.1',
    'tur.1',
    'eng.2',
  ])

  const teamMap = new Map<
    string,
    { id: string; name: string; shortName: string; leagueId: string }
  >()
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

  for (const r of results) {
    if (r.status !== 'fulfilled') continue
    for (const m of r.value.matches) {
      if (!matchMap.has(m.id)) {
        matchMap.set(m.id, m)
      }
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

  const matches = Array.from(matchMap.values()).sort(
    (a, b) => new Date(a.kickoff).getTime() - new Date(b.kickoff).getTime(),
  )
  const teams = Array.from(teamMap.values())

  // 兜底自动翻译：防止任何冷门/U系列球队显示英文原名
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
          signal: AbortSignal.timeout(3500),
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
      date: targetBeijingDate,
      leagues: ESPN_LEAGUES.map(({ id, name }) => ({ id, name })),
      matches,
      teams,
    },
    {
      headers: {
        'Cache-Control': 'public, max-age=45, s-maxage=45',
      },
    },
  )
}
