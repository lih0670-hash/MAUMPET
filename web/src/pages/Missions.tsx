import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { todayKST, useClientData } from '../lib/data'
import { missionCompleted } from '../lib/mission-period'
import type { MissionLog } from '../lib/client'
import { copy } from '../copy'
import type { Mission, PetState } from '../lib/types'
import BreathingExercise from '../components/BreathingExercise'
import VoiceInput from '../components/VoiceInput'
import CrisisCard from '../components/CrisisCard'
import { hasCrisisSignal } from '../lib/safety'

export default function Missions() {
  const { season, userId } = useClientData()
  const [day, setDay] = useState(todayKST)
  const [logs, setLogs] = useState<MissionLog[]>([])
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [missions, setMissions] = useState<Mission[]>([])
  const [toast, setToast] = useState<string | null>(null)
  const [balance, setBalance] = useState<number | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [crisis, setCrisis] = useState(false)

  useEffect(() => {
    supabase.from('missions').select('*').order('sort').then(({ data }) => setMissions((data as Mission[]) ?? []))
  }, [])

  useEffect(() => {
    const update = () => setDay(todayKST())
    const timer = window.setInterval(update, 1000)
    window.addEventListener('focus', update)
    document.addEventListener('visibilitychange', update)
    return () => { clearInterval(timer); window.removeEventListener('focus', update); document.removeEventListener('visibilitychange', update) }
  }, [])

  useEffect(() => {
    if (!userId) return
    let cancelled = false
    setLoaded(false)
    void supabase.from('coin_wallets').select('*').eq('client_id', userId).maybeSingle().then(result => {
      if (!cancelled && !result.error) setBalance(result.data?.balance ?? 0)
    })
    void supabase.from('mission_logs').select('*').eq('client_id', userId).then(({ data, error }) => {
      if (cancelled) return
      if (error) { setError(copy.missions.loadError); return }
      setLogs(data); setLoaded(true); setError(null)
    }, () => { if (!cancelled) setError(copy.missions.loadError) })
    return () => { cancelled = true }
  }, [userId, day])

  async function complete(m: Mission, elapsed: number | null = null) {
    if (busy || !loaded || missionCompleted(m, logs, todayKST(), season?.id ?? null)) return
    setBusy(m.id)
    try {
    const { data, error } = await supabase.rpc('complete_mission_with_note', { p_mission_id: m.id, p_note: note, p_elapsed_seconds: elapsed })
    if (error) return alert(error.message)
    const saved = await supabase.from('mission_logs').select('*').eq('client_id', userId)
    if (saved.error) { setLoaded(false); setError(copy.missions.loadError) }
    else setLogs(saved.data)
    const r = data as PetState
    if (r.balance !== undefined) setBalance(r.balance)
    const parts = [r.gained_xp > 0 ? `+${r.gained_xp} XP` : copy.missions.recorded, r.gained_coins ? copy.shop.bonus(r.gained_coins) : null]
    setToast(parts.filter(Boolean).join(' · '))
    setCrisis(hasCrisisSignal(note))
    setSelected(null); setNote('')
    setTimeout(() => setToast(null), 2500)
    } catch { setError(copy.missions.loadError) }
    finally { setBusy(null) }
  }

  const visible = missions.filter((m) => m.kind !== 'assigned' || season?.assigned_mission)

  return (
    <div className="space-y-6">
      <h1 className="text-lg font-bold">{copy.missions.title}</h1>
      <div className="space-y-2 rounded-2xl border border-line bg-white p-4">
        <div className="flex items-center justify-between gap-3"><span className="font-semibold text-leaf-dark">{balance === null ? '…' : copy.shop.balance(balance)}</span>
          <Link to="/room" className="text-sm text-leaf-dark underline">{copy.shop.goShop}</Link></div>
        <p className="text-xs leading-relaxed text-muted">{copy.shop.guide}</p>
        <p className="text-xs leading-relaxed text-muted">{copy.shop.missionGuide}</p>
      </div>
      {error && <p role="alert" className="text-sm text-warn">{error}</p>}
      {crisis && <CrisisCard onClose={() => setCrisis(false)} />}
      <div className="grid items-start gap-6 md:grid-cols-2">
      {(['basic', 'weekly', 'assigned'] as const).map((kind) => {
        const list = visible.filter((m) => m.kind === kind)
        if (!list.length) return null
        return (
          <section key={kind} className="space-y-2">
            <p className="text-sm text-muted">{copy.missions.sections[kind]}</p>
            <p className="text-xs text-muted">{copy.missions.reset[kind]}</p>
            {list.map((m) => {
              const done = missionCompleted(m, logs, day, season?.id ?? null)
              const saved = logs.filter(log => log.mission_id === m.id && missionCompleted(m, [log], day, season?.id ?? null)).sort((a, b) => b.day.localeCompare(a.day))[0]
              const prompt = copy.missions.prompts[m.id as keyof typeof copy.missions.prompts] ?? copy.missions.prompts.assigned
              return (
              <div key={m.id} className="space-y-3 rounded-2xl bg-white p-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="font-semibold">{kind === 'assigned' ? season?.assigned_mission : m.title}</p>
                  <p className="text-xs text-muted">{m.description} · +{m.xp} XP · {copy.shop.bonus(m.coins)}</p>
                </div>
                <button disabled={!loaded || busy !== null} aria-expanded={selected === m.id} onClick={() => { setSelected(selected === m.id ? null : m.id); setNote('') }} className="shrink-0 rounded-xl bg-leaf px-3 py-2 text-sm font-semibold text-white disabled:opacity-40">
                  {done ? copy.missions.view : copy.missions.try}
                </button>
              </div>
              {done && <p className="text-xs font-medium text-leaf-dark">{copy.missions.done}</p>}
              {selected === m.id && <div className="space-y-3 border-t border-line pt-3">
                {done ? <><p className="whitespace-pre-line text-sm">{saved?.note || (m.id === 'breath' ? copy.breathing.done : copy.missions.noNote)}</p>
                  <p className="text-xs text-muted">{copy.missions.private}</p></>
                  : m.id === 'breath' ? <BreathingExercise key={m.id} busy={busy !== null} onFinish={elapsed => void complete(m, elapsed)} />
                  : <>
                    <h3 className="text-sm font-semibold">{prompt.title}</h3>
                    <p className="text-xs leading-relaxed text-muted">{prompt.guide}</p>
                    <label htmlFor={`mission-note-${m.id}`} className="block text-xs font-medium">{copy.missions.noteLabel}</label>
                    <textarea id={`mission-note-${m.id}`} rows={4} value={note} disabled={busy !== null} maxLength={500} onChange={event => setNote(event.target.value)} placeholder={prompt.placeholder}
                      className="w-full rounded-xl border border-line bg-paper p-3 text-sm" />
                    <VoiceInput key={m.id} disabled={busy !== null} onText={text => setNote(previous => `${previous}${previous ? '\n' : ''}${text}`.slice(0, 500))} />
                    <p className="text-xs text-muted">{copy.missions.optional}</p>
                    <p className="text-xs leading-relaxed text-muted">{copy.missions.private}</p>
                    <button disabled={busy !== null} onClick={() => void complete(m)} className="w-full rounded-xl bg-leaf px-3 py-3 text-sm font-semibold text-white disabled:opacity-40">{busy === m.id ? copy.missions.busy : copy.missions.finish}</button>
                  </>}
                <button disabled={busy !== null} onClick={() => { setSelected(null); setNote('') }} className="w-full rounded-lg border border-line py-2 text-sm">{copy.missions.close}</button>
              </div>}
              </div>
            )})}
          </section>
        )
      })}
      </div>
      {toast && (
        <div className="fixed inset-x-0 bottom-24 mx-auto w-fit rounded-full bg-ink px-4 py-2 text-sm text-white">{toast}</div>
      )}
    </div>
  )
}
