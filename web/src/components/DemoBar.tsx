import { useEffect, useReducer } from 'react'
import { copy } from '../copy'
import { demoClient } from '../lib/supabase'
import { useSession } from '../lib/session'

export default function DemoBar() {
  const { session, profile } = useSession()
  const [, refresh] = useReducer((value: number) => value + 1, 0)
  useEffect(() => {
    if (!demoClient) return
    const { data } = demoClient.auth.onAuthStateChange(() => refresh())
    return () => data.subscription.unsubscribe()
  }, [])
  if (!demoClient) return null
  let role: 'client' | 'counselor' = 'client'
  try { role = demoClient.currentRole() } catch { /* 잘못된 저장 데이터도 초기화할 수 있다. */ }
  function reset(sample: boolean) {
    if (!confirm(copy.demo.resetConfirm)) return
    try { demoClient?.reset(sample); location.assign('/') }
    catch (error) { alert(error instanceof Error ? error.message : copy.demo.storageError) }
  }
  function switchRole() {
    try { demoClient?.switchRole(role === 'client' ? 'counselor' : 'client'); location.assign('/') }
    catch (error) { alert(error instanceof Error ? error.message : copy.demo.storageError) }
  }
  return (
    <aside className="mx-auto max-w-md border-b border-line bg-leaf/10 px-5 py-3 text-xs">
      <p className="font-semibold text-leaf-dark">{copy.demo.title}</p>
      <p className="mt-1 text-muted">{copy.demo.detail}</p>
      {session && profile && <div className="mt-3 flex flex-wrap gap-2">
        <button onClick={switchRole} className="rounded-lg border border-line bg-white px-3 py-2">{role === 'client' ? copy.demo.counselor : copy.demo.client}</button>
        <button onClick={() => reset(false)} className="rounded-lg border border-line bg-white px-3 py-2">{copy.demo.fresh}</button>
        <button onClick={() => reset(true)} className="rounded-lg border border-line bg-white px-3 py-2">{copy.demo.sample}</button>
        <button onClick={async () => {
          const result = await demoClient?.auth.signOut()
          if (!result) return
          if (result.error) return alert(result.error.message)
          location.assign('/')
        }} className="rounded-lg border border-line bg-white px-3 py-2">{copy.demo.entry}</button>
      </div>}
    </aside>
  )
}
