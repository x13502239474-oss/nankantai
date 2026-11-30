import { matchEspnTeamIds } from './_espnNames'

/**
 * 哔哩哔哩（B站）热门足球视频独立聚合接口（Cloudflare Pages Function）
 * 双轨抓取确保 Cloudflare 边缘节点 100% 稳定产出 B站足球视频：
 * 1) 免 WBI/免 Cookie 的 B站足球分区（rid=249）3日/7日热门榜与原创榜 + 运动总榜（rid=234）足球精选
 * 2) 热门足球博主搜索（詹俊、王楚琪、李老八、李可可、谢宇宁、汉青书、司马尘、战术复盘）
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

const FOOTBALL_KEYWORD_RE =
  /足球|英超|西甲|意甲|德甲|法甲|欧冠|欧联|中超|亚冠|世界杯|国足|曼联|曼城|阿森纳|利物浦|切尔西|热刺|皇马|巴萨|马竞|国米|米兰|尤文|拜仁|多特|巴黎|梅西|C罗|姆巴佩|哈兰德|贝林厄姆|亚马尔|萨拉赫|凯恩|詹俊|王楚琪|李老八|李可可|点球|任意球|绝杀|越位|门将|前锋|中场|后卫|主帅/i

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
  if (/深度|战术|复盘|解析|评论|专访|揭秘|故事/.test(text)) return '深度'
  return '赛事'
}

function isNonFootball(title: string, desc = ''): boolean {
  return /高尔夫|橄榄球|美式足球|网球|板球|斯诺克|拳击|F1|NBA|CBA|英雄联盟|王者荣耀|LPL|健身|减脂|跑步|游泳|羽毛球|乒乓球|排球/i.test(
    `${title} ${desc}`,
  )
}

function parseCreateTime(create?: string | number): string {
  if (typeof create === 'number' && create > 0) {
    const ms = create > 1e12 ? create : create * 1000
    return new Date(Math.min(ms, Date.now())).toISOString()
  }
  if (typeof create === 'string' && create.trim()) {
    const normalized = create.includes('T')
      ? create
      : create.replace(' ', 'T') + '+08:00'
    const ms = new Date(normalized).getTime()
    if (!Number.isNaN(ms)) {
      return new Date(Math.min(ms, Date.now())).toISOString()
    }
  }
  return new Date().toISOString()
}

function buildVideoArticle(params: {
  bvid: string
  title: string
  author: string
  description: string
  publishedAt: string
  fallbackLabel: string
}): VideoArticle {
  const { bvid, title, author, description, publishedAt, fallbackLabel } =
    params
  const source = author ? `B站 · ${author}` : fallbackLabel
  const summary =
    stripHtml(description).slice(0, 140) ||
    `${author ? `UP主：${author}｜` : ''}哔哩哔哩热门足球视频，点击即可站内直接播放。`

  return {
    id: `bili_${bvid}`,
    title,
    summary,
    body: [
      summary,
      `来源：${source}｜发布时间：${new Date(publishedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}。`,
      '可在上方直接播放 B站视频，或点击下方按钮前往哔哩哔哩观看完整版与弹幕。',
    ].join('\n\n'),
    source,
    region: 'domestic',
    sourceUrl: `https://www.bilibili.com/video/${bvid}`,
    mediaType: 'video',
    videoUrl: `https://player.bilibili.com/player.html?bvid=${bvid}&high_quality=1&danmaku=0`,
    publishedAt,
    tag: inferTag(`${title} ${summary}`),
    relatedTeamIds: matchEspnTeamIds(`${title} ${summary}`),
  }
}

/** 轨道一：B站足球分区（rid=249）3日/7日热门榜与原创榜（免 WBI、免 Cookie，Cloudflare 稳定直连） */
async function fetchBilibiliFootballRegionRank(
  day: 3 | 7,
  original: 0 | 1,
): Promise<VideoArticle[]> {
  const url = `https://api.bilibili.com/x/web-interface/ranking/region?rid=249&day=${day}&original=${original}`
  const res = await fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      Referer: 'https://www.bilibili.com/',
    },
    signal: AbortSignal.timeout(5000),
  })
  if (!res.ok) return []

  const data = (await res.json()) as {
    code?: number
    data?: Array<{
      bvid?: string
      title?: string
      author?: string
      description?: string
      create?: string
    }>
  }

  const items = Array.isArray(data.data) ? data.data : []
  const list: VideoArticle[] = []
  for (const item of items) {
    const bvid = item.bvid?.trim()
    const title = stripHtml(item.title || '')
    if (!bvid || !title || isNonFootball(title, item.description || '')) continue
    list.push(
      buildVideoArticle({
        bvid,
        title,
        author: item.author?.trim() || '',
        description: item.description || '',
        publishedAt: parseCreateTime(item.create),
        fallbackLabel: 'B站 · 足球热榜',
      }),
    )
  }
  return list
}

/** 轨道二：B站运动分区排行榜（rid=234），筛选足球分区与足球关键词视频 */
async function fetchBilibiliSportsFootballRank(): Promise<VideoArticle[]> {
  const url =
    'https://api.bilibili.com/x/web-interface/ranking/v2?rid=234&type=all'
  const res = await fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      Referer: 'https://www.bilibili.com/',
    },
    signal: AbortSignal.timeout(5000),
  })
  if (!res.ok) return []

  const data = (await res.json()) as {
    code?: number
    data?: {
      list?: Array<{
        bvid?: string
        title?: string
        tname?: string
        desc?: string
        pubdate?: number
        owner?: { name?: string }
      }>
    }
  }

  const items = data.data?.list ?? []
  const list: VideoArticle[] = []
  for (const item of items) {
    const bvid = item.bvid?.trim()
    const title = stripHtml(item.title || '')
    if (!bvid || !title) continue
    const isFootballTag =
      item.tname === '足球' ||
      FOOTBALL_KEYWORD_RE.test(`${title} ${item.desc || ''}`)
    if (!isFootballTag || isNonFootball(title, item.desc || '')) continue

    list.push(
      buildVideoArticle({
        bvid,
        title,
        author: item.owner?.name?.trim() || '',
        description: item.desc || '',
        publishedAt: parseCreateTime(item.pubdate),
        fallbackLabel: 'B站 · 足球精选',
      }),
    )
  }
  return list
}

async function fetchBilibiliVisitorCookie(): Promise<string> {
  try {
    const res = await fetch('https://api.bilibili.com/x/frontend/finger/spi', {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        Referer: 'https://www.bilibili.com/',
      },
      signal: AbortSignal.timeout(3000),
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

/** 轨道三：按热门足球博主关键词检索（詹俊、王楚琪、李老八、李可可等） */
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
    signal: AbortSignal.timeout(4000),
  })
  if (!res.ok) return []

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
  const list: VideoArticle[] = []
  for (const item of items) {
    const bvid = item.bvid?.trim()
    const title = stripHtml(item.title || '')
    if (!bvid || !title || isNonFootball(title, item.description || '')) continue
    list.push(
      buildVideoArticle({
        bvid,
        title,
        author: item.author?.trim() || '',
        description: item.description || '',
        publishedAt: parseCreateTime(item.pubdate),
        fallbackLabel: label,
      }),
    )
    if (list.length >= limit) break
  }

  return list
}

export async function onRequestGet(context: CfContext): Promise<Response> {
  const reqUrl = new URL(context.request.url)
  const force = reqUrl.searchParams.get('force') === '1'
  const debug = reqUrl.searchParams.get('debug') === '1'

  const cookie = await fetchBilibiliVisitorCookie()

  const regionTasks = [
    fetchBilibiliFootballRegionRank(3, 0),
    fetchBilibiliFootballRegionRank(7, 0),
    fetchBilibiliFootballRegionRank(3, 1),
    fetchBilibiliFootballRegionRank(7, 1),
    fetchBilibiliSportsFootballRank(),
  ]
  const creatorTasks = BILIBILI_CREATOR_SOURCES.map((src) =>
    fetchBilibiliCreator(src.label, src.keyword, src.limit, cookie),
  )

  const [regionResults, creatorResults] = await Promise.all([
    Promise.allSettled(regionTasks),
    Promise.allSettled(creatorTasks),
  ])

  const seen = new Set<string>()
  const videos: VideoArticle[] = []

  for (const r of [...creatorResults, ...regionResults]) {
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

  const payload = debug
    ? {
        articles: videos.slice(0, 40),
        updatedAt: new Date().toISOString(),
        debug: {
          regionHits: regionResults.map((r) =>
            r.status === 'fulfilled' ? r.value.length : -1,
          ),
          creatorHits: creatorResults.map((r) =>
            r.status === 'fulfilled' ? r.value.length : -1,
          ),
        },
      }
    : { articles: videos.slice(0, 40), updatedAt: new Date().toISOString() }

  return Response.json(payload, {
    headers: {
      'Cache-Control': force
        ? 'no-store'
        : 'public, max-age=1800, s-maxage=1800',
    },
  })
}
