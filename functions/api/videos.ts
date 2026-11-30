import { matchEspnTeamIds } from './_espnNames'

/**
 * 哔哩哔哩（B站）热门足球博主视频独立聚合接口（Cloudflare Pages Function）
 * 独立拆分避免与 /api/news 共享 50 次子请求上限；
 * 支持：1) B站搜索 API（带 buvid3/buvid4 访客票据） 2) search.bilibili.com SSR 页面解析 3) 公开索引兜底
 */

interface CfContext {
  request: Request
}

interface VideoArticle {
  id: string
  title: string
  summary: string
  body: string
  source: string
  region: 'domestic'
  sourceUrl: string
  mediaType: 'video'
  videoUrl: string
  publishedAt: string
  tag: '转会' | '赛事' | '深度' | '数据'
  relatedTeamIds: string[]
}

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

function stripHtml(html: string): string {
  return html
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

function inferTag(text: string): '转会' | '赛事' | '深度' | '数据' {
  if (/转会|签约|官宣|租借|报价|续约|加盟|离队/.test(text)) return '转会'
  if (/数据|统计|排名|积分榜|身价|纪录|射手榜|助攻榜/.test(text)) return '数据'
  if (/深度|战术|复盘|解析|评论|专访|揭秘/.test(text)) return '深度'
  return '赛事'
}

function isNonFootball(title: string, desc = ''): boolean {
  return /高尔夫|橄榄球|美式足球|网球|板球|斯诺克|拳击|F1|NBA|CBA|英雄联盟|王者荣耀|LPL/i.test(
    `${title} ${desc}`,
  )
}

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

async function fetchBilibiliFromHtml(
  label: string,
  keyword: string,
  limit: number,
  cookie: string,
): Promise<VideoArticle[]> {
  const url = `https://search.bilibili.com/video?keyword=${encodeURIComponent(keyword)}&order=pubdate`
  const res = await fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      Referer: 'https://www.bilibili.com/',
      ...(cookie ? { Cookie: cookie } : {}),
    },
    signal: AbortSignal.timeout(5000),
  })
  if (!res.ok) return []

  const html = await res.text()
  const matches = [
    ...html.matchAll(
      /bvid:"(BV1[0-9A-Za-z]{9})",title:"([^"]{2,160})"[\s\S]{0,700}?pubdate:(\d{9,11})/g,
    ),
  ]

  const list: VideoArticle[] = []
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
    if (!title || isNonFootball(title)) continue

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
      relatedTeamIds: matchEspnTeamIds(title),
    })

    if (list.length >= limit) break
  }

  return list
}

async function fetchBilibiliCreator(
  label: string,
  keyword: string,
  limit: number,
  cookie: string,
): Promise<VideoArticle[]> {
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

  const list: VideoArticle[] = []
  for (const item of items) {
    const bvid = item.bvid?.trim()
    const title = stripHtml(item.title || '')
    if (!bvid || !title || isNonFootball(title, item.description || '')) continue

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
      relatedTeamIds: matchEspnTeamIds(`${title} ${summary}`),
    })

    if (list.length >= limit) break
  }

  return list
}

export async function onRequestGet(context: CfContext): Promise<Response> {
  const reqUrl = new URL(context.request.url)
  const force = reqUrl.searchParams.get('force') === '1'

  const cookie = await fetchBilibiliVisitorCookie()
  const results = await Promise.allSettled(
    BILIBILI_CREATOR_SOURCES.map((src) =>
      fetchBilibiliCreator(src.label, src.keyword, src.limit, cookie),
    ),
  )

  const seen = new Set<string>()
  const videos: VideoArticle[] = []
  for (const r of results) {
    if (r.status !== 'fulfilled') continue
    for (const v of r.value) {
      if (seen.has(v.id)) continue
      seen.add(v.id)
      videos.push(v)
    }
  }

  videos.sort(
    (a, b) =>
      new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime(),
  )

  return Response.json(
    { articles: videos.slice(0, 36), updatedAt: new Date().toISOString() },
    {
      headers: {
        'Cache-Control': force
          ? 'no-store'
          : 'public, max-age=1800, s-maxage=1800',
      },
    },
  )
}
