import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import PetHabitat from '../components/PetHabitat'
import ReminderSettings from '../components/ReminderSettings'
import { supabase } from '../lib/supabase'
import { todayKST, useClientData } from '../lib/data'
import { daysUntil } from '../lib/calendar'
import { copy } from '../copy'
import type { Item } from '../lib/types'
import { growthProgress } from '../lib/pet-growth'


export default function Home() {
  const { pet, season, reload, userId } = useClientData()
  const [checkedToday, setCheckedToday] = useState<boolean | null>(null)
  const [nextDate, setNextDate] = useState('')
  const [accessories, setAccessories] = useState<Item[]>([])

  useEffect(() => {
    if (!userId) return
    let cancelled=false
    void Promise.all([supabase.from('items').select('*'),supabase.from('inventory').select('*').eq('client_id',userId)])
      .then(([all,inv])=>{if(!cancelled && !all.error && !inv.error)setAccessories(all.data.filter(item=>item.slot==='accessory' && inv.data.some(row=>row.item_id===item.id && row.equipped)))})
    const update = () => {
      void supabase.from('check_ins').select('id').eq('client_id', userId).eq('day', todayKST()).maybeSingle()
        .then(({ data, error }) => { if (!cancelled && !error) setCheckedToday(Boolean(data)) })
    }
    update()
    const timer = window.setInterval(update, 60000)
    window.addEventListener('focus', update)
    return ()=>{cancelled=true; clearInterval(timer); window.removeEventListener('focus', update)}
  }, [userId])

  async function startSeason() {
    if (!userId || !nextDate) return
    const { error } = await supabase.rpc('start_season', { p_client: userId, p_next_session: nextDate })
    if (error) alert(error.message)
    await reload()
  }

  if (!pet) return <p className="text-muted">불러오는 중…</p>

  const dday = daysUntil(season?.next_session_date ?? null)
  const { goal, remaining, percent } = growthProgress(pet.stage, pet.xp)

  return (
    <div className="space-y-6">
      <header className="flex items-center justify-between">
        <h1 className="text-lg font-bold">{copy.appName}</h1>
        {season?.next_session_date && dday !== null && (
          <span className="rounded-full bg-white px-3 py-1 text-sm">{copy.home.nextSession(season.next_session_date, dday)}</span>
        )}
      </header>
      {checkedToday === false && <section className="rounded-2xl border border-leaf/30 bg-leaf/10 p-4">
        <h2 className="font-semibold">{copy.home.checkTitle}</h2>
        <p className="mt-1 text-sm text-muted">{copy.home.checkGuide}</p>
        <Link to="/check-in" className="mt-3 block rounded-xl bg-leaf px-4 py-3 text-center font-semibold text-white">{copy.home.checkAction}</Link>
      </section>}

      <div className="grid items-start gap-6 md:grid-cols-2">
      <section className="min-w-0 space-y-3">
        <div>
          <p className="text-xs font-medium tracking-wide text-leaf-dark">{copy.habitat.homeEyebrow}</p>
          <h2 className="mt-1 text-2xl font-bold tracking-tight">{copy.habitat.homeTitle}</h2>
        </div>
        <PetHabitat pet={pet} items={accessories} />
        <div className="rounded-2xl border border-line/70 bg-white px-4 py-4">
          <div className="flex items-center justify-between">
            <p className="font-semibold">{pet.name}</p>
            <span className="rounded-full bg-leaf/10 px-3 py-1 text-xs font-medium text-leaf-dark">{copy.habitat.stage(pet.stage)}</span>
          </div>
        <p className="mt-1 text-sm text-muted">
          {checkedToday === false ? copy.petResting : copy.petHello(pet.name)}
        </p>
        {goal && (
          <div className="mt-3 w-full">
            <div className="h-2 rounded-full bg-line">
              <div className="h-2 rounded-full bg-leaf" style={{ width: `${percent}%` }} />
            </div>
            <p className="mt-1 text-right text-xs text-muted">{pet.xp} / {goal} XP</p>
            <p className="mt-1 text-xs text-leaf-dark">{copy.habitat.nextGrowth(pet.stage + 1, remaining)}</p>
          </div>
        )}
        {goal === null && <p className="mt-3 text-xs text-leaf-dark">{copy.habitat.fullGrowth(pet.xp)}</p>}
        </div>
      </section>

      <div className="min-w-0 space-y-6 md:pt-16">
      <p className="text-sm leading-relaxed text-muted">{copy.home.purpose}</p>
      <Link to="/room" className="flex items-center justify-between rounded-2xl border border-line bg-white px-5 py-4 text-sm font-semibold">
        <span>{copy.habitat.homeRoom}</span><span aria-hidden="true" className="text-leaf-dark">↗</span>
      </Link>

      {!season && (
        <section className="rounded-2xl border border-line bg-white p-4">
          <p className="font-semibold">다음 상담일을 알려주세요</p>
          <p className="text-sm text-muted">다음 상담까지가 펫의 한 시즌이 돼요.</p>
          <div className="mt-3 flex gap-2">
            <input type="date" value={nextDate} onChange={(e) => setNextDate(e.target.value)}
              className="min-w-0 flex-1 rounded-xl border border-line px-3 py-2" />
            <button onClick={startSeason} className="rounded-xl bg-leaf px-4 font-semibold text-white">시작</button>
          </div>
        </section>
      )}

      <div className="grid grid-cols-2 gap-3">
        <Link to="/check-in" className="rounded-2xl bg-leaf p-4 text-center font-semibold text-white">
          {checkedToday ? '마음 체크 수정' : '오늘 마음 체크'}
        </Link>
        <Link to="/missions" className="rounded-2xl border border-line bg-white p-4 text-center font-semibold">
          오늘의 미션
        </Link>
      </div>
      <ReminderSettings />
      </div>
      </div>
    </div>
  )
}
