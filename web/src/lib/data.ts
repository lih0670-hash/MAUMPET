import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'
import { useSession } from './session'
import type { Pet, Season } from './types'

// 내담자 화면들이 공통으로 쓰는 데이터: 내 펫 + 진행 중 시즌
export function useClientData() {
  const { session } = useSession()
  const [pet, setPet] = useState<Pet | null>(null)
  const [season, setSeason] = useState<Season | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadedUserId, setLoadedUserId] = useState<string | null>(null)
  const userId = session?.user.id ?? null
  const currentUser = useRef(userId)
  const requestNumber = useRef(0)
  currentUser.current = userId

  const reload = useCallback(async () => {
    const request = ++requestNumber.current
    if (!session) {
      setPet(null); setSeason(null); setLoadedUserId(null); setLoading(false)
      return
    }
    const uid = session.user.id
    const [p, s] = await Promise.all([
      supabase.from('pets').select('*').eq('client_id', uid).maybeSingle(),
      supabase.from('seasons').select('*').eq('client_id', uid).eq('status', 'active').maybeSingle(),
    ])
    if (request !== requestNumber.current || currentUser.current !== uid) return
    setPet((p.data as Pet | null) ?? null)
    setSeason((s.data as Season | null) ?? null)
    setLoading(false)
    setLoadedUserId(uid)
  }, [session])

  useEffect(() => {
    void reload()
    return () => { requestNumber.current += 1 }
  }, [reload])

  const matchesUser = loadedUserId === userId
  return { pet: matchesUser ? pet : null, season: matchesUser ? season : null,
    loading: loading || !matchesUser, reload, userId }
}

export { todayKST } from './calendar'
