import { copy } from '../copy'
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './supabase'
import type { Profile } from './types'

interface SessionState {
  session: Session | null
  profile: Profile | null
  loading: boolean
  reloadProfile: () => Promise<void>
}

const Ctx = createContext<SessionState>({ session: null, profile: null, loading: true, reloadProfile: async () => {} })

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  async function loadProfile(s: Session | null) {
    if (!s) {
      setProfile(null)
      return
    }
    const { data } = await supabase.from('profiles').select('*').eq('id', s.user.id).maybeSingle()
    setProfile((data as Profile | null) ?? null)
  }

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      setSession(data.session)
      await loadProfile(data.session)
      setLoading(false)
    }).catch((e: unknown) => {
      setError(e instanceof Error ? e.message : copy.demo.storageError)
      setLoading(false)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s)
      void loadProfile(s)
    })
    return () => sub.subscription.unsubscribe()
  }, [])

  if (error) return <p role="alert" className="mx-auto max-w-md p-5 text-warn">{error}</p>

  return (
    <Ctx.Provider value={{ session, profile, loading, reloadProfile: () => loadProfile(session) }}>
      {children}
    </Ctx.Provider>
  )
}

export const useSession = () => useContext(Ctx)
