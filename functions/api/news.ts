import { TEAM_ZH_BY_ID } from './_teamNames'

/**
 * 实时国际 + 国内足球新闻与视频聚合接口（Cloudflare Pages Function）
 * 中文源（2家）：虎扑足球、直播吧
 * 国外图文源（9家，自动翻译成中文）：BBC Sport、Sky Sports、ESPN FC、FourFourTwo、90min、Football Italia、Football España、BuliNews、World Soccer
 * 国外视频源（4家，自动翻译成中文 + 内嵌播放器）：Sky Sports 视频、ESPN FC 视频、英超官方、西甲官方
 * 每次请求并行拉取、去重排序并缓存 3 分钟，持续实时更新
 */

interface NewsArticle {
  id: string
  title: string
  summary: string
  body: string
  source: string
  sourceUrl?: string
  mediaType?: 'article' | 'video'
  videoUrl?: string
  publishedAt: string
  tag: '转会' | '赛事' | '深度' | '数据'
  relatedTeamIds: string[]
  /** 内部标记：是否需要从英文翻译为简体中文 */
  _needsTranslate?: boolean
}

const RSS_ARTICLE_SOURCES = [
  { name: 'BBC Sport', url: 'https://feeds.bbci.co.uk/sport/football/rss.xml', limit: 8 },
  { name: 'Sky Sports', url: 'https://www.skysports.com/rss/12040', limit: 6 },
  { name: 'ESPN FC', url: 'https://www.espn.com/espn/rss/soccer/news', limit: 6 },
  { name: 'FourFourTwo', url: 'https://www.fourfourtwo.com/feeds.xml', limit: 5 },
  { name: '90min', url: 'https://www.90min.com/posts.rss', limit: 5 },
  { name: 'Football Italia', url: 'https://football-italia.net/feed/', limit: 4 },
  { name: 'Football España', url: 'https://www.football-espana.net/feed', limit: 4 },
  { name: 'BuliNews', url: 'https://bulinews.com/rss.xml', limit: 4 },
  { name: 'World Soccer', url: 'https://www.worldsoccer.com/feed', limit: 4 },
] as const

const YOUTUBE_VIDEO_SOURCES = [
  {
    name: 'Sky Sports 视频',
    url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCNAf1k0yIjyGu3k9BwAg3lg',
    limit: 4,
  },
  {
    name: 'ESPN FC 视频',
    url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UC6c1z7bA__85CIWZ_jpCK-Q',
    limit: 4,
  },
  {
    name: '英超官方',
    url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCG5qGWdu8nIRZqJ_GgDwQ-w',
    limit: 4,
  },
  {
    name: '西甲官方',
    url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCTv-XvfzLX3i4IGWAm4sbmA',
    limit: 4,
  },
] as const

const TEAM_EN_KEYWORDS: Array<{ id: string; patterns: RegExp }> = [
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
  { id: 'team_98', patterns: /\bAC Milan\b|\bMilan\b/i },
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
    /转会|签约|官宣|租借|报价|续约|买断|夏窗|冬窗|加盟|离队|\b(transfer|transfers|sign|signing|loan|contract|bid|deal|window|rumour|gossip|swap|clause)\b/i.test(
      text,
    )
  ) {
    return '转会'
  }
  if (
    /数据|统计|排名|积分榜|身价|纪录|效率|评分|射手榜|\b(stats|ratings|player ratings|table|record|numbers|data|xg|ranking|top scorer)\b/i.test(
      text,
    )
  ) {
    return '数据'
  }
  if (
    /深度|战术|复盘|解析|评论|观察|专访|揭秘|专栏|\b(analysis|tactics|opinion|column|interview|verdict|inside|feature|explained)\b/i.test(
      text,
    )
  ) {
    return '深度'
  }
  return '赛事'
}

/** 同时匹配中文队名与英文队名，确保“关注”筛选对中外新闻都生效 */
function matchRelatedTeamIds(text: string): string[] {
  const set = new Set<string>()
  for (const [idStr, zhName] of Object.entries(TEAM_ZH_BY_ID)) {
    if (text.includes(zhName)) {
      set.add(`team_${idStr}`)
    }
  }
  for (const team of TEAM_EN_KEYWORDS) {
    if (team.patterns.test(text)) {
      set.add(team.id)
    }
  }
  return Array.from(set)
}

function hashId(prefix: string, input: string): string {
  let h = 7
  for (let i = 0; i < input.length; i += 1) {
    h = (h * 31 + input.charCodeAt(i)) | 0
  }
  return `${prefix}_${Math.abs(h)}`
}

/** 批量将外语短句数组翻译为简体中文（自动识别英语/西语等，按编号精准还原每条译文） */
async function translateBatchEnToZh(texts: string[]): Promise<string[]> {
  if (texts.length === 0) return []
  const cleaned = texts.map((t) => t.replace(/\s+/g, ' ').trim())
  const joined = cleaned.map((t, i) => `@@${i}@@ ${t}`).join('\n')

  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=zh-CN&dt=t&q=${encodeURIComponent(joined)}`
    const res = await fetch(url, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      },
      signal: AbortSignal.timeout(5500),
    })
    if (!res.ok) return cleaned

    const data = (await res.json()) as [Array<[string, string]>]
    const translatedFull = (data[0] ?? []).map((seg) => seg[0] ?? '').join('')
    const result = [...cleaned]

    // 按每行开头的 @@index@@ 精准提取译文，不依赖严格行数相等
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

/** 对所有英文新闻批量翻译标题与摘要（并发分批，总耗时约 0.5 秒） */
async function translateEnglishArticles(
  articles: NewsArticle[],
): Promise<NewsArticle[]> {
  const targets = articles.filter((a) => a._needsTranslate)
  if (targets.length === 0) return articles

  const BATCH_SIZE = 10
  const batches: NewsArticle[][] = []
  for (let i = 0; i < targets.length; i += BATCH_SIZE) {
    batches.push(targets.slice(i, i + BATCH_SIZE))
  }

  await Promise.all(
    batches.map(async (batch) => {
      const [zhTitles, zhSummaries] = await Promise.all([
        translateBatchEnToZh(batch.map((a) => a.title)),
        translateBatchEnToZh(batch.map((a) => a.summary.slice(0, 140))),
      ])

      batch.forEach((article, idx) => {
        const origTitle = article.title
        const zhTitle = zhTitles[idx] || origTitle
        const zhSummary = zhSummaries[idx] || article.summary
        article.title = zhTitle
        article.summary = zhSummary
        article.body = [
          zhSummary,
          `原标题：${origTitle}`,
          `来源：${article.source}｜发布时间：${new Date(article.publishedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}。`,
          article.mediaType === 'video'
            ? '可在上方直接播放视频，或点击下方按钮前往原频道观看。'
            : '点击下方“阅读原报道”按钮可查看原媒体完整图文内容。',
        ].join('\n\n')
        // 翻译后再补充匹配一次中文队名
        const mergedIds = new Set([
          ...article.relatedTeamIds,
          ...matchRelatedTeamIds(`${zhTitle} ${zhSummary}`),
        ])
        article.relatedTeamIds = Array.from(mergedIds)
      })
    }),
  )

  return articles
}

/** 抓取虎扑足球实时中文新闻 */
async function fetchHupuNews(): Promise<NewsArticle[]> {
  const res = await fetch('https://soccer.hupu.com/', {
    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
    signal: AbortSignal.timeout(5500),
  })
  if (!res.ok) return []

  const html = await res.text()
  const matches = [
    ...html.matchAll(
      /<a[^>]+href="((?:https?:\/\/bbs\.hupu\.com)?\/(\d+)\.html)"[^>]*>([^<]{8,80})<\/a>/g,
    ),
  ]

  const seen = new Set<string>()
  const list: NewsArticle[] = []
  const nowMs = Date.now()

  for (const m of matches) {
    const rawUrl = m[1]
    const postId = m[2]
    const title = decodeXmlEntities(m[3]).trim()
    if (!title || seen.has(postId)) continue
    seen.add(postId)

    const fullUrl = rawUrl.startsWith('http')
      ? rawUrl
      : `https://bbs.hupu.com${rawUrl}`
    // 虎扑首页列表按最新倒序排列，赋予递减的准实时时间戳
    const publishedAt = new Date(nowMs - list.length * 180000).toISOString()
    const summary = `来自虎扑足球的最新热门资讯与球迷讨论，点击下方可直达原帖阅读全文。`

    list.push({
      id: `hupu_${postId}`,
      title,
      summary,
      body: [
        title,
        summary,
        `来源：虎扑足球｜同步时间：${new Date(publishedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}。`,
      ].join('\n\n'),
      source: '虎扑足球',
      sourceUrl: fullUrl,
      mediaType: 'article',
      publishedAt,
      tag: inferTag(title),
      relatedTeamIds: matchRelatedTeamIds(title),
      _needsTranslate: false,
    })

    if (list.length >= 14) break
  }
  return list
}

/** 抓取直播吧足球实时中文新闻 */
async function fetchZhibo8News(): Promise<NewsArticle[]> {
  const res = await fetch('https://news.zhibo8.com/zuqiu/', {
    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
    signal: AbortSignal.timeout(5500),
  })
  if (!res.ok) return []

  const html = await res.text()
  const matches = [
    ...html.matchAll(
      /<a[^>]+href="([^"]*zuqiu\/(\d{4}-\d{2}-\d{2})\/[^"]+\.htm)"[^>]*>([^<]{8,80})<\/a>/g,
    ),
  ]

  const seen = new Set<string>()
  const list: NewsArticle[] = []
  const nowMs = Date.now()

  for (const m of matches) {
    const rawUrl = m[1]
    const title = decodeXmlEntities(m[3]).trim()
    if (!title || seen.has(title)) continue
    seen.add(title)

    const fullUrl = rawUrl.startsWith('http')
      ? rawUrl
      : rawUrl.startsWith('//')
        ? `https:${rawUrl}`
        : `https://news.zhibo8.com${rawUrl}`
    const publishedAt = new Date(nowMs - list.length * 240000 - 60000).toISOString()
    const summary = `来自直播吧足球的最新实时报道，点击下方可直达原页面查看完整内容。`

    list.push({
      id: hashId('zhibo8', fullUrl),
      title,
      summary,
      body: [
        title,
        summary,
        `来源：直播吧｜同步时间：${new Date(publishedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}。`,
      ].join('\n\n'),
      source: '直播吧',
      sourceUrl: fullUrl,
      mediaType: 'article',
      publishedAt,
      tag: inferTag(title),
      relatedTeamIds: matchRelatedTeamIds(title),
      _needsTranslate: false,
    })

    if (list.length >= 14) break
  }
  return list
}

async function fetchRssArticleSource(
  sourceName: string,
  url: string,
  limit: number,
): Promise<NewsArticle[]> {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Nankantai/1.0)' },
    signal: AbortSignal.timeout(5500),
  })
  if (!res.ok) return []

  const xml = await res.text()
  const items = xml.match(/<item\b[\s\S]*?<\/item>/gi) ?? []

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

      const summary = rawDesc.slice(0, 160) || title
      const combined = `${title} ${summary}`

      return {
        id: hashId(sourceName.toLowerCase().replace(/[^a-z0-9]/g, ''), link || title),
        title,
        summary,
        body: summary,
        source: sourceName,
        sourceUrl: link || undefined,
        mediaType: 'article' as const,
        publishedAt,
        tag: inferTag(combined),
        relatedTeamIds: matchRelatedTeamIds(combined),
        _needsTranslate: true,
      }
    })
    .filter((item): item is NewsArticle => item !== null)
}

async function fetchYouTubeVideoSource(
  sourceName: string,
  url: string,
  limit: number,
): Promise<NewsArticle[]> {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Nankantai/1.0)' },
    signal: AbortSignal.timeout(5500),
  })
  if (!res.ok) return []

  const xml = await res.text()
  const entries = xml.match(/<entry\b[\s\S]*?<\/entry>/gi) ?? []

  return entries
    .slice(0, limit)
    .map((entryXml) => {
      const title = extractTag(entryXml, 'title')
      const videoId = extractTag(entryXml, 'yt:videoId')
      const published = extractTag(entryXml, 'published')
      const rawDesc = stripHtml(extractTag(entryXml, 'media:description'))
      if (!title || !videoId) return null

      const watchUrl = `https://www.youtube.com/watch?v=${videoId}`
      const embedUrl = `https://www.youtube.com/embed/${videoId}`
      const parsedDate = published ? new Date(published).getTime() : Date.now()
      const publishedAt = Number.isNaN(parsedDate)
        ? new Date().toISOString()
        : new Date(Math.min(parsedDate, Date.now())).toISOString()

      const summary = rawDesc.slice(0, 140) || title
      const combined = `${title} ${summary}`

      return {
        id: `yt_${videoId}`,
        title,
        summary,
        body: summary,
        source: sourceName,
        sourceUrl: watchUrl,
        mediaType: 'video' as const,
        videoUrl: embedUrl,
        publishedAt,
        tag: inferTag(combined),
        relatedTeamIds: matchRelatedTeamIds(combined),
        _needsTranslate: true,
      }
    })
    .filter((item): item is NewsArticle => item !== null)
}

export async function onRequestGet(): Promise<Response> {
  const tasks = [
    fetchHupuNews(),
    fetchZhibo8News(),
    ...RSS_ARTICLE_SOURCES.map((src) =>
      fetchRssArticleSource(src.name, src.url, src.limit),
    ),
    ...YOUTUBE_VIDEO_SOURCES.map((src) =>
      fetchYouTubeVideoSource(src.name, src.url, src.limit),
    ),
  ]

  const results = await Promise.allSettled(tasks)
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

  const topArticles = merged.slice(0, 60)
  await translateEnglishArticles(topArticles)

  const articles = topArticles.map(({ _needsTranslate: _, ...rest }) => rest)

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
        // 边缘缓存 5 分钟，之后自动实时拉取最新新闻
        'Cache-Control': 'public, max-age=300, s-maxage=300',
      },
    },
  )
}
