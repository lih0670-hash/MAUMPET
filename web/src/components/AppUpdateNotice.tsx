import { useEffect, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { copy } from '../copy'

// A new worker may serve new assets while an already-open tab still runs old JS.
// Let the user reload explicitly so an update cannot discard an unfinished note.
export default function AppUpdateNotice() {
  const [available, setAvailable] = useState(false)
  useEffect(() => {
    if (!import.meta.env.PROD || import.meta.env.MODE === 'demo' || Capacitor.isNativePlatform()
      || !('serviceWorker' in navigator)) return
    let disposed = false
    let registration: ServiceWorkerRegistration | undefined
    let controlled = Boolean(navigator.serviceWorker.controller)
    const changed = () => {
      if (disposed) return
      if (controlled) setAvailable(true)
      controlled = true
    }
    const check = () => {
      if (!disposed && !document.hidden && navigator.onLine) void registration?.update().catch(() => {})
    }
    navigator.serviceWorker.addEventListener('controllerchange', changed)
    void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { updateViaCache: 'none' })
      .then(value => { if (!disposed) { registration = value; check() } })
      .catch(() => { /* Offline/unavailable workers do not block normal app use. */ })
    const timer = window.setInterval(check, 60000)
    window.addEventListener('focus', check)
    document.addEventListener('visibilitychange', check)
    return () => {
      disposed = true
      window.clearInterval(timer)
      navigator.serviceWorker.removeEventListener('controllerchange', changed)
      window.removeEventListener('focus', check)
      document.removeEventListener('visibilitychange', check)
    }
  }, [])
  if (!available) return null
  return <aside role="status" className="mx-auto max-w-2xl border-b border-line bg-leaf/10 px-5 py-4 text-sm">
    <p className="font-semibold">{copy.appUpdate.title}</p>
    <p className="mt-1 text-muted">{copy.appUpdate.guide}</p>
    <button type="button" onClick={() => window.location.reload()} className="mt-2 min-h-11 rounded-lg bg-leaf px-4 font-semibold text-white">
      {copy.appUpdate.reload}
    </button>
  </aside>
}
