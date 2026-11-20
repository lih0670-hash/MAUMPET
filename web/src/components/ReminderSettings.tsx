import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Capacitor } from '@capacitor/core'
import { LocalNotifications } from '@capacitor/local-notifications'
import { copy } from '../copy'

const ID = 8801
const KEY = 'maumpet.reminder.v1'
function readTime(): string {
  try { const value = localStorage.getItem(KEY); return value && /^\d{2}:\d{2}$/.test(value) ? value : '20:00' }
  catch { return '20:00' }
}

export default function ReminderSettings() {
  const [time, setTime] = useState(readTime)
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState(false)
  const native = Capacitor.isNativePlatform()
  useEffect(() => {
    if (!native) return
    let cancelled = false
    void Promise.all([LocalNotifications.getPending(), LocalNotifications.checkPermissions()]).then(([pending, permission]) => {
      if (cancelled) return
      const notification = pending.notifications.find(entry => entry.id === ID)
      const hour = notification?.schedule?.on?.hour
      const minute = notification?.schedule?.on?.minute
      if (notification && typeof hour === 'number' && typeof minute === 'number') {
        const value = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
        setTime(value); setStatus(permission.display === 'granted' ? copy.reminder.enabledAt(value) : copy.reminder.denied)
      } else setStatus(copy.reminder.off)
    }).catch(() => { if (!cancelled) setStatus(copy.reminder.error) })
    return () => { cancelled = true }
  }, [native])
  async function save(enable: boolean) {
    if (busy || !native || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return
    setBusy(true); setStatus('')
    try {
      if (enable) {
        let permission = await LocalNotifications.checkPermissions()
        if (permission.display === 'prompt' || permission.display === 'prompt-with-rationale') permission = await LocalNotifications.requestPermissions()
        if (permission.display !== 'granted') { setStatus(copy.reminder.denied); return }
      }
      await LocalNotifications.cancel({ notifications: [{ id: ID }] })
      if (enable) {
        const [hour, minute] = time.split(':').map(Number)
        await LocalNotifications.schedule({ notifications: [{
          id: ID, title: copy.reminder.notificationTitle, body: copy.reminder.notificationBody,
          isExactNotification: false,
          schedule: { on: { hour, minute }, repeats: true },
        }] })
      }
      // Device-local preference; no personal record or notification body is sent to a server.
      try { enable ? localStorage.setItem(KEY, time) : localStorage.removeItem(KEY) } catch { /* Native schedule remains valid. */ }
      setStatus(enable ? copy.reminder.saved : copy.reminder.off)
    } catch { setStatus(copy.reminder.error) }
    finally { setBusy(false) }
  }
  return <details className="rounded-2xl border border-line bg-white p-4">
    <summary className="cursor-pointer text-sm font-semibold">{copy.reminder.title}</summary>
    <div className="mt-4 space-y-3 text-sm">
      <p className="text-muted">{copy.reminder.guide}</p>
      {native ? <>
        <label className="flex items-center justify-between gap-3">{copy.reminder.time}
          <input type="time" value={time} onChange={event => setTime(event.target.value)} className="min-w-0 rounded-xl border border-line px-3 py-2" />
        </label>
        <button disabled={busy || !time} onClick={() => void save(true)} className="w-full rounded-xl bg-leaf px-3 py-3 font-semibold text-white disabled:opacity-40">{copy.reminder.enable}</button>
        <button disabled={busy} onClick={() => void save(false)} className="w-full rounded-xl border border-line px-3 py-2">{copy.reminder.disable}</button>
        <p className="text-xs text-muted">{copy.reminder.timing}</p>
      </> : <p className="text-xs text-muted">{copy.reminder.webOnly}</p>}
      <button onClick={() => setPreview(!preview)} className="text-leaf-dark underline">{preview ? copy.reminder.close : copy.reminder.preview}</button>
      {preview && <div className="space-y-2 rounded-xl border border-line bg-paper p-4">
        <p className="text-xs text-muted">{copy.reminder.previewLabel} · {time}</p>
        <p className="font-semibold">{copy.reminder.notificationTitle}</p>
        <p>{copy.reminder.notificationBody}</p>
        <Link to="/check-in" className="inline-block py-2 font-semibold text-leaf-dark underline">{copy.reminder.action}</Link>
      </div>}
      {status && <p role="status" className="text-xs">{status}</p>}
    </div>
  </details>
}
