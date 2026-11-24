import { useState } from 'react'
import { copy } from '../copy'
import { daysUntil, todayKST } from '../lib/calendar'
import { supabase } from '../lib/supabase'
import type { Season } from '../lib/types'

type DateAction = 'change' | 'start'

interface Props {
  clientId: string
  season: Season | null
  allowNewSeason?: boolean
  onSaved: () => Promise<void>
}

export default function SessionDateEditor({ clientId, season, allowNewSeason = false, onSaved }: Props) {
  const text = copy.sessionDate
  const [editing, setEditing] = useState<DateAction | null>(null)
  const [date, setDate] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null)
  const action = season ? editing : 'start'
  const days = daysUntil(date)
  const validDate = days !== null && days >= 0 && (action !== 'change' || date !== season?.next_session_date)

  function open(nextAction: DateAction) {
    const current = season?.next_session_date
    setDate(nextAction === 'change' && current && current >= todayKST() ? current : '')
    setNotice(null)
    setEditing(nextAction)
  }

  async function save() {
    if (!action || !validDate || busy) return
    setBusy(true)
    setNotice(null)
    try {
      const changing = action === 'change' && season !== null
      const { data, error } = changing
        ? await supabase.rpc('reschedule_season', { p_season: season.id, p_next_session: date })
        : await supabase.rpc('start_season', { p_client: clientId, p_next_session: date })
      if (error) throw error
      if (changing && data !== true) {
        setNotice({ text: text.changedSeason, error: true })
        return
      }
      await onSaved()
      setEditing(null)
      setDate('')
      if (changing) setNotice({ text: text.saved, error: false })
    } catch {
      setNotice({ text: text.saveFailed, error: true })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-2 text-sm">
      <p className="font-semibold">{text.title}</p>
      {season && <p className="text-muted">{text.current(season.next_session_date)}</p>}
      {action ? (
        <form onSubmit={(event) => { event.preventDefault(); void save() }} className="space-y-2">
          <p className="text-muted">{action === 'change' ? text.changeGuide : season ? text.startGuide : text.firstGuide}</p>
          <div className="flex flex-wrap items-center gap-2">
            <input aria-label={text.title} type="date" min={todayKST()} required value={date} disabled={busy}
              onChange={(event) => setDate(event.target.value)}
              className="min-h-10 min-w-36 flex-1 rounded-lg border border-line px-2" />
            <button disabled={!validDate || busy} className="min-h-10 rounded-lg bg-leaf px-3 font-semibold text-white disabled:opacity-40">
              {busy ? text.busy : action === 'change' ? text.save : text.start}
            </button>
            {season && <button type="button" disabled={busy} onClick={() => { setEditing(null); setNotice(null) }}
              className="min-h-10 rounded-lg border border-line px-3">{text.cancel}</button>}
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => open('change')} className="min-h-10 rounded-lg border border-line px-3 font-semibold text-leaf-dark">
            {text.change}
          </button>
          {allowNewSeason && <button type="button" onClick={() => open('start')} className="min-h-10 rounded-lg border border-line px-3">
            {text.start}
          </button>}
        </div>
      )}
      {notice && <p role={notice.error ? 'alert' : 'status'} className={notice.error ? 'text-warn' : 'text-leaf-dark'}>{notice.text}</p>}
    </div>
  )
}
