/**
 * 实时国际足球新闻聚合接口（Cloudflare Pages Function）
 * 数据源：BBC Sport 足球、Sky Sports 天空体育、ESPN FC 官方公开 RSS
 * 每次请求由 Cloudflare 边缘节点实时拉取并缓存 3 分钟，持续自动更新
 */

interface NewsArticle {
  id: string
  title: string
  summary: string
  body: string
  source: string
  sourceUrl?: string
  publishedAt: string
  tag: '转会' | '赛事' | '深度' | '数据'
  relatedTeamIds: string[]
}

const RSS_SOURCES = [
  {
    name: 'BBC Sport',
    url: 'https://feeds.bbci.co.uk/sport/football/rss.xml',
    limit: 14,
  },
  {
    name: 'Sky Sports',
    url: 'https://www.skysports.com/rss/12040',
    limit: 10,
  },
  {
    name: 'ESPN FC',
    url: 'https://www.espn.com/espn/rss/soccer/news',
    limit: 10,
  },
] as const

/** 英文队名关键词 -> football-data.org 球队 ID 映射（用于“关注”筛选联动） */
const TEAM_KEYWORDS: Array<{ id: string; patterns: RegExp }> = [
  { id: 'team_57', patterns: /\bArsenal\b/i },
  { id: 'team_58', patterns: /\bAston Villa\b|\bVilla\b/i },
  { id: 'team_61', patterns: /\bChelsea\b/i },
  { id: 'team_62', patterns: /\bEverton\b/i },
  { id: 'team_63', patterns: /\bFulham\b/i },
  { id: 'team_64', patterns: /\bLiverpool\b/i },
  { id: 'team_65', patterns: /\bMan City\b|\bManchester City\b/i },
  { id: 'team_66', patterns: /\bMan Utd\b|\bMan United\b|\bManchester United\b/i },
  { id: 'team_67', patterns: /\bNewcastle\b/i },
  { id: 'team_73', patterns: /\bTottenham\b|\bSpurs\b/i },
  { id: 'team_76', patterns: /\bWolves\b|\bWolverhampton\b/i },
  { id: 'team_351', patterns: /\bNottingham Forest\b|\bForest\b/i },
  { id: 'team_354', patterns: /\bCrystal Palace\b|\bPalace\b/i },
  { id: 'team_397', patterns: /\bBrighton\b/i },
  { id: 'team_402', patterns: /\bBrentford\b/i },
  { id: 'team_563', patterns: /\bWest Ham\b/i },
  { id: 'team_1044', patterns: /\bBournemouth\b/i },
  { id: 'team_86', patterns: /\bReal Madrid\b/i },
  { id: 'team_81', patterns: /\bBarcelona\b|\bBarca\b/i },
  { id: 'team_78', patterns: /\bAtletico\b/i },
  { id: 'team_77', patterns: /\bAthletic Bilbao\b|\bAthletic Club\b/i },
  { id: 'team_90', patterns: /\bReal Betis\b|\bBetis\b/i },
  { id: 'team_92', patterns: /\bReal Sociedad\b/i },
  { id: 'team_94', patterns: /\bVillarreal\b/i },
  { id: 'team_559', patterns: /\bSevilla\b/i },
  { id: 'team_98', patterns: /\bAC Milan\b/i },
  { id: 'team_108', patterns: /\bInter Milan\b|\bInter\b/i },
  { id: 'team_109', patterns: /\bJuventus\b|\bJuve\b/i },
  { id: 'team_113', patterns: /\bNapoli\b/i },
  { id: 'team_100', patterns: /\bRoma\b/i },
  { id: 'team_5', patterns: /\bBayern\b/i },
  { id: 'team_4', patterns: /\bDortmund\b|\bBVB\b/i },
  { id: 'team_3', patterns: /\bLeverkusen\b/i },
  { id: 'team_524', patterns: /\bPSG\b|\bParis Saint-Germain\b/i },
]

function decodeXmlEntities(str: string): string {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&#8217;/g, "'")
    .replace(/&#8216;/g, "'")
    .replace(/&#8220;|&#8221;/g, '"')
    .replace(/&nbsp;/g, ' ')
}

function stripHtml(html: string): string {
  return decodeXmlEntities(html)
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function extractTag(xml: string, tagName: string): string {
  const match = xml.match(
    new RegExp(`<${tagName}[^>]*>([\\s\\S]*?)</${tagName}>`, 'i'),
  )
  return match ? decodeXmlEntities(match[1]).trim() : ''
}

function inferTag(text: string): '转会' | '赛事' | '深度' | '数据' {
  if (
    /\b(transfer|transfers|sign|signing|loan|contract|bid|deal|window|rumour|gossip|join|swap|clause)\b/i.test(
      text,
    )
  ) {
    return '转会'
  }
  if (
    /\b(stats|ratings|player ratings|table|record|numbers|data|xg|ranking|top scorer)\b/i.test(
      text,
    )
  ) {
    return '数据'
  }
  if (
    /\b(analysis|tactics|opinion|column|interview|verdict|inside|feature|explained|how|why)\b/i.test(
      text,
    )
  ) {
    return '深度'
  }
  return '赛事'
}

function matchRelatedTeamIds(text: string): string[] {
  const ids: string[] = []
  for (const team of TEAM_KEYWORDS) {
    if (team.patterns.test(text)) {
      ids.push(team.id)
    }
  }
  return ids
}

function hashId(prefix: string, input: string): string {
  let h = 7
  for (let i = 0; i < input.length; i += 1) {
    h = (h * 31 + input.charCodeAt(i)) | 0
  }
  return `${prefix}_${Math.abs(h)}`
}

async function fetchRssSource(
  sourceName: string,
  url: string,
  limit: number,
): Promise<NewsArticle[]> {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Nankantai/1.0)' },
  })
  if (!res.ok) return []

  const xml = await res.text()
  const items = xml.match(/<item>[\s\S]*?<\/item>/gi) ?? []

  return items
    .slice(0, limit)
    .map((itemXml) => {
      const title = extractTag(itemXml, 'title')
      const link = extractTag(itemXml, 'link')
      const pubDate = extractTag(itemXml, 'pubDate')
      const rawDesc = stripHtml(extractTag(itemXml, 'description'))
      if (!title) return null

      const parsedDate = pubDate ? new Date(pubDate).getTime() : Date.now()
      const publishedAt = Number.isNaN(parsedDate)
        ? new Date().toISOString()
        : new Date(Math.min(parsedDate, Date.now())).toISOString()

      const summary =
        rawDesc ||
        `来自 ${sourceName} 的最新足球报道，点击下方可阅读原文。`

      const body = [
        summary,
        `来源媒体：${sourceName}｜发布时间：${new Date(publishedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}。`,
        '点击下方“阅读原报道”按钮即可直达原媒体页面查看完整图文内容。',
      ].join('\n\n')

      const combined = `${title} ${summary}`
      return {
        id: hashId(sourceName.toLowerCase().replace(/\s+/g, ''), link || title),
        title,
        summary,
        body,
        source: sourceName,
        sourceUrl: link || undefined,
        publishedAt,
        tag: inferTag(combined),
        relatedTeamIds: matchRelatedTeamIds(combined),
      }
    })
    .filter((item): item is NewsArticle => item !== null)
}

export async function onRequestGet(): Promise<Response> {
  const results = await Promise.allSettled(
    RSS_SOURCES.map((src) => fetchRssSource(src.name, src.url, src.limit)),
  )

  const seen = new Set<string>()
  const merged: NewsArticle[] = []

  for (const result of results) {
    if (result.status !== 'fulfilled') continue
    for (const article of result.value) {
      const key = article.title.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      merged.push(article)
    }
  }

  merged.sort(
    (a, b) =>
      new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime(),
  )

  const articles = merged.slice(0, 30)

  if (articles.length === 0) {
    return Response.json(
      { error: '暂未获取到实时足球新闻，请稍后重试' },
      { status: 502 },
    )
  }

  return Response.json(
    { articles },
    {
      headers: {
        // 边缘缓存 3 分钟，之后自动实时拉取最新新闻
        'Cache-Control': 'public, max-age=180, s-maxage=180',
      },
    },
  )
}
