import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import { useSession } from './session'
import type { Pet, Season } from './types'

// 내담자 화면들이 공통으로 쓰는 데이터: 내 펫 + 진행 중 시즌
export function useClientData() {
  const { session } = useSession()
  const [pet, setPet] = useState<Pet | null>(null)
  const [season, setSeason] = useState<Season | null>(null)
  const [loading, setLoading] = useState(true)

  const reload = useCallback(async () => {
    if (!session) return
    const uid = session.user.id
    const [p, s] = await Promise.all([
      supabase.from('pets').select('*').eq('client_id', uid).maybeSingle(),
      supabase.from('seasons').select('*').eq('client_id', uid).eq('status', 'active').maybeSingle(),
    ])
    setPet((p.data as Pet | null) ?? null)
    setSeason((s.data as Season | null) ?? null)
    setLoading(false)
  }, [session])

  useEffect(() => {
    void reload()
  }, [reload])

  return { pet, season, loading, reload, userId: session?.user.id ?? null }
}

export function todayKST(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' }) // YYYY-MM-DD
}
