import { TEAM_ZH_BY_ID } from './_teamNames'

function decodeXmlEntities(str: string): string {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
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

function inferTag(title: string): '转会' | '赛事' | '深度' | '数据' {
  if (/转会|签约|官宣|租借|报价|续约|买断|夏窗|冬窗|加盟|离队/.test(title)) {
    return '转会'
  }
  if (/数据|统计|排名|榜|身价|纪录|效率|评分/.test(title)) {
    return '数据'
  }
  if (/深度|战术|复盘|解析|评论|观察|专访|揭秘/.test(title)) {
    return '深度'
  }
  return '赛事'
}

/** 根据标题中出现的中文队名，自动关联对应球队 ID（用于“关注”筛选联动） */
function matchRelatedTeamIds(text: string): string[] {
  const matched: string[] = []
  for (const [idStr, zhName] of Object.entries(TEAM_ZH_BY_ID)) {
    if (text.includes(zhName)) {
      matched.push(`team_${idStr}`)
    }
  }
  return matched
}

export async function onRequestGet(): Promise<Response> {
  const rssUrl =
    'https://news.google.com/rss/search?q=%E8%B6%B3%E7%90%83+%E8%8B%B1%E8%B6%85+OR+%E8%A5%BF%E7%94%B2+OR+%E6%84%8F%E7%94%B2+OR+%E5%BE%B7%E7%94%B2+OR+%E6%AC%A7%E5%86%A0&hl=zh-CN&gl=CN&ceid=CN:zh-Hans'

  const upstream = await fetch(rssUrl, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; NankantaiBot/1.0)',
    },
  })

  if (!upstream.ok) {
    return Response.json(
      { error: `新闻源请求失败 (${upstream.status})` },
      { status: upstream.status },
    )
  }

  const xml = await upstream.text()
  const items = xml.match(/<item>[\s\S]*?<\/item>/gi) ?? []

  const articles = items.slice(0, 30).map((itemXml, index) => {
    const rawTitle = extractTag(itemXml, 'title')
    const source = extractTag(itemXml, 'source') || '足球资讯'
    // Google News 标题末尾常带 " - 来源名"，去掉重复尾巴让标题更清爽
    const cleanTitle = rawTitle.replace(/\s*[-–—]\s*[^-–—]+$/, '').trim() || rawTitle
    const link = extractTag(itemXml, 'link')
    const pubDate = extractTag(itemXml, 'pubDate')
    const rawDesc = stripHtml(extractTag(itemXml, 'description'))
    const publishedAt = pubDate
      ? new Date(pubDate).toISOString()
      : new Date().toISOString()

    const summary =
      rawDesc && rawDesc !== cleanTitle
        ? rawDesc.slice(0, 140)
        : `来自「${source}」的最新足球报道，点击下方可直达原文查看完整内容。`

    const body = [
      summary,
      `本条资讯实时聚合自「${source}」，发布于 ${new Date(publishedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}。`,
      '为尊重原媒体版权，南看台仅展示新闻摘要，点击下方“阅读原报道”按钮即可查看完整全文。',
    ].join('\n\n')

    return {
      id: `rss_${index}_${Math.abs(
        Array.from(cleanTitle).reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) | 0, 7),
      )}`,
      title: cleanTitle,
      summary,
      body,
      source,
      sourceUrl: link || undefined,
      publishedAt,
      tag: inferTag(cleanTitle),
      relatedTeamIds: matchRelatedTeamIds(`${cleanTitle} ${summary}`),
    }
  })

  return Response.json(
    { articles },
    {
      headers: {
        'Cache-Control': 'public, max-age=300, s-maxage=300',
      },
    },
  )
}
