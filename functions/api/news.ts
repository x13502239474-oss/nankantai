import { TEAM_ZH_BY_ID } from './_teamNames'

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

function inferTag(title: string): '转会' | '赛事' | '深度' | '数据' {
  if (/转会|签约|官宣|租借|报价|续约|买断|夏窗|冬窗|加盟|离队/.test(title)) {
    return '转会'
  }
  if (/数据|统计|排名|积分榜|身价|纪录|效率|评分|射手榜/.test(title)) {
    return '数据'
  }
  if (/深度|战术|复盘|解析|评论|观察|专访|揭秘|专栏/.test(title)) {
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

/** 将北京时间字符串或秒级时间戳安全转为 ISO 时间（置顶文章若时间超前则归为当前时间） */
function normalizePublishedAt(rawDate?: string, timestampSec?: number): string {
  const nowMs = Date.now()
  let ms = nowMs
  if (rawDate && /^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}$/.test(rawDate)) {
    const parsed = new Date(rawDate.replace(' ', 'T') + '+08:00').getTime()
    if (!Number.isNaN(parsed)) ms = parsed
  } else if (typeof timestampSec === 'number' && timestampSec > 0) {
    ms = timestampSec * 1000
  }
  // 置顶稿常使用未来年份排序，自动钳制到当前时间
  if (ms > nowMs) ms = nowMs
  return new Date(ms).toISOString()
}

/** 主数据源：懂球帝实时足球头条 */
async function fetchDongqiudiNews(): Promise<NewsArticle[]> {
  const res = await fetch('https://api.dongqiudi.com/app/tabs/web/1.json', {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Nankantai/1.0)' },
  })
  if (!res.ok) return []

  const data = (await res.json()) as {
    articles?: Array<{
      id: number
      title?: string
      description?: string
      published_at?: string
      sort_timestamp?: number
      share?: string
      url?: string
      is_video?: boolean
    }>
  }

  const list = data.articles ?? []
  return list
    .filter((item) => item.title && !item.is_video)
    .slice(0, 25)
    .map((item) => {
      const title = (item.title ?? '').trim()
      const desc = (item.description ?? '').trim()
      const publishedAt = normalizePublishedAt(
        item.published_at,
        item.sort_timestamp,
      )
      const sourceUrl = item.share || item.url || undefined
      const summary =
        desc ||
        `来自懂球帝的最新足球资讯报道，点击“阅读原报道”可查看完整正文与赛况。`

      const body = [
        summary,
        `本条资讯实时同步自足球媒体「懂球帝」，发布时间：${new Date(publishedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}。`,
        '点击下方“阅读原报道”按钮可直接跳转查看完整图文报道。',
      ].join('\n\n')

      return {
        id: `dqd_${item.id}`,
        title,
        summary,
        body,
        source: '懂球帝',
        sourceUrl,
        publishedAt,
        tag: inferTag(title),
        relatedTeamIds: matchRelatedTeamIds(`${title} ${desc}`),
      }
    })
}

/** 备用数据源：新浪体育国际足球实时滚动 */
async function fetchSinaFootballNews(): Promise<NewsArticle[]> {
  const res = await fetch(
    'https://feed.mix.sina.com.cn/api/roll/get?pageid=153&lid=2513&k=&num=25&page=1',
    {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Nankantai/1.0)' },
    },
  )
  if (!res.ok) return []

  const data = (await res.json()) as {
    result?: {
      data?: Array<{
        docid?: string
        title?: string
        intro?: string
        media_name?: string
        ctime?: string
        url?: string
      }>
    }
  }

  const list = data.result?.data ?? []
  return list
    .filter(
      (item) =>
        item.title &&
        item.media_name !== '新浪彩票' &&
        !/胜负彩|欧赔|足彩|竞彩/.test(item.title),
    )
    .slice(0, 25)
    .map((item, idx) => {
      const title = (item.title ?? '').trim()
      const cleanIntro = (item.intro ?? '')
        .replace(/<[^>]*>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
      const source = item.media_name || '新浪体育'
      const publishedAt = normalizePublishedAt(
        undefined,
        Number(item.ctime || 0),
      )
      const summary =
        cleanIntro.slice(0, 140) ||
        `来自「${source}」的最新足球报道，点击下方可阅读原文。`

      const body = [
        summary,
        `本条资讯实时同步自「${source}」，发布时间：${new Date(publishedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}。`,
        '点击下方“阅读原报道”按钮可直接查看完整全文。',
      ].join('\n\n')

      return {
        id: `sina_${idx}_${(item.docid || '').replace(/[^a-zA-Z0-9]/g, '')}`,
        title,
        summary,
        body,
        source,
        sourceUrl: item.url || undefined,
        publishedAt,
        tag: inferTag(title),
        relatedTeamIds: matchRelatedTeamIds(`${title} ${cleanIntro}`),
      }
    })
}

export async function onRequestGet(): Promise<Response> {
  try {
    let articles = await fetchDongqiudiNews()
    if (articles.length === 0) {
      articles = await fetchSinaFootballNews()
    }

    if (articles.length === 0) {
      return Response.json(
        { error: '暂未获取到实时足球新闻' },
        { status: 502 },
      )
    }

    return Response.json(
      { articles },
      {
        headers: {
          'Cache-Control': 'public, max-age=180, s-maxage=180',
        },
      },
    )
  } catch {
    return Response.json(
      { error: '新闻接口请求异常' },
      { status: 502 },
    )
  }
}
