import { useCallback, useEffect, useRef, useState } from 'react'
import { copy } from '../copy'
import { daysUntil, todayKST } from '../lib/calendar'
import { supabase } from '../lib/supabase'
import { isPresentation } from '../lib/presentation'
import type { Season, SessionDateRequest } from '../lib/types'

interface Props {
  season: Season
  forCounselor?: boolean
  onSaved: () => Promise<void>
}

export default function SessionDateRequests({ season, forCounselor = false, onSaved }: Props) {
  const text = copy.sessionDateRequest
  const requestSent = isPresentation ? copy.presentation.dateSaved : text.sent
  const [requests, setRequests] = useState<SessionDateRequest[]>([])
  const [loaded, setLoaded] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  const [editing, setEditing] = useState(false)
  const [date, setDate] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null)
  const latestSaved = useRef(onSaved)
  const sequence = useRef(0)
  latestSaved.current = onSaved

  const load = useCallback(async () => {
    const request = ++sequence.current
    try {
      const { data, error } = await supabase.from('session_date_requests').select('*')
        .eq('season_id', season.id).eq('client_id', season.client_id).order('created_at', { ascending: false })
      if (error) throw error
      if (request !== sequence.current) return
      setRequests(data)
      setLoaded(true)
      setLoadFailed(false)
    } catch { if (request === sequence.current) setLoadFailed(true) }
  }, [season.id, season.client_id])

  useEffect(() => {
    let current = true
    const refresh = async () => {
      if (!current || document.hidden) return
      await load()
      if (current && !forCounselor) await latestSaved.current()
    }
    void load()
    const timer = window.setInterval(() => { void refresh() }, 30000)
    const focus = () => { void refresh() }
    window.addEventListener('focus', focus)
    return () => { current = false; sequence.current += 1; window.clearInterval(timer); window.removeEventListener('focus', focus) }
  }, [load, forCounselor])

  const pending = requests.find(request => request.status === 'pending')
  const latest = requests[0]
  const days = daysUntil(date)
  const validDate = days !== null && days >= 0 && date !== season.next_session_date

  async function act(action: 'request' | 'cancel' | 'approve' | 'reject') {
    if (busy || (action === 'request' && (!validDate || pending))) return
    if (action !== 'request' && !pending) return
    setBusy(true); setNotice(null)
    try {
      const { data, error } = action === 'request'
        ? await supabase.rpc('request_session_date', { p_season: season.id, p_next_session: date })
        : action === 'cancel'
          ? await supabase.rpc('cancel_session_date_request', { p_request: pending!.id })
          : await supabase.rpc('review_session_date_request', { p_request: pending!.id, p_approve: action === 'approve' })
      if (error) throw error
      const success = action === 'request' ? typeof data === 'string' : data === true
      await load()
      await onSaved()
      if (success) { setEditing(false); setDate('') }
      setNotice({ text: !success ? text.unavailable : action === 'request' ? requestSent : action === 'cancel' ? text.cancelled : text.reviewed, error: !success })
    } catch { setNotice({ text: text.failed, error: true }) }
    finally { setBusy(false) }
  }

  return <div className="space-y-3 text-sm" aria-label={text.title}>
    {!forCounselor && <>
      <h2 className="font-semibold">{copy.sessionDate.title}</h2>
      <p>{text.confirmed(season.next_session_date)}</p>
      <p className="text-muted">{isPresentation ? copy.presentation.sessionDateGuide : text.guide}</p>
    </>}
    {loadFailed && <p role="alert" className="text-warn">{text.loadFailed}</p>}
    {pending && <div className="space-y-2 rounded-xl bg-leaf/10 p-3">
      <p role="status" className="font-semibold text-leaf-dark">{text.pending(pending.requested_date)}</p>
      {forCounselor && <><p>{text.confirmed(season.next_session_date)}</p><p className="text-muted">{text.reviewGuide}</p></>}
      <div className="flex flex-wrap gap-2">
        {forCounselor ? <>
          <button type="button" disabled={busy} onClick={() => void act('approve')} className="min-h-11 rounded-lg bg-leaf px-4 font-semibold text-white disabled:opacity-40">{text.approve}</button>
          <button type="button" disabled={busy} onClick={() => void act('reject')} className="min-h-11 rounded-lg border border-line bg-white px-4 disabled:opacity-40">{text.reject}</button>
        </> : <button type="button" disabled={busy} onClick={() => void act('cancel')} className="min-h-11 rounded-lg border border-line bg-white px-3 disabled:opacity-40">{text.cancel}</button>}
      </div>
    </div>}
    {!forCounselor && !pending && loaded && !loadFailed && <>
      {latest?.status === 'approved' && <p role="status" className="text-leaf-dark">{text.approved(latest.requested_date)}</p>}
      {latest?.status === 'rejected' && <p role="status" className="text-muted">{text.rejected(latest.requested_date)}</p>}
      {latest?.status === 'expired' && <p role="status" className="text-muted">{text.expired}</p>}
      {editing ? <form onSubmit={event => { event.preventDefault(); void act('request') }} className="space-y-2">
        <label className="block">{text.dateLabel}
          <input type="date" required min={todayKST()} value={date} disabled={busy} onChange={event => setDate(event.target.value)} className="mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-line px-3" />
        </label>
        <div className="flex flex-wrap gap-2">
          <button disabled={!validDate || busy} className="min-h-11 rounded-lg bg-leaf px-4 font-semibold text-white disabled:opacity-40">{busy ? copy.sessionDate.busy : text.send}</button>
          <button type="button" disabled={busy} onClick={() => setEditing(false)} className="min-h-11 rounded-lg border border-line px-3">{copy.sessionDate.cancel}</button>
        </div>
      </form> : <button type="button" onClick={() => { setEditing(true); setNotice(null) }} className="min-h-11 rounded-lg border border-line px-3 font-semibold text-leaf-dark">{text.open}</button>}
    </>}
    {notice && <p role={notice.error ? 'alert' : 'status'} className={notice.error ? 'text-warn' : 'text-leaf-dark'}>{notice.text}</p>}
    {(!forCounselor || pending || loadFailed) && <button type="button" disabled={busy} onClick={() => { void load(); void onSaved() }} className="min-h-10 text-muted underline">{text.refresh}</button>}
  </div>
}
