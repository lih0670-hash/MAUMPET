import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { copy } from '../copy'
import { getAuthErrorMessage } from '../lib/auth-errors'
import { supabase } from '../lib/supabase'

export default function LogoutButton() {
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  async function logout() {
    if (busy) return
    setBusy(true)
    setMessage('')
    try {
      const { error } = await supabase.auth.signOut()
      if (error) {
        setMessage(getAuthErrorMessage(error, copy.auth.signoutFailed))
        return
      }
      navigate('/', { replace: true })
    } catch {
      setMessage(copy.auth.signoutFailed)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button type="button" disabled={busy} onClick={logout}
        className="min-h-11 rounded-xl border border-line bg-white px-3 text-sm font-medium text-leaf-dark disabled:opacity-50">
        {busy ? copy.auth.signingOut : copy.auth.signout}
      </button>
      {message && <p role="alert" className="max-w-64 text-right text-sm text-warn">{message}</p>}
    </div>
  )
}
