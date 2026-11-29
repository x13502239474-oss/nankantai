import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { PwaStatusBar } from './components/PwaStatusBar'
import { TabBar } from './components/TabBar'
import { MatchDetailPage } from './pages/MatchDetailPage'
import { MatchesPage } from './pages/MatchesPage'
import { MePage } from './pages/MePage'
import { NewsDetailPage } from './pages/NewsDetailPage'
import { NewsPage } from './pages/NewsPage'
import { StandingsPage } from './pages/StandingsPage'

/** 应用根组件：配置主路由、PWA 状态提示与底部 Tab 栏 */
function App() {
  return (
    <BrowserRouter>
      <div className="app-shell">
        <main className="app-main">
          <Routes>
            <Route path="/news" element={<NewsPage />} />
            <Route path="/news/:id" element={<NewsDetailPage />} />
            <Route path="/matches" element={<MatchesPage />} />
            <Route path="/matches/:id" element={<MatchDetailPage />} />
            <Route path="/standings" element={<StandingsPage />} />
            <Route path="/me" element={<MePage />} />
            <Route path="*" element={<Navigate to="/news" replace />} />
          </Routes>
        </main>
        <PwaStatusBar />
        <TabBar />
      </div>
    </BrowserRouter>
  )
}

export default App
