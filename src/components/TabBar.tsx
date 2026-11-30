import { NavLink, useLocation } from 'react-router-dom'
import './TabBar.css'

/** 底部三栏导航：资讯、比分、我的 */
export function TabBar() {
  const { pathname } = useLocation()
  const isMatchesActive =
    pathname.startsWith('/matches') || pathname.startsWith('/standings')

  return (
    <nav className="tabbar" aria-label="主导航">
      <div className="tabbar-list">
        <NavLink
          to="/news"
          className={({ isActive }) => `tabbar-item${isActive ? ' active' : ''}`}
        >
          <svg
            className="tabbar-icon"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2Zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2" />
            <path d="M18 14h-8" />
            <path d="M15 18h-5" />
            <path d="M10 6h8v4h-8V6Z" />
          </svg>
          <span>资讯</span>
        </NavLink>

        <NavLink
          to="/matches"
          className={`tabbar-item${isMatchesActive ? ' active' : ''}`}
        >
          <svg
            className="tabbar-icon"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="9" />
            <path d="m12 7 3 2.2-1.1 3.6h-3.8L9 9.2 12 7Z" />
            <path d="M12 3v4" />
            <path d="m20.5 9.2-5.5 0" />
            <path d="m3.5 9.2 5.5 0" />
            <path d="m17.5 19.2-3.6-6.4" />
            <path d="m6.5 19.2 3.6-6.4" />
          </svg>
          <span>比赛</span>
        </NavLink>

        <NavLink
          to="/me"
          className={({ isActive }) => `tabbar-item${isActive ? ' active' : ''}`}
        >
          <svg
            className="tabbar-icon"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="12" cy="8" r="4" />
            <path d="M4 20c1.6-3.8 4.6-5.5 8-5.5s6.4 1.7 8 5.5" />
          </svg>
          <span>我的</span>
        </NavLink>
      </div>
    </nav>
  )
}
