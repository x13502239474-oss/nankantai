import { matchEspnTeamIds } from './_espnNames'

/**
 * 哔哩哔哩（B站）热门足球视频聚合接口（Cloudflare Pages Function）
 * 优先从独立定时同步分支 bili-data 读取最新 30 天内 B站热门足球博主与足球区热榜视频
 * （彻底绕开 B站对 Cloudflare 机房 IP 的风控拦截），并自动匹配球队 ID。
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

const SYNCED_BILI_JSON_URL =
  'https://raw.githubusercontent.com/x13502239474-oss/nankantai/bili-data/bili-videos.json'
const MAX_VIDEO_AGE_MS = 35 * 24 * 60 * 60 * 1000

export async function onRequestGet(context: CfContext): Promise<Response> {
  const reqUrl = new URL(context.request.url)
  const force = reqUrl.searchParams.get('force') === '1'

  try {
    const fetchUrl = force
      ? `${SYNCED_BILI_JSON_URL}?t=${Date.now()}`
      : SYNCED_BILI_JSON_URL
    const res = await fetch(fetchUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; Nankantai/1.0)',
      },
      signal: AbortSignal.timeout(5500),
    })

    if (!res.ok) {
      return Response.json({ articles: [], updatedAt: new Date().toISOString() })
    }

    const data = (await res.json()) as {
      updatedAt?: string
      articles?: VideoArticle[]
    }
    const now = Date.now()
    const articles = (data.articles ?? [])
      .filter((a) => {
        if (!a?.id || !a?.title || !a?.videoUrl) return false
        const ms = new Date(a.publishedAt).getTime()
        if (Number.isNaN(ms)) return true
        return now - ms <= MAX_VIDEO_AGE_MS
      })
      .map((a) => ({
        ...a,
        relatedTeamIds:
          a.relatedTeamIds && a.relatedTeamIds.length > 0
            ? a.relatedTeamIds
            : matchEspnTeamIds(`${a.title} ${a.summary}`),
      }))
      .slice(0, 48)

    return Response.json(
      {
        articles,
        updatedAt: data.updatedAt || new Date().toISOString(),
      },
      {
        headers: {
          'Cache-Control': force
            ? 'no-store'
            : 'public, max-age=1800, s-maxage=1800',
        },
      },
    )
  } catch {
    return Response.json({ articles: [], updatedAt: new Date().toISOString() })
  }
}
