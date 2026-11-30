import { writeFileSync } from 'node:fs'

/**
 * 定时抓取哔哩哔哩（B站）热门足球博主 + 足球分区热榜视频
 * 运行环境：GitHub Actions / 本机（非 Cloudflare 机房 IP，避免 B站风控）
 * 输出：bili-videos.json（推送至独立分支 bili-data，供 /api/videos 秒级读取）
 */

const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'

const BILIBILI_CREATOR_SOURCES = [
  { label: 'B站 · 詹俊', keyword: '詹俊 足球', limit: 6 },
  { label: 'B站 · 王楚琪', keyword: '王楚琪 足球', limit: 6 },
  { label: 'B站 · 李老八', keyword: '李老八 足球', limit: 5 },
  { label: 'B站 · 李可可', keyword: '李可可 足球', limit: 5 },
  { label: 'B站 · 谢宇宁', keyword: '谢宇宁 足球', limit: 5 },
  { label: 'B站 · 汉青书', keyword: '汉青书 足球', limit: 5 },
  { label: 'B站 · 司马尘', keyword: '司马尘 足球', limit: 5 },
  { label: 'B站 · 足球战术复盘', keyword: '英超 欧冠 战术复盘', limit: 6 },
]

function stripHtml(html = '') {
  return String(html)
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

function inferTag(text) {
  if (/转会|签约|官宣|租借|报价|续约|加盟|离队/.test(text)) return '转会'
  if (/数据|统计|排名|积分榜|身价|纪录|射手榜|助攻榜/.test(text)) return '数据'
  if (/深度|战术|复盘|解析|评论|专访|揭秘|故事/.test(text)) return '深度'
  return '赛事'
}

function isNonFootball(title, desc = '') {
  return /高尔夫|橄榄球|美式足球|网球|板球|斯诺克|拳击|F1|NBA|CBA|英雄联盟|王者荣耀|LPL|健身|减脂|跑步|游泳|羽毛球|乒乓球|排球/i.test(
    `${title} ${desc}`,
  )
}

function parseCreateTime(create) {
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

function buildItem({ bvid, title, author, description, publishedAt, fallbackLabel }) {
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
    relatedTeamIds: [],
  }
}

async function fetchCookie() {
  try {
    const res = await fetch('https://api.bilibili.com/x/frontend/finger/spi', {
      headers: { 'User-Agent': UA, Referer: 'https://www.bilibili.com/' },
      signal: AbortSignal.timeout(5000),
    })
    const j = await res.json()
    const b3 = j?.data?.b_3
    const b4 = j?.data?.b_4
    if (b3 && b4) return `buvid3=${b3}; buvid4=${b4}`
    return b3 ? `buvid3=${b3}` : ''
  } catch {
    return ''
  }
}

async function fetchCreator(src, cookie) {
  const url = `https://api.bilibili.com/x/web-interface/search/type?search_type=video&keyword=${encodeURIComponent(src.keyword)}&order=pubdate&page=1&page_size=${src.limit + 4}`
  const res = await fetch(url, {
    headers: {
      'User-Agent': UA,
      Referer: 'https://www.bilibili.com/',
      ...(cookie ? { Cookie: cookie } : {}),
    },
    signal: AbortSignal.timeout(8000),
  })
  if (!res.ok) return []
  const j = await res.json()
  const items = j?.data?.result ?? []
  const out = []
  const now = Date.now()
  for (const item of items) {
    const bvid = item.bvid?.trim()
    const title = stripHtml(item.title || '')
    if (!bvid || !title || isNonFootball(title, item.description || '')) continue
    const publishedAt = parseCreateTime(item.pubdate)
    if (now - new Date(publishedAt).getTime() > MAX_AGE_MS) continue
    out.push(
      buildItem({
        bvid,
        title,
        author: item.author?.trim() || '',
        description: item.description || '',
        publishedAt,
        fallbackLabel: src.label,
      }),
    )
    if (out.length >= src.limit) break
  }
  return out
}

async function fetchFootballRank(day, original) {
  const url = `https://api.bilibili.com/x/web-interface/ranking/region?rid=249&day=${day}&original=${original}`
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Referer: 'https://www.bilibili.com/' },
    signal: AbortSignal.timeout(8000),
  })
  if (!res.ok) return []
  const j = await res.json()
  const items = Array.isArray(j?.data) ? j.data : []
  const out = []
  for (const item of items) {
    const bvid = item.bvid?.trim()
    const title = stripHtml(item.title || '')
    if (!bvid || !title || isNonFootball(title, item.description || '')) continue
    out.push(
      buildItem({
        bvid,
        title,
        author: item.author?.trim() || '',
        description: item.description || '',
        publishedAt: parseCreateTime(item.create),
        fallbackLabel: 'B站 · 足球热榜',
      }),
    )
  }
  return out
}

async function main() {
  const cookie = await fetchCookie()
  const tasks = [
    ...BILIBILI_CREATOR_SOURCES.map((src) => fetchCreator(src, cookie)),
    fetchFootballRank(3, 0),
    fetchFootballRank(7, 0),
    fetchFootballRank(7, 1),
  ]

  const results = await Promise.allSettled(tasks)
  const seen = new Set()
  const videos = []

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

  const outPath = process.argv[2] || 'bili-videos.json'
  const payload = {
    updatedAt: new Date().toISOString(),
    articles: videos.slice(0, 48),
  }
  writeFileSync(outPath, JSON.stringify(payload, null, 2), 'utf8')
  console.log(`Synced ${payload.articles.length} Bilibili football videos -> ${outPath}`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
