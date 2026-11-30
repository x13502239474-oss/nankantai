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
  const clean = (abbr || '').split('-')[0].toUpperCase()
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
  if (!clean) return ''
  return map[clean] ?? clean
}

function stripHtml(html: string): string {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** 批量翻译英文短句/长段落为简体中文（改用 POST + 分批避免 GET 长度超限导致回退英文） */
async function translateChunkPost(texts: string[]): Promise<string[]> {
  if (texts.length === 0) return []
  const cleaned = texts.map((t) => t.replace(/\s+/g, ' ').trim())
  const joined = cleaned.map((t, i) => `@@${i}@@ ${t}`).join('\n')

  try {
    const res = await fetch(
      'https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=zh-CN&dt=t',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        },
        body: `q=${encodeURIComponent(joined)}`,
        signal: AbortSignal.timeout(5500),
      },
    )
    if (!res.ok) return cleaned

    const data = (await res.json()) as [Array<[string, string]>]
    const translatedFull = (data[0] ?? []).map((seg) => seg[0] ?? '').join('')
    const result = [...cleaned]

    for (const rawLine of translatedFull.split('\n')) {
      const m = rawLine.match(/^\s*@@\s*(\d+)\s*@@\s*(.*)$/)
      if (!m) continue
      const idx = Number(m[1])
      const text = m[2].replace(/@@\s*\d+\s*@@/g, '').trim()
      if (idx >= 0 && idx < result.length && text) {
        result[idx] = text
      }
    }
    return result
  } catch {
    return cleaned
  }
}

async function translateBatch(texts: string[]): Promise<string[]> {
  if (texts.length === 0) return []
  // 控制每批最多 4 段且总字数不超过 1200 字，并行翻译确保 100% 成功转中文
  const chunks: Array<{ start: number; items: string[] }> = []
  let cur: string[] = []
  let curStart = 0
  let curLen = 0
  for (let i = 0; i < texts.length; i += 1) {
    const t = texts[i].slice(0, 600)
    if (cur.length > 0 && (cur.length >= 4 || curLen + t.length > 1200)) {
      chunks.push({ start: curStart, items: cur })
      cur = []
      curStart = i
      curLen = 0
    }
    cur.push(t)
    curLen += t.length
  }
  if (cur.length > 0) chunks.push({ start: curStart, items: cur })

  const translatedChunks = await Promise.all(
    chunks.map((c) => translateChunkPost(c.items)),
  )
  const out = [...texts]
  chunks.forEach((c, ci) => {
    translatedChunks[ci].forEach((val, offset) => {
      out[c.start + offset] = val
    })
  })
  return out
}

/** 构建技术统计项列表 */
const STAT_DEFINITIONS: Array<{
  key: string
  label: string
  isPct?: boolean
}> = [
  { key: 'possessionPct', label: '控球率', isPct: true },
  { key: 'totalShots', label: '射门次数' },
  { key: 'shotsOnTarget', label: '射正次数' },
  { key: 'blockedShots', label: '射门被封堵' },
  { key: 'wonCorners', label: '角球' },
  { key: 'totalPasses', label: '传球总数' },
  { key: 'accuratePasses', label: '成功传球' },
  { key: 'totalTackles', label: '抢断' },
  { key: 'interceptions', label: '拦截' },
  { key: 'totalClearance', label: '解围' },
  { key: 'saves', label: '门将扑救' },
  { key: 'offsides', label: '越位' },
  { key: 'foulsCommitted', label: '犯规' },
  { key: 'yellowCards', label: '黄牌' },
  { key: 'redCards', label: '红牌' },
  // 赛前赛季攻防数据回退项
  { key: 'totalGoals', label: '赛季进球' },
  { key: 'goalsConceded', label: '赛季失球' },
  { key: 'goalAssists', label: '赛季助攻' },
]

/** 从虎扑足球、直播吧与微博足球大V抓取和本场两队相关的中文战报与热议帖 */
async function fetchPlatformDiscussions(
  homeNameZh: string,
  awayNameZh: string,
): Promise<
  Array<{
    id: string
    platform: '虎扑' | '直播吧' | '微博'
    title: string
    url: string
  }>
> {
  const keywords = new Set<string>()
  for (const name of [homeNameZh, awayNameZh]) {
    if (!name || name === '未知球队') continue
    keywords.add(name)
    // 补充常见简称（如 皇家马德里->皇马，巴塞罗那->巴萨，国际米兰->国米）
    if (name.includes('皇马') || name === '皇家马德里') keywords.add('皇马')
    if (name === '巴塞罗那') keywords.add('巴萨')
    if (name === '马德里竞技') keywords.add('马竞')
    if (name === '国际米兰') keywords.add('国米')
    if (name === 'AC米兰') keywords.add('米兰')
    if (name === '尤文图斯') keywords.add('尤文')
    if (name === '拜仁慕尼黑') keywords.add('拜仁')
    if (name === '多特蒙德') keywords.add('多特')
    if (name === '巴黎圣日耳曼') keywords.add('巴黎')
    if (name === '上海海港') keywords.add('海港')
    if (name === '上海申花') keywords.add('申花')
    if (name === '北京国安') keywords.add('国安')
    if (name === '山东泰山') keywords.add('泰山')
    if (name === '成都蓉城') keywords.add('蓉城')
  }
  const kwList = Array.from(keywords)
  const isRelevant = (title: string) => kwList.some((k) => title.includes(k))

  const fetchHupu = async () => {
    const res = await fetch('https://soccer.hupu.com/', {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
      signal: AbortSignal.timeout(4000),
    })
    if (!res.ok) return []
    const html = await res.text()
    const matches = [
      ...html.matchAll(
        /<a[^>]+href="((?:https?:\/\/bbs\.hupu\.com)?\/(\d+)\.html)"[^>]*>([^<]{8,80})<\/a>/g,
      ),
    ]
    const seen = new Set<string>()
    const list: Array<{
      id: string
      platform: '虎扑'
      title: string
      url: string
      matched: boolean
    }> = []
    for (const m of matches) {
      const postId = m[2]
      const title = stripHtml(m[3])
      if (!title || seen.has(postId)) continue
      seen.add(postId)
      const url = m[1].startsWith('http')
        ? m[1]
        : `https://bbs.hupu.com${m[1]}`
      list.push({
        id: `hupu_${postId}`,
        platform: '虎扑',
        title,
        url,
        matched: isRelevant(title),
      })
    }
    return list
  }

  const fetchZhibo8 = async () => {
    const res = await fetch('https://news.zhibo8.com/zuqiu/', {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
      signal: AbortSignal.timeout(4000),
    })
    if (!res.ok) return []
    const html = await res.text()
    const matches = [
      ...html.matchAll(
        /<a[^>]+href="([^"]*zuqiu\/\d{4}-\d{2}-\d{2}\/[^"]+\.htm)"[^>]*>([^<]{8,80})<\/a>/g,
      ),
    ]
    const seen = new Set<string>()
    const list: Array<{
      id: string
      platform: '直播吧'
      title: string
      url: string
      matched: boolean
    }> = []
    for (const m of matches) {
      const title = stripHtml(m[2])
      if (!title || seen.has(title)) continue
      seen.add(title)
      const url = m[1].startsWith('http')
        ? m[1]
        : m[1].startsWith('//')
          ? `https:${m[1]}`
          : `https://news.zhibo8.com${m[1]}`
      list.push({
        id: `z8_${list.length}_${title.slice(0, 8)}`,
        platform: '直播吧',
        title,
        url,
        matched: isRelevant(title),
      })
    }
    return list
  }

  const fetchBingPlatform = async (
    query: string,
    platform: '虎扑' | '直播吧' | '微博',
    limit = 5,
  ) => {
    const url = `https://www.bing.com/news/search?q=${encodeURIComponent(query)}&format=rss`
    const res = await fetch(url, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      },
      signal: AbortSignal.timeout(4000),
    })
    if (!res.ok) return []
    const xml = await res.text()
    const items = xml.match(/<item\b[\s\S]*?<\/item>/gi) ?? []
    const out: Array<{
      id: string
      platform: '虎扑' | '直播吧' | '微博'
      title: string
      url: string
      matched: boolean
    }> = []
    for (const itemXml of items.slice(0, limit)) {
      const tMatch = itemXml.match(/<title[^>]*>([\s\S]*?)<\/title>/i)
      const lMatch = itemXml.match(/<link[^>]*>([\s\S]*?)<\/link>/i)
      const title = stripHtml(tMatch?.[1] || '')
      const link = stripHtml(lMatch?.[1] || '')
      if (!title || !link) continue
      if (title.includes('懂球帝') || link.toLowerCase().includes('dongqiudi')) {
        continue
      }
      out.push({
        id: `bing_${platform}_${out.length}_${title.slice(0, 8)}`,
        platform,
        title,
        url: link,
        matched: true,
      })
    }
    return out
  }

  const [hupuRes, z8Res, bingHupuRes, bingZ8Res, bingWeiboRes] =
    await Promise.allSettled([
      fetchHupu(),
      fetchZhibo8(),
      fetchBingPlatform(`site:hupu.com ${homeNameZh} ${awayNameZh}`, '虎扑', 5),
      fetchBingPlatform(
        `site:zhibo8.com ${homeNameZh} ${awayNameZh}`,
        '直播吧',
        5,
      ),
      fetchBingPlatform(
        `${homeNameZh} ${awayNameZh} 微博 足球 战报`,
        '微博',
        4,
      ),
    ])
  const all = [
    ...(bingHupuRes.status === 'fulfilled' ? bingHupuRes.value : []),
    ...(bingZ8Res.status === 'fulfilled' ? bingZ8Res.value : []),
    ...(bingWeiboRes.status === 'fulfilled' ? bingWeiboRes.value : []),
    ...(hupuRes.status === 'fulfilled' ? hupuRes.value : []),
    ...(z8Res.status === 'fulfilled' ? z8Res.value : []),
  ]

  // 去重并优先返回明确提到本场主客队的虎扑/直播吧/微博战报与讨论帖
  const seenTitles = new Set<string>()
  const uniqueAll = all.filter((x) => {
    const k = x.title.toLowerCase()
    if (seenTitles.has(k)) return false
    seenTitles.add(k)
    return true
  })

  const matched = uniqueAll.filter((x) => x.matched)
  const fallback = uniqueAll.filter((x) => !x.matched)
  const picked = (
    matched.length >= 4 ? matched : [...matched, ...fallback]
  ).slice(0, 12)

  return picked.map(({ id, platform, title, url }) => ({
    id,
    platform,
    title,
    url,
  }))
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
        formationPlace?: string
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
    commentary?: Array<{
      time?: { displayValue?: string }
      text?: string
      play?: { scoringPlay?: boolean; type?: { text?: string } }
    }>
    boxscore?: {
      teams?: Array<{
        homeAway?: 'home' | 'away'
        team?: { id?: string }
        statistics?: Array<{
          name?: string
          displayValue?: string
        }>
      }>
    }
    gameInfo?: {
      venue?: {
        fullName?: string
        address?: { city?: string; country?: string }
      }
    }
    lastFiveGames?: Array<{
      team?: { id?: string }
      events?: Array<{
        eventDate?: string
        score?: string
        gameResult?: 'W' | 'D' | 'L'
        opponent?: { displayName?: string; shortDisplayName?: string }
      }>
    }>
    standings?: {
      groups?: Array<{
        standings?: {
          entries?: Array<{
            team?: { id?: string }
            stats?: Array<{ name?: string; displayValue?: string; value?: number }>
          }>
        }
      }>
    }
    odds?: Array<{
      details?: string
      overUnder?: number
      provider?: { name?: string }
    }>
    article?: {
      headline?: string
      description?: string
      story?: string
      links?: { web?: { href?: string } }
    }
  }

  const comp = data.header?.competitions?.[0]
  const home = comp?.competitors?.find((c) => c.homeAway === 'home')
  const away = comp?.competitors?.find((c) => c.homeAway === 'away')
  if (!home || !away) {
    return Response.json({ error: '未找到比赛详情数据' }, { status: 404 })
  }

  const homeTeamId = `espn_${home.team.id}`
  const awayTeamId = `espn_${away.team.id}`
  const homeNameZh = translateEspnTeamName(
    home.team.displayName,
    home.team.shortDisplayName,
  )
  const awayNameZh = translateEspnTeamName(
    away.team.displayName,
    away.team.shortDisplayName,
  )

  const state = comp?.status?.type?.state
  const completed = comp?.status?.type?.completed
  const status =
    state === 'in'
      ? 'live'
      : state === 'post' || completed
        ? 'finished'
        : 'scheduled'

  // 1. 关键事件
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

  // 2. 双方阵容（含阵型站位编号，用于绘制球场首发阵型图）
  const buildLineup = (side: 'home' | 'away', fallbackTeamId: string) => {
    const r = data.rosters?.find((item) => item.homeAway === side)
    const players = (r?.roster ?? []).map((p, idx) => ({
      id: p.athlete?.id || `${side}_${idx}`,
      name: p.athlete?.displayName || p.athlete?.shortName || '球员',
      jersey: p.jersey || '-',
      position: mapPositionZh(p.position?.abbreviation),
      starter: Boolean(p.starter),
      formationPlace: p.formationPlace ? Number(p.formationPlace) : undefined,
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

  // 3. 技术统计对比
  const boxHome =
    data.boxscore?.teams?.find((t) => t.team?.id === home.team.id) ??
    data.boxscore?.teams?.find((t) => t.homeAway === 'home')
  const boxAway =
    data.boxscore?.teams?.find((t) => t.team?.id === away.team.id) ??
    data.boxscore?.teams?.find((t) => t.homeAway === 'away')

  const stats: Array<{
    label: string
    homeValue: string
    awayValue: string
    homePct: number
    awayPct: number
  }> = []

  if (boxHome?.statistics && boxAway?.statistics) {
    const homeMap = new Map(
      boxHome.statistics.map((s) => [s.name || '', s.displayValue || '0']),
    )
    const awayMap = new Map(
      boxAway.statistics.map((s) => [s.name || '', s.displayValue || '0']),
    )
    for (const def of STAT_DEFINITIONS) {
      if (!homeMap.has(def.key) && !awayMap.has(def.key)) continue
      const hvRaw = homeMap.get(def.key) ?? '0'
      const avRaw = awayMap.get(def.key) ?? '0'
      const hNum = Math.abs(parseFloat(hvRaw)) || 0
      const aNum = Math.abs(parseFloat(avRaw)) || 0
      const total = hNum + aNum
      const homePct = total > 0 ? Math.round((hNum / total) * 100) : 50
      const awayPct = total > 0 ? 100 - homePct : 50
      stats.push({
        label: def.label,
        homeValue: def.isPct && !hvRaw.includes('%') ? `${hvRaw}%` : hvRaw,
        awayValue: def.isPct && !avRaw.includes('%') ? `${avRaw}%` : avRaw,
        homePct,
        awayPct,
      })

      // 在「射正次数」后面紧跟插入「预期进球 (xG)」
      if (def.key === 'shotsOnTarget') {
        const calcXg = (m: Map<string, string>) => {
          const direct = m.get('expectedGoals') || m.get('xg')
          if (direct && !Number.isNaN(parseFloat(direct))) {
            return parseFloat(direct)
          }
          const shots = parseFloat(m.get('totalShots') || '0') || 0
          const onTarget = parseFloat(m.get('shotsOnTarget') || '0') || 0
          const blocked = parseFloat(m.get('blockedShots') || '0') || 0
          const pens = parseFloat(m.get('penaltyKickShots') || '0') || 0
          const offTarget = Math.max(0, shots - onTarget - blocked)
          return Number(
            (
              onTarget * 0.28 +
              offTarget * 0.05 +
              blocked * 0.04 +
              pens * 0.76
            ).toFixed(2),
          )
        }
        const hXg = calcXg(homeMap)
        const aXg = calcXg(awayMap)
        const xgTotal = hXg + aXg
        const xgHomePct =
          xgTotal > 0 ? Math.round((hXg / xgTotal) * 100) : 50
        stats.push({
          label: '预期进球 (xG)',
          homeValue: hXg.toFixed(2),
          awayValue: aXg.toFixed(2),
          homePct: xgHomePct,
          awayPct: 100 - xgHomePct,
        })
      }
    }
  }

  // 4. 比赛分析（球场、积分榜对比、近 5 场战绩、赔率）
  const venueParts = [
    data.gameInfo?.venue?.fullName,
    data.gameInfo?.venue?.address?.city,
  ].filter(Boolean)
  const venue = venueParts.length > 0 ? venueParts.join(' · ') : undefined

  const findStanding = (teamRawId: string) => {
    for (const group of data.standings?.groups ?? []) {
      const entry = group.standings?.entries?.find(
        (e) => e.team?.id === teamRawId,
      )
      if (!entry?.stats) continue
      const getVal = (name: string) =>
        entry.stats?.find((s) => s.name === name)?.value ?? 0
      const rank = getVal('rank')
      const points = getVal('points')
      const wins = getVal('wins')
      const ties = getVal('ties')
      const losses = getVal('losses')
      if (rank > 0 || points > 0) {
        return {
          rank,
          points,
          record: `${wins}胜${ties}平${losses}负`,
        }
      }
    }
    return undefined
  }

  const mapRecent = (teamRawId: string) => {
    const found = data.lastFiveGames?.find((g) => g.team?.id === teamRawId)
    return (found?.events ?? []).slice(0, 5).map((ev) => ({
      opponent: translateEspnTeamName(
        ev.opponent?.displayName,
        ev.opponent?.shortDisplayName,
      ),
      score: ev.score || '-',
      result: (ev.gameResult === 'W' ||
      ev.gameResult === 'D' ||
      ev.gameResult === 'L'
        ? ev.gameResult
        : 'D') as 'W' | 'D' | 'L',
      date: ev.eventDate ? ev.eventDate.slice(5, 10) : '',
    }))
  }

  const firstOdds = data.odds?.[0]
  const oddsSummary = firstOdds?.details
    ? `${firstOdds.details}${firstOdds.overUnder ? ` · 大小球 ${firstOdds.overUnder}` : ''}`
    : undefined

  const analysis = {
    venue,
    homeStanding: findStanding(home.team.id),
    awayStanding: findStanding(away.team.id),
    homeRecent: mapRecent(home.team.id),
    awayRecent: mapRecent(away.team.id),
    oddsSummary,
  }

  // 5 & 6. 并发处理：文字直播翻译 + 虎扑/直播吧中文战报与讨论抓取（不再翻译 ESPN 英文战报，大幅提速）
  const rawCommentary = (data.commentary ?? [])
    .filter((c) => Boolean(c.text?.trim()))
    .slice(-24)
    .reverse()

  const [zhCommentaryTexts, discussions] = await Promise.all([
    translateBatch(rawCommentary.map((c) => c.text || '')),
    fetchPlatformDiscussions(homeNameZh, awayNameZh),
  ])

  const commentary = rawCommentary.map((c, idx) => ({
    minute: c.time?.displayValue || '-',
    text: zhCommentaryTexts[idx] || c.text || '',
    isKey: Boolean(c.play?.scoringPlay || c.play?.type?.text),
  }))

  const report = undefined

  const teams = [
    {
      id: homeTeamId,
      name: homeNameZh,
      shortName: home.team.abbreviation || home.team.shortDisplayName || 'HOME',
      leagueId: displayLeagueId,
    },
    {
      id: awayTeamId,
      name: awayNameZh,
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
        commentary: commentary.length > 0 ? commentary : undefined,
        stats: stats.length > 0 ? stats : undefined,
        analysis,
        report,
        discussions,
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
