import type { AppClient } from './client'
import { createDemoClient } from './demo'
import { createClient } from '@supabase/supabase-js'
import { isPresentation, presentationEvents, presentationStorage } from './presentation'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY) as string | undefined

export const isLocalDemo = isPresentation || import.meta.env.MODE === 'demo'
export const demoClient = isPresentation ? createDemoClient(presentationStorage, undefined, {
  guest: true,
  onPracticeCompleted: () => presentationEvents.dispatchEvent(new Event('complete')),
}) : isLocalDemo ? createDemoClient(window.localStorage) : null
export const supabaseConfigured = isLocalDemo || Boolean(url && anonKey)

// anon 키는 웹에 들어가도 된다(RLS가 막는다). service_role 키는 절대 여기에 넣지 않는다.
export const supabase: AppClient = demoClient ?? createClient(url ?? 'http://localhost:54321', anonKey ?? 'missing-anon-key') as unknown as AppClient

export const AI_API_URL = (import.meta.env.VITE_AI_API_URL as string | undefined) ?? 'http://localhost:8000'
