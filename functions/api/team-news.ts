/**
 * 动态主队专属中文足球新闻 + 虎扑球队专区热帖聚合接口（Cloudflare Pages Function）
 * 根据用户当前关注的任意主队实时拉取：
 * 1) 虎扑对应球队专区实时帖子（流言板 + 专区热帖）
 * 2) 必应中文足球新闻 RSS（过滤懂球帝与非足球内容）
 * 3) 虎扑/直播吧主队相关中文报道补齐
 * 保证“关注”页单支主队即可稳定产出 20–35+ 条实时中文内容
 */

interface CfContext {
  request: Request
}

interface TeamNewsItem {
  id: string
  title: string
  summary: string
  body: string
  source: string
  region: 'domestic'
  sourceUrl?: string
  mediaType: 'article'
  publishedAt: string
  tag: '转会' | '赛事' | '深度' | '数据'
  relatedTeamIds: string[]
}

/** 常见球队虎扑专区 slug 映射，未收录球队自动走虎扑足球专区过滤 + 检索兜底 */
const HUPU_TEAM_ZONE_SLUGS: Record<string, string> = {
  阿森纳: 'arsenal',
  曼城: 'mancity',
  利物浦: 'liverpool',
  曼联: 'manutd',
  切尔西: 'chelsea',
  热刺: 'hotspur',
  托特纳姆热刺: 'hotspur',
  纽卡斯尔联: 'newcastle',
  纽卡斯尔: 'newcastle',
  阿斯顿维拉: 'astonvilla',
  皇家马德里: 'realmadrid',
  皇马: 'realmadrid',
  巴塞罗那: 'barcelona',
  巴萨: 'barcelona',
  马德里竞技: 'atletico',
  国际米兰: 'inter',
  AC米兰: 'acmilan',
  尤文图斯: 'juventus',
  那不勒斯: 'napoli',
  罗马: 'roma',
  拜仁慕尼黑: 'bayern',
  多特蒙德: 'bvb',
  勒沃库森: 'leverkusen',
  巴黎圣日耳曼: 'psg',
  上海海港: 'shanghaiport',
  上海申花: 'shenhua',
  北京国安: 'guoan',
  山东泰山: 'taishan',
  中国: 'china-soccer',
  中国男足: 'china-soccer',
}

function decodeXml(str: string): string {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function extractTag(xml: string, tagName: string): string {
  const m = xml.match(
    new RegExp(`<${tagName}[^>]*>([\\s\\S]*?)</${tagName}>`, 'i'),
  )
  return m ? decodeXml(m[1]) : ''
}

function hashId(prefix: string, input: string): string {
  let h = 7
  for (let i = 0; i < input.length; i += 1) {
    h = (h * 31 + input.charCodeAt(i)) | 0
  }
  return `${prefix}_${Math.abs(h)}`
}

function inferTag(text: string): '转会' | '赛事' | '深度' | '数据' {
  if (/转会|签约|官宣|租借|报价|续约|买断|加盟|离队|流言板/.test(text)) {
    return '转会'
  }
  if (/数据|统计|排名|积分榜|身价|纪录|评分|射手榜|助攻榜/.test(text)) {
    return '数据'
  }
  if (/深度|战术|复盘|解析|评论|专访|揭秘|讨论|聊聊|怎么看/.test(text)) {
    return '深度'
  }
  return '赛事'
}

function isBlockedContent(title: string, source = '', url = ''): boolean {
  if (
    /双色球|彩票|大乐透|竞彩|足彩|篮球|NBA|CBA|高尔夫|网球|橄榄球|F1|斯诺克|英雄联盟|王者荣耀|LPL/i.test(
      title,
    )
  ) {
    return true
  }
  if (
    source.includes('懂球帝') ||
    url.toLowerCase().includes('dongqiudi') ||
    title.includes('懂球帝')
  ) {
    return true
  }
  return false
}

/** 1. 直连抓取主队虎扑专区最新热帖与流言板 */
async function fetchHupuTeamZone(
  teamId: string,
  teamName: string,
  limit = 22,
): Promise<TeamNewsItem[]> {
  const slug = HUPU_TEAM_ZONE_SLUGS[teamName]
  const url = slug
    ? `https://bbs.hupu.com/${slug}`
    : 'https://bbs.hupu.com/soccer'

  const res = await fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      Accept: 'text/html,application/xhtml+xml',
      'Accept-Language': 'zh-CN,zh;q=0.9',
    },
    signal: AbortSignal.timeout(5500),
  })
  if (!res.ok) return []

  const html = await res.text()
  const matches = [
    ...html.matchAll(
      /<a[^>]+href="(\/\d+\.html)"[^>]*>([^<]{6,90})<\/a>/g,
    ),
  ]

  const list: TeamNewsItem[] = []
  const seen = new Set<string>()
  const nowMs = Date.now()
  const sourceLabel = slug ? `虎扑 · ${teamName}专区` : '虎扑足球专区'

  for (const m of matches) {
    const path = m[1]
    const title = decodeXml(m[2])
    if (!title || title.length < 6 || seen.has(title)) continue
    if (/版规|水楼|置顶|申精|举报|广告|招新|专楼索引/.test(title)) continue
    if (isBlockedContent(title, sourceLabel, path)) continue
    // 无独立专区时，仅保留明确提到该队名的帖子
    if (!slug && !title.includes(teamName)) continue

    seen.add(title)
    const fullUrl = `https://bbs.hupu.com${path}`
    const publishedAt = new Date(
      nowMs - list.length * 4 * 60 * 1000,
    ).toISOString()
    const isRumor = title.includes('[流言板]')
    const summary = isRumor
      ? `${teamName}虎扑专区最新流言板资讯，点击可直达虎扑原帖查看全文与 JRs 亮评。`
      : `来自${sourceLabel}的最新球迷热议帖，点击下方可直达虎扑原帖参与讨论。`

    list.push({
      id: hashId('hupuzone', `${teamId}_${path}`),
      title,
      summary,
      body: [
        title,
        summary,
        `关联主队：${teamName}｜来源：${sourceLabel}｜同步时间：${new Date(publishedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}。`,
        '点击下方“阅读原报道”即可跳转虎扑专区原帖查看完整正文与回复。',
      ].join('\n\n'),
      source: sourceLabel,
      region: 'domestic',
      sourceUrl: fullUrl,
      mediaType: 'article',
      publishedAt,
      tag: isRumor ? '转会' : inferTag(title),
      relatedTeamIds: [teamId],
    })

    if (list.length >= limit) break
  }

  return list
}

/** 2. 必应新闻 RSS 聚合（注意不带 &mkt=zh-CN，避免必应返回网页 HTML） */
async function fetchBingTeamNews(
  teamId: string,
  teamName: string,
  query: string,
  limit = 14,
): Promise<TeamNewsItem[]> {
  const url = `https://www.bing.com/news/search?q=${encodeURIComponent(query)}&format=rss`
  const res = await fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    },
    signal: AbortSignal.timeout(5000),
  })
  if (!res.ok) return []

  const xml = await res.text()
  const items = xml.match(/<item\b[\s\S]*?<\/item>/gi) ?? []

  const list: TeamNewsItem[] = []
  for (const itemXml of items.slice(0, limit)) {
    const title = extractTag(itemXml, 'title')
    const link = extractTag(itemXml, 'link')
    const desc = extractTag(itemXml, 'description')
    const pubDate = extractTag(itemXml, 'pubDate')
    const source = extractTag(itemXml, 'news:Source') || '中文体育资讯'
    if (!title || isBlockedContent(title, source, link)) {
      continue
    }

    const parsedMs = pubDate ? new Date(pubDate).getTime() : Number.NaN
    const maxAgeMs = 30 * 24 * 60 * 60 * 1000
    if (Number.isNaN(parsedMs) || Date.now() - parsedMs > maxAgeMs) {
      continue
    }
    const publishedAt = new Date(Math.min(parsedMs, Date.now())).toISOString()
    const summary = desc.slice(0, 180) || title

    list.push({
      id: hashId('teamnews', `${teamId}_${link || title}`),
      title,
      summary,
      body: [
        summary,
        `关联主队：${teamName}｜来源：${source}｜发布时间：${new Date(publishedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}。`,
        '点击下方“阅读原报道”可查看完整全文。',
      ].join('\n\n'),
      source,
      region: 'domestic',
      sourceUrl: link || undefined,
      mediaType: 'article',
      publishedAt,
      tag: inferTag(`${title} ${summary}`),
      relatedTeamIds: [teamId],
    })
  }
  return list
}

export async function onRequestGet(context: CfContext): Promise<Response> {
  const reqUrl = new URL(context.request.url)
  const force = reqUrl.searchParams.get('force') === '1'
  const rawTeams = (reqUrl.searchParams.get('teams') || '')
    .split(',')
    .map((part) => {
      const [id, name] = part.split('::')
      return { id: (id || '').trim(), name: (name || '').trim() }
    })
    .filter((t) => t.id && t.name)
    .slice(0, 5)

  if (rawTeams.length === 0) {
    return Response.json({ articles: [] })
  }

  // 每支主队并行 3 路抓取（最多 5 队 = 15 子请求，远低于 Cloudflare 50 次上限）
  const tasks = rawTeams.flatMap((t) => [
    fetchHupuTeamZone(t.id, t.name, 22),
    fetchBingTeamNews(t.id, t.name, `${t.name} 足球`, 14),
    fetchBingTeamNews(t.id, t.name, `${t.name} 虎扑 OR 直播吧`, 10),
  ])

  const results = await Promise.allSettled(tasks)

  const seen = new Set<string>()
  const merged: TeamNewsItem[] = []
  for (const r of results) {
    if (r.status !== 'fulfilled') continue
    for (const a of r.value) {
      const key = a.title.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      merged.push(a)
    }
  }

  merged.sort(
    (a, b) =>
      new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime(),
  )

  return Response.json(
    { articles: merged.slice(0, 60) },
    {
      headers: {
        'Cache-Control': force
          ? 'no-store'
          : 'public, max-age=600, s-maxage=600',
      },
    },
  )
}
