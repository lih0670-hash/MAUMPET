import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { copy } from '../copy'
import { authInputMessages, getAuthErrorMessage } from '../lib/auth-errors'
import { useSession } from '../lib/session'
import { supabase } from '../lib/supabase'
import LogoutButton from '../components/LogoutButton'

export default function SetPassword() {
  const { session } = useSession()
  const navigate = useNavigate()
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function save(event: FormEvent) {
    event.preventDefault()
    if (busy || password.length < 8 || !session) return
    if (password !== confirmation) { setError(copy.auth.passwordMismatch); return }
    setBusy(true); setError('')
    try {
      const result = await supabase.auth.updateUser({ password })
      if (result.error) { setError(getAuthErrorMessage(result.error, copy.auth.passwordSaveFailed)); return }
      setPassword(''); setConfirmation(''); navigate('/', { replace: true })
    } catch { setError(copy.auth.failure) }
    finally { setBusy(false) }
  }
  return <div className="mx-auto max-w-md space-y-5 px-6 py-10">
    <h1 className="text-xl font-bold">{copy.auth.passwordSetup}</h1>
    <p className="text-sm text-muted">{session ? copy.auth.passwordGuide : copy.auth.linkInvalid}</p>
    {session && <form onSubmit={save} className="space-y-4">
      <label className="block text-sm">{copy.auth.newPassword}
        <input type="password" autoComplete="new-password" required minLength={8} value={password}
          {...authInputMessages(copy.auth.passwordRequired, copy.auth.newPasswordTooShort)}
          onChange={event => setPassword(event.target.value)} className="mt-1 w-full rounded-xl border border-line bg-white px-4 py-3" />
      </label>
      <label className="block text-sm">{copy.auth.confirmPassword}
        <input type="password" autoComplete="new-password" required minLength={8} value={confirmation}
          {...authInputMessages(copy.auth.confirmationRequired, copy.auth.newPasswordTooShort)}
          onChange={event => setConfirmation(event.target.value)} className="mt-1 w-full rounded-xl border border-line bg-white px-4 py-3" />
      </label>
      <button disabled={busy || password.length < 8 || !confirmation} className="w-full rounded-xl bg-leaf py-3 font-semibold text-white disabled:opacity-40">{busy ? copy.auth.busy : copy.auth.passwordSave}</button>
    </form>}
    {error && <p role="alert" className="text-sm text-warn">{error}</p>}
    {session
      ? <LogoutButton />
      : <button onClick={() => navigate('/')} className="text-sm text-leaf-dark underline">{copy.auth.backToLogin}</button>}
  </div>
}
