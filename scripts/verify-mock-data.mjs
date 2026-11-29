import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * 假数据一致性校验脚本（T3 验收用）
 * 检查：JSON 可读取、所有引用 ID 存在、积分榜公式与排序、比赛进球事件与比分一致、数据量达标
 */
function readJson(relativePath) {
  const fullPath = resolve(process.cwd(), relativePath)
  return JSON.parse(readFileSync(fullPath, 'utf-8'))
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(`校验失败：${message}`)
  }
}

const leagues = readJson('src/mock/leagues.json')
const teams = readJson('src/mock/teams.json')
const matches = readJson('src/mock/matches.json')
const articles = readJson('src/mock/articles.json')
const standings = readJson('src/mock/standings.json')

const leagueIds = new Set(leagues.map((l) => l.id))
const teamMap = new Map(teams.map((t) => [t.id, t]))

// 1. 联赛与球队数量检查
assert(leagues.length === 2, '应有 2 个联赛（英超、西甲）')
for (const league of leagues) {
  const leagueTeams = teams.filter((t) => t.leagueId === league.id)
  assert(leagueTeams.length === 8, `${league.name} 应有 8 支球队，当前 ${leagueTeams.length}`)
}
for (const team of teams) {
  assert(leagueIds.has(team.leagueId), `球队 ${team.id} 引用了不存在的 leagueId=${team.leagueId}`)
}

// 2. 比赛数据量、状态、引用与进球事件一致性检查
for (const league of leagues) {
  const leagueMatches = matches.filter((m) => m.leagueId === league.id)
  assert(leagueMatches.length >= 10, `${league.name} 至少需要 10 场比赛，当前 ${leagueMatches.length}`)
  const statuses = new Set(leagueMatches.map((m) => m.status))
  assert(
    statuses.has('finished') && statuses.has('live') && statuses.has('scheduled'),
    `${league.name} 必须覆盖 finished / live / scheduled 三种状态`,
  )
  const richFinished = leagueMatches.filter((m) => m.status === 'finished' && m.events.length >= 3)
  assert(richFinished.length >= 3, `${league.name} 至少需 3 场已结束比赛带 3 条以上事件`)
}

const todayMatches = matches.filter((m) => m.kickoff.startsWith('2026-11-30'))
assert(todayMatches.length >= 3, `当天至少 3 场比赛，当前 ${todayMatches.length}`)
assert(
  todayMatches.some((m) => m.status === 'live'),
  '当天至少包含 1 场 live 比赛',
)

for (const match of matches) {
  assert(leagueIds.has(match.leagueId), `比赛 ${match.id} 的 leagueId 不存在`)
  assert(teamMap.has(match.homeTeamId), `比赛 ${match.id} 的 homeTeamId 不存在`)
  assert(teamMap.has(match.awayTeamId), `比赛 ${match.id} 的 awayTeamId 不存在`)
  assert(match.homeTeamId !== match.awayTeamId, `比赛 ${match.id} 主客队不能相同`)

  for (const event of match.events) {
    assert(
      event.teamId === match.homeTeamId || event.teamId === match.awayTeamId,
      `比赛 ${match.id} 事件的 teamId=${event.teamId} 不是参赛球队`,
    )
  }

  if (match.status === 'scheduled') {
    assert(match.homeScore === null && match.awayScore === null, `未开始比赛 ${match.id} 比分必须为 null`)
    assert(match.events.length === 0, `未开始比赛 ${match.id} 事件必须为空数组`)
  } else if (match.status === 'finished') {
    const homeGoals = match.events.filter(
      (e) => e.type === 'goal' && e.teamId === match.homeTeamId,
    ).length
    const awayGoals = match.events.filter(
      (e) => e.type === 'goal' && e.teamId === match.awayTeamId,
    ).length
    assert(
      homeGoals === match.homeScore && awayGoals === match.awayScore,
      `已结束比赛 ${match.id} 进球事件(${homeGoals}-${awayGoals})与比分(${match.homeScore}-${match.awayScore})不一致`,
    )
  }
}

// 3. 资讯数据检查
assert(articles.length >= 20, `至少需要 20 篇资讯，当前 ${articles.length}`)
const requiredTags = ['转会', '赛事', '深度', '数据']
const articleTags = new Set(articles.map((a) => a.tag))
for (const tag of requiredTags) {
  assert(articleTags.has(tag), `资讯缺少标签：${tag}`)
}
for (const article of articles) {
  assert(article.source === '示例数据', `资讯 ${article.id} 的 source 必须为"示例数据"`)
  const paragraphs = article.body.split(/\n+/).filter(Boolean)
  assert(paragraphs.length >= 3 && paragraphs.length <= 6, `资讯 ${article.id} 正文应为 3-6 段`)
  for (const teamId of article.relatedTeamIds) {
    assert(teamMap.has(teamId), `资讯 ${article.id} 引用了不存在的球队 ${teamId}`)
  }
}

// 4. 积分榜公式、排序与排名连续性检查
assert(standings.length === leagues.length, '每个联赛必须有一张完整积分榜')
for (const table of standings) {
  assert(leagueIds.has(table.leagueId), `积分榜引用了不存在的 leagueId=${table.leagueId}`)
  assert(table.rows.length === 8, `积分榜 ${table.leagueId} 应有 8 支球队`)
  for (let i = 0; i < table.rows.length; i += 1) {
    const row = table.rows[i]
    const team = teamMap.get(row.teamId)
    assert(team && team.leagueId === table.leagueId, `积分榜 ${table.leagueId} 球队 ${row.teamId} 不属于该联赛`)
    assert(row.rank === i + 1, `积分榜 ${table.leagueId} 排名不连续：期望 ${i + 1} 实际 ${row.rank}`)
    assert(
      row.played === row.won + row.drawn + row.lost,
      `积分榜 ${row.teamId} played != won + drawn + lost`,
    )
    assert(
      row.points === row.won * 3 + row.drawn,
      `积分榜 ${row.teamId} points != 3*won + drawn`,
    )
    if (i > 0) {
      assert(
        table.rows[i - 1].points >= row.points,
        `积分榜 ${table.leagueId} 未按积分从高到低排序`,
      )
    }
  }
}

console.log('✅ 所有假数据校验通过！')
console.log(
  `   联赛 ${leagues.length} 个 | 球队 ${teams.length} 支 | 比赛 ${matches.length} 场（今日 ${todayMatches.length} 场）| 资讯 ${articles.length} 篇 | 积分榜 ${standings.length} 张`,
)
