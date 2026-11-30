/**
 * 动态主队专属中文足球新闻接口（Cloudflare Pages Function）
 * 根据用户当前关注的任意主队名称实时拉取中文足球报道，保证“关注”页永不空白且不写死任何球队
 */

interface CfContext {
  request: Request
}

function decodeXml(str: string): string {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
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
  if (/转会|签约|官宣|租借|报价|续约|买断|加盟|离队/.test(text)) return '转会'
  if (/数据|统计|排名|积分榜|身价|纪录|评分|射手榜/.test(text)) return '数据'
  if (/深度|战术|复盘|解析|评论|专访|揭秘/.test(text)) return '深度'
  return '赛事'
}

async function fetchBingTeamNews(teamId: string, teamName: string) {
  const query = `${teamName} 足球`
  const url = `https://www.bing.com/news/search?q=${encodeURIComponent(query)}&format=rss&mkt=zh-CN`
  const res = await fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
    },
    signal: AbortSignal.timeout(5000),
  })
  if (!res.ok) return []

  const xml = await res.text()
  const items = xml.match(/<item\b[\s\S]*?<\/item>/gi) ?? []

  return items
    .slice(0, 12)
    .map((itemXml) => {
      const title = extractTag(itemXml, 'title')
      const link = extractTag(itemXml, 'link')
      const desc = extractTag(itemXml, 'description')
      const pubDate = extractTag(itemXml, 'pubDate')
      const source = extractTag(itemXml, 'news:Source') || '中文体育资讯'
      if (!title || /双色球|彩票|篮球|NBA|CBA|高尔夫|网球|橄榄球/.test(title)) {
        return null
      }
      // 过滤懂球帝来源
      if (source.includes('懂球帝') || link.includes('dongqiudi')) {
        return null
      }

      const parsedMs = pubDate ? new Date(pubDate).getTime() : Date.now()
      const publishedAt = Number.isNaN(parsedMs)
        ? new Date().toISOString()
        : new Date(Math.min(parsedMs, Date.now())).toISOString()
      const summary = desc.slice(0, 180) || title

      return {
        id: hashId('teamnews', `${teamId}_${link || title}`),
        title,
        summary,
        body: [
          summary,
          `关联主队：${teamName}｜来源：${source}｜发布时间：${new Date(publishedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}。`,
          '点击下方“阅读原报道”可查看完整全文。',
        ].join('\n\n'),
        source,
        region: 'domestic' as const,
        sourceUrl: link || undefined,
        mediaType: 'article' as const,
        publishedAt,
        tag: inferTag(`${title} ${summary}`),
        relatedTeamIds: [teamId],
      }
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
}

export async function onRequestGet(context: CfContext): Promise<Response> {
  const reqUrl = new URL(context.request.url)
  const rawTeams = (reqUrl.searchParams.get('teams') || '')
    .split(',')
    .map((part) => {
      const [id, name] = part.split('::')
      return { id: (id || '').trim(), name: (name || '').trim() }
    })
    .filter((t) => t.id && t.name)
    .slice(0, 6)

  if (rawTeams.length === 0) {
    return Response.json({ articles: [] })
  }

  const results = await Promise.allSettled(
    rawTeams.map((t) => fetchBingTeamNews(t.id, t.name)),
  )

  const seen = new Set<string>()
  const merged = []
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
    { articles: merged.slice(0, 40) },
    {
      headers: {
        'Cache-Control': 'public, max-age=900, s-maxage=900',
      },
    },
  )
}
