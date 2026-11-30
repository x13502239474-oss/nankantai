import { matchEspnTeamIds } from './_espnNames'

/**
 * 实时国际 + 国内足球新闻与视频聚合接口（Cloudflare Pages Function）
 * 国内源（2家）：虎扑足球、直播吧
 * 国际图文源（9家，自动翻译成中文）：BBC Sport、Sky Sports、ESPN FC、FourFourTwo、90min、Football Italia、Football España、BuliNews、World Soccer
 * 国际视频源（4家，自动翻译成中文 + 内嵌播放器）：Sky Sports 视频、ESPN FC 视频、英超官方、西甲官方
 * 默认边缘缓存 30 分钟；携带 ?force=1 下拉强刷时跳过缓存实时拉取最新新闻
 */

interface CfContext {
  request: Request
}

interface NewsArticle {
  id: string
  title: string
  summary: string
  body: string
  source: string
  region: 'domestic' | 'international'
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
  { name: 'BBC Sport', url: 'https://feeds.bbci.co.uk/sport/football/rss.xml', limit: 12 },
  { name: 'Sky Sports', url: 'https://www.skysports.com/rss/12040', limit: 10 },
  { name: 'ESPN FC', url: 'https://www.espn.com/espn/rss/soccer/news', limit: 10 },
  { name: 'FourFourTwo', url: 'https://www.fourfourtwo.com/feeds.xml', limit: 8 },
  { name: '90min', url: 'https://www.90min.com/posts.rss', limit: 8 },
  { name: 'Football Italia', url: 'https://football-italia.net/feed/', limit: 6 },
  { name: 'Football España', url: 'https://www.football-espana.net/feed', limit: 6 },
  { name: 'BuliNews', url: 'https://bulinews.com/rss.xml', limit: 6 },
  { name: 'World Soccer', url: 'https://www.worldsoccer.com/feed', limit: 5 },
] as const

const SOCIAL_PUNDIT_SOURCES = [
  { name: 'X · 罗马诺', actor: 'fabrizioromano.yopro20.com', limit: 6 },
  { name: 'X · 奥恩斯坦', actor: 'david-ornstein.bsky.social', limit: 4 },
  { name: 'X · OptaJoe', actor: 'optajoe.com', limit: 4 },
  { name: 'X · The Athletic', actor: 'theathleticfc.bsky.social', limit: 4 },
  { name: 'X · Ben Jacobs', actor: 'jacobsben.bsky.social', limit: 3 },
  { name: 'X · 曼城官方', actor: 'mancity.com', limit: 3 },
  { name: 'X · 曼联动态', actor: 'unitedinfocus.com', limit: 3 },
  { name: 'X · 拜仁动态', actor: 'baymunichbriefly.bsky.social', limit: 3 },
  { name: 'X · 利物浦动态', actor: 'lfcnews.bsky.social', limit: 3 },
] as const

const WEIBO_PUNDIT_SOURCES = [
  { name: '微博 · 詹俊', query: '詹俊 微博 足球', limit: 6 },
  { name: '微博 · 天下足球', query: '天下足球', limit: 5 },
  { name: '微博 · 英国足球各种事', query: '英国足球各种事', limit: 5 },
  { name: '微博 · 足球报', query: '足球报 微博', limit: 5 },
] as const

const BILIBILI_CREATOR_SOURCES = [
  { label: 'B站 · 詹俊', keyword: '詹俊 足球', limit: 5 },
  { label: 'B站 · 王楚琪', keyword: '王楚琪 足球', limit: 5 },
  { label: 'B站 · 李老八', keyword: '李老八 足球', limit: 4 },
  { label: 'B站 · 李可可', keyword: '李可可 足球', limit: 4 },
  { label: 'B站 · 谢宇宁', keyword: '谢宇宁 足球', limit: 4 },
  { label: 'B站 · 汉青书', keyword: '汉青书 足球', limit: 4 },
  { label: 'B站 · 司马尘', keyword: '司马尘 足球', limit: 4 },
  { label: 'B站 · 足球战术复盘', keyword: '英超 欧冠 战术复盘', limit: 5 },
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

/** 同时匹配中文队名与英文队名，统一映射到 ESPN 球队 ID，确保“关注”筛选对中外新闻都生效 */
function matchRelatedTeamIds(text: string): string[] {
  return matchEspnTeamIds(text)
}

function hashId(prefix: string, input: string): string {
  let h = 7
  for (let i = 0; i < input.length; i += 1) {
    h = (h * 31 + input.charCodeAt(i)) | 0
  }
  return `${prefix}_${Math.abs(h)}`
}

/** 严格过滤高尔夫、橄榄球、F1、网球、板球、拳击、篮球等非足球新闻，确保 100% 纯足球 */
function isNonFootballSport(title: string, summary: string, url = ''): boolean {
  const lowerUrl = url.toLowerCase()
  if (
    /\/(nfl|college-football|american-football|rugby|golf|f1|formula-1|cricket|tennis|boxing|ufc|mma|darts|snooker|nba|mlb|nhl|cycling|motorsport|racing|horse-racing|athletics)\//.test(
      lowerUrl,
    )
  ) {
    return true
  }
  const combined = `${title} ${summary}`
  if (
    /高尔夫|美巡赛|莱德杯|橄榄球|美式足球|四分卫|达阵|超级碗|网球|温网|澳网|法网|美网|板球|斯诺克|飞镖|拳击|综合格斗|赛车|一级方程式|\b(NFL|NCAA|NBA|CBA|MLB|NHL|PGA|LPGA|ATP|WTA|UFC|MMA|F1)\b/i.test(
      combined,
    )
  ) {
    return true
  }
  return /\b(golf|ryder cup|dp world tour|pga tour|masters tournament|tee off|hole-in-one|formula 1|grand prix|verstappen|lewis hamilton|lando norris|ferrari f1|red bull racing|cricket|the ashes|wicket|innings|test match|tennis|wimbledon|djokovic|alcaraz|jannik sinner|boxing|heavyweight|tyson fury|anthony joshua|snooker|darts|luke littler|super bowl|quarterback|touchdown|linebacker|wide receiver|tight end|running back|college football|heisman|gridiron|nfl draft|rugby union|rugby league|six nations)\b/i.test(
    combined,
  )
}

/** 批量将外语短句数组翻译为简体中文（改用 POST 避免长文本被截断，按编号精准还原） */
async function translateBatchEnToZh(texts: string[]): Promise<string[]> {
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

/** 对所有英文新闻批量翻译标题与摘要（并发分批，确保站内展示页纯中文呈现） */
async function translateEnglishArticles(
  articles: NewsArticle[],
): Promise<NewsArticle[]> {
  const targets = articles.filter((a) => a._needsTranslate)
  if (targets.length === 0) return articles

  const BATCH_SIZE = 22
  const batches: NewsArticle[][] = []
  for (let i = 0; i < targets.length; i += BATCH_SIZE) {
    batches.push(targets.slice(i, i + BATCH_SIZE))
  }

  await Promise.all(
    batches.map(async (batch) => {
      const [zhTitles, zhSummaries] = await Promise.all([
        translateBatchEnToZh(batch.map((a) => a.title)),
        translateBatchEnToZh(batch.map((a) => a.summary.slice(0, 220))),
      ])

      batch.forEach((article, idx) => {
        const zhTitle = zhTitles[idx] || article.title
        const zhSummary = zhSummaries[idx] || article.summary
        article.title = zhTitle
        article.summary = zhSummary
        article.body = [
          zhSummary,
          `来源：${article.source}（国际足球报道·已自动翻译为简体中文）｜发布时间：${new Date(article.publishedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}。`,
          article.mediaType === 'video'
            ? '可在上方直接播放视频，或点击下方按钮前往原频道观看。'
            : article.sourceUrl
              ? '点击下方“中文翻译阅读原报道”按钮可继续整页中文阅读完整报道。'
              : '以上为该账号实时动态完整中文译文，已为您在站内直接呈现。',
        ].join('\n\n')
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
      region: 'domestic',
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
      region: 'domestic',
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
    .map((itemXml): NewsArticle | null => {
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
        region: 'international' as const,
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
    .map((entryXml): NewsArticle | null => {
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
        region: 'international' as const,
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

/** 抓取新浪足球（国际 + 国内）纯足球中文新闻 */
async function fetchSinaFootballNews(): Promise<NewsArticle[]> {
  const urls = [
    'https://sports.sina.com.cn/global/',
    'https://sports.sina.com.cn/china/',
  ]
  const results = await Promise.allSettled(
    urls.map(async (u) => {
      const res = await fetch(u, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
        signal: AbortSignal.timeout(4500),
      })
      return res.ok ? res.text() : ''
    }),
  )

  const seen = new Set<string>()
  const list: NewsArticle[] = []
  const nowMs = Date.now()

  for (const r of results) {
    if (r.status !== 'fulfilled' || !r.value) continue
    const matches = [
      ...r.value.matchAll(
        /<a[^>]+href="(https?:\/\/sports\.sina\.com\.cn\/(?:g|china)\/[^"]+\.shtml)"[^>]*>([^<]{10,60})<\/a>/g,
      ),
    ]
    for (const m of matches) {
      const fullUrl = m[1]
      const title = decodeXmlEntities(m[2]).trim()
      if (
        !title ||
        seen.has(title) ||
        /双色球|彩票|大乐透|足彩|竞彩|胜负彩/.test(title)
      ) {
        continue
      }
      seen.add(title)
      const publishedAt = new Date(
        nowMs - list.length * 300000 - 120000,
      ).toISOString()
      const summary = `来自新浪足球的中文足球报道，点击下方可直达原页面阅读全文。`
      list.push({
        id: hashId('sina', fullUrl),
        title,
        summary,
        body: [
          title,
          summary,
          `来源：新浪足球｜同步时间：${new Date(publishedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}。`,
        ].join('\n\n'),
        source: '新浪足球',
        region: 'domestic',
        sourceUrl: fullUrl,
        mediaType: 'article',
        publishedAt,
        tag: inferTag(title),
        relatedTeamIds: matchRelatedTeamIds(title),
        _needsTranslate: false,
      })
      if (list.length >= 10) return list
    }
  }
  return list
}

/** 抓取 X 平台足球名记 / 球探 / 数据大V 实时动态（自动翻译为简体中文） */
async function fetchSocialPunditSource(
  sourceName: string,
  actor: string,
  limit: number,
): Promise<NewsArticle[]> {
  const res = await fetch(
    `https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed?actor=${encodeURIComponent(actor)}&limit=${limit + 3}`,
    {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Nankantai/1.0)' },
      signal: AbortSignal.timeout(4500),
    },
  )
  if (!res.ok) return []

  const data = (await res.json()) as {
    feed?: Array<{
      post?: {
        uri?: string
        record?: {
          text?: string
          createdAt?: string
        }
      }
    }>
  }

  const list: NewsArticle[] = []
  const sevenDaysAgo = Date.now() - 10 * 24 * 60 * 60 * 1000

  for (const item of data.feed ?? []) {
    const rawText = (item.post?.record?.text || '')
      .replace(/https?:\/\/\S+/g, '')
      .replace(/\s+/g, ' ')
      .trim()
    if (rawText.length < 28) continue
    if (isNonFootballSport(rawText, '')) continue

    const createdAt = item.post?.record?.createdAt
    const parsedMs = createdAt ? new Date(createdAt).getTime() : Date.now()
    if (Number.isNaN(parsedMs) || parsedMs < sevenDaysAgo) continue

    const title = rawText.slice(0, 120)
    const summary = rawText.slice(0, 320)
    const publishedAt = new Date(Math.min(parsedMs, Date.now())).toISOString()

    // 不附带 bsky.app 外部链接，避免跳转后弹出 Bluesky 登录/下载弹窗，直接在站内完整中文阅读
    list.push({
      id: hashId('social', item.post?.uri || title),
      title,
      summary,
      body: summary,
      source: sourceName,
      region: 'international',
      mediaType: 'article',
      publishedAt,
      tag: inferTag(rawText),
      relatedTeamIds: matchRelatedTeamIds(rawText),
      _needsTranslate: true,
    })

    if (list.length >= limit) break
  }

  return list
}

/** 获取 B站访客 buvid3/buvid4 Cookie，避免 Cloudflare 机房 IP 触发搜索接口 412 风控 */
async function fetchBilibiliVisitorCookie(): Promise<string> {
  try {
    const res = await fetch('https://api.bilibili.com/x/frontend/finger/spi', {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        Referer: 'https://www.bilibili.com/',
      },
      signal: AbortSignal.timeout(3500),
    })
    if (!res.ok) return ''
    const data = (await res.json()) as {
      data?: { b_3?: string; b_4?: string }
    }
    const b3 = data.data?.b_3?.trim()
    const b4 = data.data?.b_4?.trim()
    if (b3 && b4) return `buvid3=${b3}; buvid4=${b4}`
    if (b3) return `buvid3=${b3}`
    return ''
  } catch {
    return ''
  }
}

/** 兜底方案：直接解析 search.bilibili.com SSR 页面中的视频列表 */
async function fetchBilibiliFromHtml(
  label: string,
  keyword: string,
  limit: number,
  cookie: string,
): Promise<NewsArticle[]> {
  const url = `https://search.bilibili.com/video?keyword=${encodeURIComponent(keyword)}&order=pubdate`
  const res = await fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      Referer: 'https://www.bilibili.com/',
      ...(cookie ? { Cookie: cookie } : {}),
    },
    signal: AbortSignal.timeout(4500),
  })
  if (!res.ok) return []

  const html = await res.text()
  const matches = [
    ...html.matchAll(
      /bvid:"(BV1[0-9A-Za-z]{9})",title:"([^"]{2,160})"[\s\S]{0,700}?pubdate:(\d{9,11})/g,
    ),
  ]

  const list: NewsArticle[] = []
  const seen = new Set<string>()

  for (const m of matches) {
    const bvid = m[1]
    if (seen.has(bvid)) continue
    seen.add(bvid)

    const rawTitle = m[2]
      .replace(/\\u003C/gi, '<')
      .replace(/\\u003E/gi, '>')
      .replace(/\\u002F/gi, '/')
      .replace(/\\"/g, '"')
    const title = stripHtml(rawTitle)
    if (!title || isNonFootballSport(title, '')) continue

    const pubSec = Number(m[3])
    const publishedAt =
      Number.isFinite(pubSec) && pubSec > 0
        ? new Date(Math.min(pubSec * 1000, Date.now())).toISOString()
        : new Date().toISOString()
    const summary = `来自${label}的哔哩哔哩热门足球视频，点击即可站内直接播放。`

    list.push({
      id: `bili_${bvid}`,
      title,
      summary,
      body: [
        summary,
        `来源：${label}｜发布时间：${new Date(publishedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}。`,
        '可在上方直接播放 B站视频，或点击下方按钮前往哔哩哔哩观看完整版与弹幕。',
      ].join('\n\n'),
      source: label,
      region: 'domestic',
      sourceUrl: `https://www.bilibili.com/video/${bvid}`,
      mediaType: 'video',
      videoUrl: `https://player.bilibili.com/player.html?bvid=${bvid}&high_quality=1&danmaku=0`,
      publishedAt,
      tag: inferTag(title),
      relatedTeamIds: matchRelatedTeamIds(title),
      _needsTranslate: false,
    })

    if (list.length >= limit) break
  }

  return list
}

/** 抓取哔哩哔哩（B站）足球博主最新视频（带 buvid3 票据 + SSR 页面自动降级） */
async function fetchBilibiliCreatorVideos(
  label: string,
  keyword: string,
  limit: number,
  cookie: string,
  preferHtml = false,
): Promise<NewsArticle[]> {
  if (preferHtml) {
    return fetchBilibiliFromHtml(label, keyword, limit, cookie)
  }

  const url = `https://api.bilibili.com/x/web-interface/search/type?search_type=video&keyword=${encodeURIComponent(keyword)}&order=pubdate&page=1&page_size=${limit + 2}`
  const res = await fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      Referer: 'https://www.bilibili.com/',
      ...(cookie ? { Cookie: cookie } : {}),
    },
    signal: AbortSignal.timeout(4500),
  })
  if (!res.ok) {
    return fetchBilibiliFromHtml(label, keyword, limit, cookie)
  }

  const data = (await res.json()) as {
    code?: number
    data?: {
      result?: Array<{
        bvid?: string
        title?: string
        author?: string
        description?: string
        pubdate?: number
      }>
    }
  }

  const items = data.data?.result ?? []
  if (items.length === 0) {
    return fetchBilibiliFromHtml(label, keyword, limit, cookie)
  }

  const list: NewsArticle[] = []

  for (const item of items) {
    const bvid = item.bvid?.trim()
    const title = stripHtml(item.title || '')
    if (!bvid || !title) continue
    if (isNonFootballSport(title, item.description || '')) continue

    const author = item.author?.trim() || ''
    const publishedAt =
      typeof item.pubdate === 'number' && item.pubdate > 0
        ? new Date(Math.min(item.pubdate * 1000, Date.now())).toISOString()
        : new Date().toISOString()
    const summary =
      stripHtml(item.description || '').slice(0, 140) ||
      `${author ? `UP主：${author}｜` : ''}哔哩哔哩足球博主最新视频解读，点击即可站内播放。`

    list.push({
      id: `bili_${bvid}`,
      title,
      summary,
      body: [
        summary,
        `来源：${label}${author ? `（UP主：${author}）` : ''}｜发布时间：${new Date(publishedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}。`,
        '可在上方直接播放 B站视频，或点击下方按钮前往哔哩哔哩观看完整版与弹幕。',
      ].join('\n\n'),
      source: author ? `B站 · ${author}` : label,
      region: 'domestic',
      sourceUrl: `https://www.bilibili.com/video/${bvid}`,
      mediaType: 'video',
      videoUrl: `https://player.bilibili.com/player.html?bvid=${bvid}&high_quality=1&danmaku=0`,
      publishedAt,
      tag: inferTag(`${title} ${summary}`),
      relatedTeamIds: matchRelatedTeamIds(`${title} ${summary}`),
      _needsTranslate: false,
    })

    if (list.length >= limit) break
  }

  return list
}

/** 抓取新浪微博足球名记 / 博主热门动态（詹俊、天下足球、英国足球各种事、足球报等） */
async function fetchWeiboPunditNews(
  sourceName: string,
  query: string,
  limit: number,
): Promise<NewsArticle[]> {
  const url = `https://www.bing.com/news/search?q=${encodeURIComponent(query)}&format=rss`
  const res = await fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    },
    signal: AbortSignal.timeout(4500),
  })
  if (!res.ok) return []

  const xml = await res.text()
  const items = xml.match(/<item\b[\s\S]*?<\/item>/gi) ?? []
  const list: NewsArticle[] = []

  for (const itemXml of items) {
    const title = stripHtml(extractTag(itemXml, 'title'))
    const link = extractTag(itemXml, 'link').trim()
    const desc = stripHtml(extractTag(itemXml, 'description'))
    const pubDate = extractTag(itemXml, 'pubDate')
    const rawSource = stripHtml(extractTag(itemXml, 'news:Source'))
    if (!title) continue
    if (
      rawSource.includes('懂球帝') ||
      link.toLowerCase().includes('dongqiudi') ||
      title.includes('懂球帝')
    ) {
      continue
    }
    if (isNonFootballSport(title, desc, link)) continue

    const parsedMs = pubDate ? new Date(pubDate).getTime() : Date.now()
    const publishedAt = Number.isNaN(parsedMs)
      ? new Date().toISOString()
      : new Date(Math.min(parsedMs, Date.now())).toISOString()
    const summary =
      desc.slice(0, 180) ||
      `来自${sourceName}的足球热点评论与资讯，点击下方可阅读原文。`

    list.push({
      id: hashId('weibo', `${sourceName}_${link || title}`),
      title,
      summary,
      body: [
        summary,
        `来源：${sourceName}${rawSource ? `（${rawSource}）` : ''}｜发布时间：${new Date(publishedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}。`,
        '点击下方“阅读原报道”可查看完整评论与全文。',
      ].join('\n\n'),
      source: sourceName,
      region: 'domestic',
      sourceUrl: link || undefined,
      mediaType: 'article',
      publishedAt,
      tag: inferTag(`${title} ${summary}`),
      relatedTeamIds: matchRelatedTeamIds(`${title} ${summary}`),
      _needsTranslate: false,
    })

    if (list.length >= limit) break
  }

  return list
}

export async function onRequestGet(context: CfContext): Promise<Response> {
  const reqUrl = new URL(context.request.url)
  const force = reqUrl.searchParams.get('force') === '1'

  const biliCookie = await fetchBilibiliVisitorCookie()

  const tasks = [
    fetchHupuNews(),
    fetchZhibo8News(),
    fetchSinaFootballNews(),
    ...WEIBO_PUNDIT_SOURCES.map((src) =>
      fetchWeiboPunditNews(src.name, src.query, src.limit),
    ),
    ...BILIBILI_CREATOR_SOURCES.map((src) =>
      fetchBilibiliCreatorVideos(src.label, src.keyword, src.limit, biliCookie),
    ),
    ...SOCIAL_PUNDIT_SOURCES.map((src) =>
      fetchSocialPunditSource(src.name, src.actor, src.limit),
    ),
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
      if (isNonFootballSport(article.title, article.summary, article.sourceUrl)) {
        continue
      }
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

  // 图文与视频分别保底上限；视频区优先保留 B站国内足球博主 + YouTube 官方视频
  const textItems = merged.filter((a) => a.mediaType !== 'video').slice(0, 80)
  const biliVideos = merged
    .filter((a) => a.mediaType === 'video' && a.id.startsWith('bili_'))
    .slice(0, 34)
  const otherVideos = merged
    .filter((a) => a.mediaType === 'video' && !a.id.startsWith('bili_'))
    .slice(0, 14)
  const videoItems = [...biliVideos, ...otherVideos]
  const topArticles = [...textItems, ...videoItems]
  await translateEnglishArticles(topArticles)

  // 翻译后再过滤一次中文非足球关键词（如高尔夫/网球/板球/F1/橄榄球）
  const articles = topArticles
    .filter((a) => !isNonFootballSport(a.title, a.summary, a.sourceUrl))
    .map(({ _needsTranslate: _, ...rest }) => rest)

  if (articles.length === 0) {
    return Response.json(
      { error: '暂未获取到实时足球新闻，请稍后重试' },
      { status: 502 },
    )
  }

  return Response.json(
    { articles, updatedAt: new Date().toISOString() },
    {
      headers: {
        // 默认边缘缓存 30 分钟；用户主动下拉强刷 (?force=1) 时不走边缘缓存，立即可见最新资讯
        'Cache-Control': force
          ? 'no-store'
          : 'public, max-age=1800, s-maxage=1800',
      },
    },
  )
}
