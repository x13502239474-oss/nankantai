import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { StateMessage } from '../components/StateMessage'
import { TeamBadge } from '../components/TeamBadge'
import { useFollowedTeams } from '../hooks/useFollowedTeams'
import { footballDataService } from '../services'
import type { League, Match, Team } from '../types/football'
import {
  formatDateTabLabel,
  formatKickoffTime,
  getTodayDateKey,
} from '../utils/time'
import './MatchesPage.css'

type MatchScope = 'hot' | 'homeTeam' | 'all'

/** 热门俱乐部豪门（五大联赛豪门 + 中超/沙特/美职焦点） */
const HOT_CLUB_NAMES = new Set([
  '阿森纳',
  '曼城',
  '利物浦',
  '切尔西',
  '曼联',
  '热刺',
  '纽卡斯尔',
  '阿斯顿维拉',
  '皇家马德里',
  '巴塞罗那',
  '马德里竞技',
  '国际米兰',
  'AC米兰',
  '尤文图斯',
  '那不勒斯',
  '罗马',
  '亚特兰大',
  '拜仁慕尼黑',
  '多特蒙德',
  '勒沃库森',
  '莱比锡',
  '巴黎圣日耳曼',
  '马赛',
  '摩纳哥',
  '上海海港',
  '上海申花',
  '北京国安',
  '山东泰山',
  '成都蓉城',
  '利雅得胜利',
  '利雅得新月',
  '迈阿密国际',
])

/** 中国球队（含国足成年/U系列与中超/亚冠中资俱乐部） */
const CHINESE_CLUB_NAMES = new Set([
  '上海海港',
  '上海申花',
  '北京国安',
  '山东泰山',
  '成都蓉城',
  '浙江队',
  '天津津门虎',
  '河南队',
  '武汉三镇',
  '青岛海牛',
  '青岛西海岸',
  '深圳新鹏城',
  '大连英博',
  '云南玉昆',
  '重庆铜梁龙',
  '辽宁铁人',
  '长春亚泰',
  '梅州客家',
  '大埔',
  '杰志',
])

/** 热门板块直接入选的重点俱乐部大赛（欧冠 + 中超；亚冠和国家队/U系列改为仅放中国相关场次） */
const HOT_LEAGUE_IDS = new Set(['uefa.champions', 'chn.1'])

/** 五大联赛及沙特/美职热门俱乐部赛事 */
const CLUB_HOT_LEAGUE_IDS = new Set([
  'eng.1',
  'esp.1',
  'ita.1',
  'ger.1',
  'fra.1',
  'uefa.europa',
  'uefa.europa.conf',
  'ksa.1',
  'usa.1',
])

function isChineseRelatedTeam(name: string): boolean {
  if (!name) return false
  if (name.includes('中国')) return true
  return CHINESE_CLUB_NAMES.has(name)
}

function isHotClubName(name: string): boolean {
  if (!name) return false
  return HOT_CLUB_NAMES.has(name)
}

function addDays(dateKey: string, offsetDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d + offsetDays))
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`
}

function buildDateRange(anchorKey: string, startOffset: number, endOffset: number): string[] {
  const list: string[] = []
  for (let i = startOffset; i <= endOffset; i += 1) {
    list.push(addDays(anchorKey, i))
  }
  return list
}

/** 从主队上下一个月赛程中，精准挑选最贴近当前时间的“近三场”（例如刚结束 1 场 + 接下来 2 场） */
function pickNearestThreeMatches(list: Match[]): Match[] {
  if (list.length <= 3) return list
  const nowMs = Date.now()
  const sorted = [...list].sort(
    (a, b) => new Date(a.kickoff).getTime() - new Date(b.kickoff).getTime(),
  )
  const firstUpcomingIdx = sorted.findIndex(
    (m) => m.status !== 'finished' || new Date(m.kickoff).getTime() >= nowMs,
  )
  if (firstUpcomingIdx === -1) {
    // 全部已结束：取最近 3 场
    return sorted.slice(-3)
  }
  if (firstUpcomingIdx === 0) {
    // 全部未开始：取最近即将开踢的 3 场
    return sorted.slice(0, 3)
  }
  // 默认取刚结束的 1 场 + 接下来 2 场（如果后面不足 2 场则往前补齐 3 场）
  const start = Math.max(0, Math.min(firstUpcomingIdx - 1, sorted.length - 3))
  return sorted.slice(start, start + 3)
}

function formatMonthDayTime(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/)
  if (!m) return formatKickoffTime(iso)
  return `${m[2]}-${m[3]} 北京时间 ${m[4]}:${m[5]}`
}

const PULL_PAST_THRESHOLD = 58

/**
 * 比赛页（对标虎扑）：
 * - 默认定位「今天」并顺滑连续展示「今天 + 未来一周」比赛
 * - 顶部下拉或点“查看昨天及更早比赛”即可往上展开过去一周赛程
 * - 底部支持继续追加更远未来赛程，顶部日期条灵活支持前后多天与任意日历选日
 */
export function MatchesPage() {
  const navigate = useNavigate()
  const { followedTeamIds } = useFollowedTeams()
  const todayKey = useMemo(() => getTodayDateKey(), [])

  const initialCache = useMemo(
    () => footballDataService.peekCache?.() ?? null,
    [],
  )
  const [leagues, setLeagues] = useState<League[]>(
    () => initialCache?.leagues ?? [],
  )
  const [teams, setTeams] = useState<Team[]>(() => initialCache?.teams ?? [])
  const [matchesByDate, setMatchesByDate] = useState<Record<string, Match[]>>(
    () => initialCache?.matchesByDate ?? {},
  )
  /** 已加载到时间流里的连续日期范围（相对 anchorDate，默认 0..6 即今天+未来一周） */
  const [anchorDate, setAnchorDate] = useState<string>(todayKey)
  const [pastLoadedDays, setPastLoadedDays] = useState<number>(0)
  const [futureLoadedDays, setFutureLoadedDays] = useState<number>(6)
  const [activeDate, setActiveDate] = useState<string>(todayKey)

  const [selectedLeagueId, setSelectedLeagueId] = useState<string>('all')
  const [scope, setScope] = useState<MatchScope>('hot')
  const [searchText, setSearchText] = useState('')
  const [loadingInitial, setLoadingInitial] = useState(
    () => !initialCache?.matchesByDate[todayKey],
  )
  const [loadingPast, setLoadingPast] = useState(false)
  const [loadingFuture, setLoadingFuture] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // 主队比赛板块状态（上下一个月赛程 + 默认近三场）
  const [homeTeamMatches, setHomeTeamMatches] = useState<Match[]>([])
  const [homeTeamLoading, setHomeTeamLoading] = useState(false)
  const [homeTeamError, setHomeTeamError] = useState<string | null>(null)
  const [selectedHomeTeamId, setSelectedHomeTeamId] = useState<string>('all')
  const [homeRangeMode, setHomeRangeMode] = useState<'recent3' | 'month'>(
    'recent3',
  )

  // 顶部下拉加载过往赛程的手势状态
  const touchStartYRef = useRef<number | null>(null)
  const [pullPastPx, setPullPastPx] = useState(0)
  const dateStripRef = useRef<HTMLDivElement | null>(null)
  const loadedDatesRef = useRef<Set<string>>(new Set())

  /** 灵活日期条：以 anchorDate 为中心前后各 7 天（共 15 天） */
  const stripDateKeys = useMemo(
    () => buildDateRange(anchorDate, -7, 7),
    [anchorDate],
  )

  /** 当前时间流里展示的连续日期（从最老到最新） */
  const visibleDateKeys = useMemo(
    () => buildDateRange(anchorDate, -pastLoadedDays, futureLoadedDays),
    [anchorDate, pastLoadedDays, futureLoadedDays],
  )

  const fetchDatesBatch = useCallback(async (datesToLoad: string[]) => {
    const missing = datesToLoad.filter((dk) => !loadedDatesRef.current.has(dk))
    if (missing.length === 0) return

    const [leagueList, ...dayResults] = await Promise.all([
      footballDataService.getLeagues(),
      ...missing.map((dk) => footballDataService.getMatches(dk)),
    ])
    // 必须等赛程合并完球队后再读 getTeams，避免 U17/外联球队显示 espn_xxx
    const teamList = await footballDataService.getTeams()

    missing.forEach((dk) => loadedDatesRef.current.add(dk))
    setLeagues(leagueList)
    setTeams(teamList)
    setMatchesByDate((prev) => {
      const next = { ...prev }
      missing.forEach((dk, idx) => {
        next[dk] = dayResults[idx] ?? []
      })
      return next
    })
  }, [])

  // 首次进入：先极速加载「当天」立即渲染，随后静默后台补齐未来 6 天，极大加快页面切换与首屏速度
  useEffect(() => {
    let cancelled = false
    const init = async () => {
      const hasAnchor = Boolean(loadedDatesRef.current.has(anchorDate))
      if (!hasAnchor && !matchesByDate[anchorDate]) {
        setLoadingInitial(true)
      }
      setError(null)
      try {
        await fetchDatesBatch([anchorDate])
        if (!cancelled) setLoadingInitial(false)
        const restDates = buildDateRange(anchorDate, 1, 6)
        await fetchDatesBatch(restDates)
      } catch {
        if (!cancelled) {
          setError('赛程加载失败，请稍后重试')
          setLoadingInitial(false)
        }
      }
    }
    void init()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anchorDate, fetchDatesBatch])

  // 切换到「主队比赛」时加载已关注主队上下一个月的全部比赛
  const loadHomeTeamSchedule = useCallback(async () => {
    if (followedTeamIds.length === 0) {
      setHomeTeamMatches([])
      return
    }
    setHomeTeamLoading(true)
    setHomeTeamError(null)
    try {
      const list = await footballDataService.getTeamSchedule(followedTeamIds)
      const teamList = await footballDataService.getTeams()
      setHomeTeamMatches(list)
      setTeams(teamList)
    } catch {
      setHomeTeamError('主队赛程加载失败，请稍后重试')
    } finally {
      setHomeTeamLoading(false)
    }
  }, [followedTeamIds])

  useEffect(() => {
    if (scope === 'homeTeam') {
      void loadHomeTeamSchedule()
    }
  }, [scope, loadHomeTeamSchedule])

  // 初次渲染把顶部日期条的「当前选中日」滚到居中位置
  useEffect(() => {
    const container = dateStripRef.current
    if (!container) return
    const activeEl = container.querySelector('.date-pill.active') as HTMLElement | null
    if (activeEl) {
      activeEl.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' })
    }
  }, [activeDate, anchorDate])

  /** 往上拉 / 点击加载过去 7 天（昨天及更早比赛） */
  const handleLoadPastWeek = useCallback(async () => {
    if (loadingPast) return
    setLoadingPast(true)
    try {
      const nextPast = pastLoadedDays + 7
      const datesToFetch = buildDateRange(anchorDate, -nextPast, -(pastLoadedDays + 1))
      await fetchDatesBatch(datesToFetch)
      setPastLoadedDays(nextPast)
    } finally {
      setLoadingPast(false)
    }
  }, [anchorDate, pastLoadedDays, loadingPast, fetchDatesBatch])

  /** 往下滑 / 点击继续加载未来 7 天 */
  const handleLoadMoreFuture = useCallback(async () => {
    if (loadingFuture) return
    setLoadingFuture(true)
    try {
      const nextFuture = futureLoadedDays + 7
      const datesToFetch = buildDateRange(anchorDate, futureLoadedDays + 1, nextFuture)
      await fetchDatesBatch(datesToFetch)
      setFutureLoadedDays(nextFuture)
    } finally {
      setLoadingFuture(false)
    }
  }, [anchorDate, futureLoadedDays, loadingFuture, fetchDatesBatch])

  /** 点击日期条某一天或日历选择任意日期 */
  const handleJumpToDate = async (targetDate: string) => {
    setActiveDate(targetDate)
    // 如果目标日期已在当前已加载范围内，直接平滑滚动到对应日期分组
    if (visibleDateKeys.includes(targetDate)) {
      const el = document.getElementById(`match-day-${targetDate}`)
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' })
        return
      }
    }
    // 否则以目标日期为新起点加载该天及后续 6 天
    setAnchorDate(targetDate)
    setPastLoadedDays(0)
    setFutureLoadedDays(6)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  // 顶部下拉手势：在页面顶部下拉即可加载「昨天及过去一周」比赛（参考虎扑）
  const handleTouchStart = (e: React.TouchEvent) => {
    if (window.scrollY <= 4 && !loadingPast) {
      touchStartYRef.current = e.touches[0]?.clientY ?? null
    } else {
      touchStartYRef.current = null
    }
  }

  const handleTouchMove = (e: React.TouchEvent) => {
    if (touchStartYRef.current === null || loadingPast) return
    const curY = e.touches[0]?.clientY ?? touchStartYRef.current
    const delta = curY - touchStartYRef.current
    if (delta > 0 && window.scrollY <= 4) {
      setPullPastPx(Math.min(84, Math.round(delta * 0.45)))
    } else {
      setPullPastPx(0)
    }
  }

  const handleTouchEnd = () => {
    if (touchStartYRef.current === null) return
    touchStartYRef.current = null
    if (pullPastPx >= PULL_PAST_THRESHOLD && !loadingPast) {
      setPullPastPx(0)
      void handleLoadPastWeek()
    } else {
      setPullPastPx(0)
    }
  }

  const teamMap = useMemo(
    () => new Map(teams.map((t) => [t.id, t])),
    [teams],
  )

  const leagueMap = useMemo(
    () => new Map(leagues.map((l) => [l.id, l.name])),
    [leagues],
  )

  const isHotMatch = useCallback(
    (m: Match) => {
      const hName = teamMap.get(m.homeTeamId)?.name ?? ''
      const aName = teamMap.get(m.awayTeamId)?.name ?? ''

      // 欧冠、中超直接入选热门
      if (HOT_LEAGUE_IDS.has(m.leagueId)) return true

      // 亚冠、国家队及 U17 等国际大赛：只放与中国球队 / 国足相关的比赛
      if (
        m.leagueId === 'afc.champions' ||
        m.leagueId === 'afc.cup' ||
        m.leagueId === 'fifa.world.u17' ||
        m.leagueId === 'uefa.nations' ||
        m.leagueId === 'intl' ||
        m.leagueId === 'fifa.worldq.afc' ||
        m.leagueId === 'fifa.worldq.uefa' ||
        m.leagueId === 'fifa.world'
      ) {
        return isChineseRelatedTeam(hName) || isChineseRelatedTeam(aName)
      }

      // 五大联赛等俱乐部赛事：豪门出战入选热门
      if (CLUB_HOT_LEAGUE_IDS.has(m.leagueId)) {
        return isHotClubName(hName) || isHotClubName(aName)
      }

      return isChineseRelatedTeam(hName) || isChineseRelatedTeam(aName)
    },
    [teamMap],
  )

  const allLoadedMatches = useMemo(() => {
    const list: Match[] = []
    for (const dk of visibleDateKeys) {
      const dayItems = matchesByDate[dk] ?? []
      list.push(...dayItems)
    }
    return list
  }, [visibleDateKeys, matchesByDate])

  const matchCountByLeague = useMemo(() => {
    const map = new Map<string, number>()
    for (const m of allLoadedMatches) {
      map.set(m.leagueId, (map.get(m.leagueId) ?? 0) + 1)
    }
    return map
  }, [allLoadedMatches])

  const daySections = useMemo(() => {
    const keyword = searchText.trim().toLowerCase()

    return visibleDateKeys
      .map((dk) => {
        const rawItems = matchesByDate[dk] ?? []
        const filtered = rawItems.filter((m) => {
          const hName = (teamMap.get(m.homeTeamId)?.name ?? '').toLowerCase()
          const aName = (teamMap.get(m.awayTeamId)?.name ?? '').toLowerCase()
          const lName = (leagueMap.get(m.leagueId) ?? '').toLowerCase()

          if (keyword) {
            return (
              hName.includes(keyword) ||
              aName.includes(keyword) ||
              lName.includes(keyword)
            )
          }

          if (selectedLeagueId !== 'all') {
            return m.leagueId === selectedLeagueId
          }

          if (scope === 'hot') {
            return isHotMatch(m)
          }

          return true
        })

        filtered.sort(
          (a, b) =>
            new Date(a.kickoff).getTime() - new Date(b.kickoff).getTime(),
        )

        const label = formatDateTabLabel(dk, todayKey)
        return {
          dateKey: dk,
          title: `${label.top} · ${label.bottom}`,
          isPast: dk < todayKey,
          isToday: dk === todayKey,
          items: filtered,
        }
      })
      .filter((sec) => sec.items.length > 0)
  }, [
    visibleDateKeys,
    matchesByDate,
    searchText,
    scope,
    selectedLeagueId,
    teamMap,
    leagueMap,
    isHotMatch,
    todayKey,
  ])

  const filteredHomeTeamMatches = useMemo(() => {
    const base =
      selectedHomeTeamId === 'all'
        ? homeTeamMatches
        : homeTeamMatches.filter(
            (m) =>
              m.homeTeamId === selectedHomeTeamId ||
              m.awayTeamId === selectedHomeTeamId,
          )
    return base.sort(
      (a, b) => new Date(a.kickoff).getTime() - new Date(b.kickoff).getTime(),
    )
  }, [homeTeamMatches, selectedHomeTeamId])

  const homeUpcomingMatches = useMemo(
    () => filteredHomeTeamMatches.filter((m) => m.status !== 'finished'),
    [filteredHomeTeamMatches],
  )

  const homePastMatches = useMemo(
    () =>
      filteredHomeTeamMatches
        .filter((m) => m.status === 'finished')
        .reverse(),
    [filteredHomeTeamMatches],
  )

  const displayedHomeTeamMatches = useMemo(
    () =>
      homeRangeMode === 'recent3'
        ? pickNearestThreeMatches(filteredHomeTeamMatches)
        : filteredHomeTeamMatches,
    [filteredHomeTeamMatches, homeRangeMode],
  )

  const handleSelectScope = (nextScope: MatchScope) => {
    setScope(nextScope)
    setSelectedLeagueId('all')
  }

  const handleSelectLeague = (leagueId: string) => {
    setSelectedLeagueId(leagueId)
    if (leagueId !== 'all' && scope === 'hot') {
      setScope('all')
    }
  }

  return (
    <section
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
    >
      <header className="page-header">
        <h1 className="page-title">比赛</h1>
        <div className="matches-header-actions">
          <div className="segment-control" role="tablist" aria-label="赛程范围">
            <button
              type="button"
              role="tab"
              aria-selected={scope === 'hot'}
              className={`segment-btn${scope === 'hot' ? ' active' : ''}`}
              onClick={() => handleSelectScope('hot')}
            >
              热门
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={scope === 'homeTeam'}
              className={`segment-btn${scope === 'homeTeam' ? ' active' : ''}`}
              onClick={() => {
                setScope('homeTeam')
                setHomeRangeMode('recent3')
              }}
            >
              主队
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={scope === 'all'}
              className={`segment-btn${scope === 'all' ? ' active' : ''}`}
              onClick={() => handleSelectScope('all')}
            >
              全部
            </button>
          </div>
          <Link to="/standings" className="header-link-btn">
            积分榜
          </Link>
        </div>
      </header>

      {/* 灵活日期导航条（主队板块自带上下一个月视图，不展示普通日期条） */}
      {scope !== 'homeTeam' && (
      <div className="date-bar-wrap">
        <div
          ref={dateStripRef}
          className="date-strip"
          role="tablist"
          aria-label="选择北京时间日期"
        >
          {stripDateKeys.map((dateKey) => {
            const label = formatDateTabLabel(dateKey, todayKey)
            const active = dateKey === activeDate
            return (
              <button
                key={dateKey}
                type="button"
                role="tab"
                aria-selected={active}
                className={`date-pill${active ? ' active' : ''}`}
                onClick={() => void handleJumpToDate(dateKey)}
              >
                <span className="date-pill-top">{label.top}</span>
                <span className="date-pill-bottom">{label.bottom}</span>
              </button>
            )
          })}
        </div>

        <div className="date-tools-row">
          <label className="date-picker-label">
            <span>📅 选日期</span>
            <input
              type="date"
              className="date-picker-native"
              value={activeDate}
              onChange={(e) => {
                if (e.target.value) void handleJumpToDate(e.target.value)
              }}
            />
          </label>
          {anchorDate !== todayKey && (
            <button
              type="button"
              className="date-today-btn"
              onClick={() => void handleJumpToDate(todayKey)}
            >
              回到今天
            </button>
          )}
          <span className="bj-tz-badge">北京时间</span>
        </div>
      </div>
      )}

      {scope !== 'homeTeam' && pullPastPx > 0 && (
        <div
          className="pull-past-indicator"
          style={{ height: Math.max(28, pullPastPx) }}
        >
          {pullPastPx >= PULL_PAST_THRESHOLD
            ? '松手展开昨天及过去一周比赛'
            : '继续下拉查看昨天及过往比赛'}
        </div>
      )}

      <div className="page-content">
        {/* 主队比赛专属视图：默认近三场 + 可一键展开上下一个月全部比赛 */}
        {scope === 'homeTeam' ? (
          <div className="home-team-section">
            {followedTeamIds.length === 0 ? (
              <StateMessage
                type="empty"
                title="你还没有选择主队"
                description="在“我的”页面关注你的主队后，这里将展示主队近三场及上下一个月的全部赛程"
                actionLabel="去选择主队"
                onAction={() => navigate('/me')}
              />
            ) : (
              <>
                {followedTeamIds.length > 1 && (
                  <div
                    className="league-filter league-filter--scroll"
                    role="group"
                    aria-label="筛选主队"
                  >
                    <button
                      type="button"
                      className={`filter-chip${selectedHomeTeamId === 'all' ? ' active' : ''}`}
                      onClick={() => setSelectedHomeTeamId('all')}
                    >
                      全部主队 ({followedTeamIds.length})
                    </button>
                    {followedTeamIds.map((tid) => (
                      <button
                        key={tid}
                        type="button"
                        className={`filter-chip${selectedHomeTeamId === tid ? ' active' : ''}`}
                        onClick={() => setSelectedHomeTeamId(tid)}
                      >
                        {teamMap.get(tid)?.name ?? tid}
                      </button>
                    ))}
                  </div>
                )}

                <div className="home-range-bar">
                  <button
                    type="button"
                    className={`home-range-btn${homeRangeMode === 'recent3' ? ' active' : ''}`}
                    onClick={() => setHomeRangeMode('recent3')}
                  >
                    主队近三场
                  </button>
                  <button
                    type="button"
                    className={`home-range-btn${homeRangeMode === 'month' ? ' active' : ''}`}
                    onClick={() => setHomeRangeMode('month')}
                  >
                    前后全部（未来 {homeUpcomingMatches.length} · 过往{' '}
                    {homePastMatches.length}）
                  </button>
                </div>

                {homeTeamLoading && (
                  <StateMessage
                    type="loading"
                    title="正在加载主队上下一个月赛程..."
                  />
                )}

                {!homeTeamLoading && homeTeamError && (
                  <StateMessage
                    type="error"
                    title={homeTeamError}
                    actionLabel="重新加载"
                    onAction={() => void loadHomeTeamSchedule()}
                  />
                )}

                {!homeTeamLoading &&
                  !homeTeamError &&
                  displayedHomeTeamMatches.length === 0 && (
                    <StateMessage
                      type="empty"
                      title="主队上下一个月暂无比赛安排"
                      description="可能正值休赛期或国际比赛日间隙"
                    />
                  )}

                {!homeTeamLoading &&
                  !homeTeamError &&
                  displayedHomeTeamMatches.length > 0 && (
                    <>
                      {homeRangeMode === 'recent3' ? (
                        <div className="match-list">
                          {displayedHomeTeamMatches.map((match) => {
                            const home = teamMap.get(match.homeTeamId)
                            const away = teamMap.get(match.awayTeamId)
                            const homeName = home?.name ?? match.homeTeamId
                            const awayName = away?.name ?? match.awayTeamId
                            const lName =
                              leagueMap.get(match.leagueId) ?? match.leagueId

                            return (
                              <Link
                                key={match.id}
                                to={`/matches/${match.id}`}
                                className="match-card match-card--with-time"
                              >
                                <div className="match-card-meta">
                                  <span className="match-bj-time">
                                    {lName} · {formatMonthDayTime(match.kickoff)}
                                  </span>
                                  {match.status === 'live' ? (
                                    <span className="match-status match-status--live">
                                      {match.statusDetail
                                        ? `进行中 ${match.statusDetail}`
                                        : '进行中'}
                                    </span>
                                  ) : match.status === 'finished' ? (
                                    <span className="match-status">已结束</span>
                                  ) : (
                                    <span className="match-status">未开始</span>
                                  )}
                                </div>

                                <div className="match-card-body">
                                  <div className="match-team match-team--home">
                                    <span className="match-team-name">
                                      {homeName}
                                    </span>
                                    <TeamBadge
                                      teamId={match.homeTeamId}
                                      teamName={homeName}
                                      size="sm"
                                    />
                                  </div>

                                  <div className="match-center">
                                    {match.status === 'scheduled' ? (
                                      <span className="match-vs">VS</span>
                                    ) : (
                                      <span
                                        className={`match-score${match.status === 'live' ? ' match-score--live' : ''}`}
                                      >
                                        {match.homeScore} - {match.awayScore}
                                      </span>
                                    )}
                                  </div>

                                  <div className="match-team match-team--away">
                                    <TeamBadge
                                      teamId={match.awayTeamId}
                                      teamName={awayName}
                                      size="sm"
                                    />
                                    <span className="match-team-name">
                                      {awayName}
                                    </span>
                                  </div>
                                </div>
                              </Link>
                            )
                          })}
                        </div>
                      ) : (
                        <>
                          {homeUpcomingMatches.length > 0 && (
                            <div className="league-group">
                              <div className="league-group-head">
                                <h2 className="league-group-title league-group-title--today">
                                  即将开赛（未来赛程）
                                </h2>
                                <span className="league-group-count">
                                  {homeUpcomingMatches.length} 场
                                </span>
                              </div>
                              <div className="match-list">
                                {homeUpcomingMatches.map((match) => {
                                  const home = teamMap.get(match.homeTeamId)
                                  const away = teamMap.get(match.awayTeamId)
                                  const homeName =
                                    home?.name ?? match.homeTeamId
                                  const awayName =
                                    away?.name ?? match.awayTeamId
                                  const lName =
                                    leagueMap.get(match.leagueId) ??
                                    match.leagueId

                                  return (
                                    <Link
                                      key={match.id}
                                      to={`/matches/${match.id}`}
                                      className="match-card match-card--with-time"
                                    >
                                      <div className="match-card-meta">
                                        <span className="match-bj-time">
                                          {lName} ·{' '}
                                          {formatMonthDayTime(match.kickoff)}
                                        </span>
                                        {match.status === 'live' ? (
                                          <span className="match-status match-status--live">
                                            {match.statusDetail
                                              ? `进行中 ${match.statusDetail}`
                                              : '进行中'}
                                          </span>
                                        ) : (
                                          <span className="match-status">
                                            未开始
                                          </span>
                                        )}
                                      </div>

                                      <div className="match-card-body">
                                        <div className="match-team match-team--home">
                                          <span className="match-team-name">
                                            {homeName}
                                          </span>
                                          <TeamBadge
                                            teamId={match.homeTeamId}
                                            teamName={homeName}
                                            size="sm"
                                          />
                                        </div>

                                        <div className="match-center">
                                          {match.status === 'scheduled' ? (
                                            <span className="match-vs">VS</span>
                                          ) : (
                                            <span className="match-score match-score--live">
                                              {match.homeScore} -{' '}
                                              {match.awayScore}
                                            </span>
                                          )}
                                        </div>

                                        <div className="match-team match-team--away">
                                          <TeamBadge
                                            teamId={match.awayTeamId}
                                            teamName={awayName}
                                            size="sm"
                                          />
                                          <span className="match-team-name">
                                            {awayName}
                                          </span>
                                        </div>
                                      </div>
                                    </Link>
                                  )
                                })}
                              </div>
                            </div>
                          )}

                          {homePastMatches.length > 0 && (
                            <div className="league-group">
                              <div className="league-group-head">
                                <h2 className="league-group-title">
                                  过往战绩（最近完赛在前）
                                </h2>
                                <span className="league-group-count">
                                  {homePastMatches.length} 场
                                </span>
                              </div>
                              <div className="match-list">
                                {homePastMatches.map((match) => {
                                  const home = teamMap.get(match.homeTeamId)
                                  const away = teamMap.get(match.awayTeamId)
                                  const homeName =
                                    home?.name ?? match.homeTeamId
                                  const awayName =
                                    away?.name ?? match.awayTeamId
                                  const lName =
                                    leagueMap.get(match.leagueId) ??
                                    match.leagueId

                                  return (
                                    <Link
                                      key={match.id}
                                      to={`/matches/${match.id}`}
                                      className="match-card match-card--with-time"
                                    >
                                      <div className="match-card-meta">
                                        <span className="match-bj-time">
                                          {lName} ·{' '}
                                          {formatMonthDayTime(match.kickoff)}
                                        </span>
                                        <span className="match-status">
                                          已结束
                                        </span>
                                      </div>

                                      <div className="match-card-body">
                                        <div className="match-team match-team--home">
                                          <span className="match-team-name">
                                            {homeName}
                                          </span>
                                          <TeamBadge
                                            teamId={match.homeTeamId}
                                            teamName={homeName}
                                            size="sm"
                                          />
                                        </div>

                                        <div className="match-center">
                                          <span className="match-score">
                                            {match.homeScore} -{' '}
                                            {match.awayScore}
                                          </span>
                                        </div>

                                        <div className="match-team match-team--away">
                                          <TeamBadge
                                            teamId={match.awayTeamId}
                                            teamName={awayName}
                                            size="sm"
                                          />
                                          <span className="match-team-name">
                                            {awayName}
                                          </span>
                                        </div>
                                      </div>
                                    </Link>
                                  )
                                })}
                              </div>
                            </div>
                          )}
                        </>
                      )}

                      {homeRangeMode === 'recent3' &&
                        filteredHomeTeamMatches.length > 3 && (
                          <button
                            type="button"
                            className="load-more-days-btn load-more-days-btn--bottom"
                            onClick={() => setHomeRangeMode('month')}
                          >
                            展开主队前后全部赛程（未来{' '}
                            {homeUpcomingMatches.length} 场 · 过往{' '}
                            {homePastMatches.length} 场）↓
                          </button>
                        )}
                    </>
                  )}
              </>
            )}
          </div>
        ) : (
        <>
        <div className="match-search-bar">
          <input
            type="search"
            className="match-search-input"
            placeholder="搜索比赛（如 阿森纳、曼城、U17、中国）"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
          />
        </div>

        {!searchText.trim() && (
          <div
            className="league-filter league-filter--scroll"
            role="group"
            aria-label="联赛筛选"
          >
            <button
              type="button"
              className={`filter-chip${selectedLeagueId === 'all' ? ' active' : ''}`}
              onClick={() => handleSelectLeague('all')}
            >
              {scope === 'hot' ? '热门比赛' : '全部联赛'}
            </button>
            {leagues.map((league) => {
              const count = matchCountByLeague.get(league.id) ?? 0
              return (
                <button
                  key={league.id}
                  type="button"
                  className={`filter-chip${selectedLeagueId === league.id ? ' active' : ''}${count === 0 ? ' filter-chip--muted' : ''}`}
                  onClick={() => handleSelectLeague(league.id)}
                >
                  {league.name}
                  {count > 0 ? ` (${count})` : ''}
                </button>
              )
            })}
          </div>
        )}

        {loadingInitial && (
          <StateMessage
            type="loading"
            title="正在加载今天及未来一周赛程..."
          />
        )}

        {!loadingInitial && error && (
          <StateMessage
            type="error"
            title={error}
            actionLabel="重新加载"
            onAction={() => {
              loadedDatesRef.current.clear()
              void fetchDatesBatch(visibleDateKeys)
            }}
          />
        )}

        {!loadingInitial && !error && (
          <>
            {/* 顶部入口：点击或下拉即可在上方展开昨天及过去一周赛程 */}
            <button
              type="button"
              className="load-more-days-btn"
              onClick={() => void handleLoadPastWeek()}
              disabled={loadingPast}
            >
              {loadingPast
                ? '正在加载过往赛程...'
                : pastLoadedDays === 0
                  ? '↑ 下拉或点击查看昨天及过去一周比赛'
                  : `↑ 继续加载更早一周（已展开前 ${pastLoadedDays} 天）`}
            </button>

            {daySections.length === 0 ? (
              <StateMessage
                type="empty"
                title={
                  searchText.trim()
                    ? '当前时间范围内未搜到相关比赛'
                    : scope === 'hot'
                      ? '今天及未来一周暂无热门焦点赛程'
                      : '当前时间范围内暂无比赛'
                }
                description="可点击上方加载过往比赛，或点底部加载更多未来赛程"
              />
            ) : (
              daySections.map((section) => (
                <div
                  key={section.dateKey}
                  id={`match-day-${section.dateKey}`}
                  className="league-group"
                >
                  <div className="league-group-head">
                    <h2
                      className={`league-group-title${section.isToday ? ' league-group-title--today' : ''}`}
                    >
                      {section.title}
                      {section.isPast ? '（已完赛回顾）' : ''}
                    </h2>
                    <span className="league-group-count">
                      {section.items.length} 场
                    </span>
                  </div>
                  <div className="match-list">
                    {section.items.map((match) => {
                      const home = teamMap.get(match.homeTeamId)
                      const away = teamMap.get(match.awayTeamId)
                      const homeName = home?.name ?? match.homeTeamId
                      const awayName = away?.name ?? match.awayTeamId
                      const bjTime = formatKickoffTime(match.kickoff)
                      const lName =
                        leagueMap.get(match.leagueId) ?? match.leagueId

                      return (
                        <Link
                          key={match.id}
                          to={`/matches/${match.id}`}
                          className="match-card match-card--with-time"
                        >
                          <div className="match-card-meta">
                            <span className="match-bj-time">
                              {lName} · 北京时间 {bjTime}
                            </span>
                            {match.status === 'live' ? (
                              <span className="match-status match-status--live">
                                {match.statusDetail
                                  ? `进行中 ${match.statusDetail}`
                                  : '进行中'}
                              </span>
                            ) : match.status === 'finished' ? (
                              <span className="match-status">已结束</span>
                            ) : (
                              <span className="match-status">未开始</span>
                            )}
                          </div>

                          <div className="match-card-body">
                            <div className="match-team match-team--home">
                              <span className="match-team-name">
                                {homeName}
                              </span>
                              <TeamBadge
                                teamId={match.homeTeamId}
                                teamName={homeName}
                                size="sm"
                              />
                            </div>

                            <div className="match-center">
                              {match.status === 'scheduled' ? (
                                <span className="match-vs">VS</span>
                              ) : (
                                <span
                                  className={`match-score${match.status === 'live' ? ' match-score--live' : ''}`}
                                >
                                  {match.homeScore} - {match.awayScore}
                                </span>
                              )}
                            </div>

                            <div className="match-team match-team--away">
                              <TeamBadge
                                teamId={match.awayTeamId}
                                teamName={awayName}
                                size="sm"
                              />
                              <span className="match-team-name">
                                {awayName}
                              </span>
                            </div>
                          </div>
                        </Link>
                      )
                    })}
                  </div>
                </div>
              ))
            )}

            {/* 底部入口：继续向下加载更远未来赛程 */}
            <button
              type="button"
              className="load-more-days-btn load-more-days-btn--bottom"
              onClick={() => void handleLoadMoreFuture()}
              disabled={loadingFuture}
            >
              {loadingFuture
                ? '正在加载后续赛程...'
                : `↓ 继续查看未来 7 天赛程（当前已加载至 ${addDays(anchorDate, futureLoadedDays)}）`}
            </button>
          </>
        )}
        </>
        )}
      </div>
    </section>
  )
}
