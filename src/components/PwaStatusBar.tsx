import { useEffect, useRef, useState } from 'react'
import { registerSW } from 'virtual:pwa-register'
import './PwaStatusBar.css'

/** PWA 全局状态提示：断网时显示“当前离线”，有新版发布时显示“有新版本，点击刷新” */
export function PwaStatusBar() {
  const [isOffline, setIsOffline] = useState<boolean>(() => !navigator.onLine)
  const [needRefresh, setNeedRefresh] = useState(false)
  const updateSwRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(
    null,
  )

  useEffect(() => {
    const handleOnline = () => setIsOffline(false)
    const handleOffline = () => setIsOffline(true)
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)

    const updateSW = registerSW({
      immediate: true,
      onNeedRefresh() {
        setNeedRefresh(true)
      },
    })
    updateSwRef.current = updateSW

    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [])

  if (!isOffline && !needRefresh) {
    return null
  }

  return (
    <div className="pwa-banners" role="region" aria-label="应用状态提示">
      {isOffline && (
        <div className="pwa-banner pwa-banner--offline" role="status">
          <span>当前离线，正在显示已缓存内容</span>
        </div>
      )}

      {needRefresh && (
        <div className="pwa-banner pwa-banner--update" role="alert">
          <span>有新版本，点击刷新</span>
          <button
            type="button"
            className="pwa-banner-btn"
            onClick={() => {
              void updateSwRef.current?.(true)
            }}
          >
            点击刷新
          </button>
        </div>
      )}
    </div>
  )
}
