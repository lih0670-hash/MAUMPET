import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { Capacitor } from '@capacitor/core'
import { isLocalDemo, supabase } from '../lib/supabase'
import { copy } from '../copy'
import { authInputMessages, getAuthErrorMessage } from '../lib/auth-errors'
import { normalizeInviteName, normalizeInvitePhone, validInviteIdentity } from '../lib/invite-identity'

// 신규 가입: 초대코드 확인 → 이메일/비밀번호. 서버에서도 초대코드를 검증한다.
export default function Login() {
  const navigate = useNavigate()
  const [mode, setMode] = useState<'signin' | 'signup'>('signup')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [invite, setInvite] = useState('')
  const [inviteName, setInviteName] = useState('')
  const [invitePhone, setInvitePhone] = useState('')
  const [verifiedInvite, setVerifiedInvite] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  async function checkInvite(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    setError(null)
    setBusy(true)
    try {
      const code = invite.trim().toUpperCase()
      if (!validInviteIdentity(inviteName, invitePhone)) return setError(copy.auth.inviteInvalid)
      const { data, error } = await supabase.rpc('validate_invite', {
        p_code: code, p_name: normalizeInviteName(inviteName), p_phone: normalizeInvitePhone(invitePhone),
      })
      if (error) throw new Error(copy.auth.failure)
      if (data !== true) return setError(copy.auth.inviteInvalid)
      setVerifiedInvite(code)
    } catch { setError(copy.auth.failure) }
    finally { setBusy(false) }
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    if (mode === 'signup' && !verifiedInvite) return setError(copy.auth.inviteRequired)
    const fallback = mode === 'signin' ? copy.auth.signinFailed : copy.auth.signupFailed
    setBusy(true)
    setError(null)
    try {
      const { error } =
        mode === 'signin'
          ? await supabase.auth.signInWithPassword({ email, password })
          : await supabase.auth.signUp({ email, password, options: { data: {
            invite_code: verifiedInvite!, invite_name: normalizeInviteName(inviteName), invite_phone: normalizeInvitePhone(invitePhone),
          } } })
      if (error) setError(getAuthErrorMessage(error, fallback))
      else if (mode === 'signup') {
        const { data } = await supabase.auth.getSession()
        if (data.session) navigate('/', { replace: true })
        else { setMessage(copy.auth.signupSuccess); setMode('signin'); setVerifiedInvite(null); setPassword('') }
      } else navigate('/', { replace: true })
    } catch { setError(copy.auth.failure) }
    finally { setBusy(false) }
  }

  return (
    <div className="mx-auto flex max-w-md flex-col px-6 py-10">
      <img src="/pet/stage-1.svg" alt="" width={96} height={96} className="mx-auto" />
      <h1 className="mt-4 text-center text-2xl font-bold">{copy.appName}</h1>
      <p className="mt-1 text-center text-sm text-muted">{copy.tagline}</p>

      <h2 className="mt-8 text-xl font-bold">{mode === 'signup' ? verifiedInvite ? copy.auth.signup : copy.auth.inviteTitle : copy.auth.signin}</h2>
      {mode === 'signup' && !verifiedInvite ? (
        <>
          <p className="mt-2 text-sm leading-relaxed text-muted">{copy.auth.inviteGuide}</p>
          {isLocalDemo && <div className="mt-3 space-y-2 rounded-xl border border-line bg-leaf/10 p-3">
            <p className="text-sm font-semibold text-leaf-dark">{copy.demo.inviteHint}</p>
            <p className="text-xs leading-relaxed text-muted">{copy.demo.inviteHelp}</p>
            <button type="button" disabled={busy} onClick={() => {
              setInvite('DEMO01'); setInviteName(copy.demo.inviteName); setInvitePhone(copy.demo.invitePhone)
              setVerifiedInvite(null); setError(null)
            }} className="w-full rounded-xl border border-leaf bg-white px-3 py-3 text-sm font-semibold text-leaf-dark disabled:opacity-50">{copy.demo.fillInvite}</button>
          </div>}
          <form onSubmit={checkInvite} className="mt-5 space-y-3">
            <label className="block text-sm">{copy.auth.inviteLabel}
              <input required minLength={6} maxLength={6} pattern="[A-Za-z0-9]{6}" autoCapitalize="characters" autoComplete="off" spellCheck={false}
                {...authInputMessages(copy.auth.inviteCodeFormat)}
                value={invite} onChange={e => { setInvite(e.target.value.toUpperCase().trim()); setError(null) }} placeholder={copy.auth.invitePlaceholder}
                className="mt-1 w-full rounded-xl border border-line bg-white px-4 py-3 tracking-widest" />
            </label>
            <label className="block text-sm">{copy.auth.inviteName}
              <input required maxLength={80} autoComplete="name" value={inviteName}
                onChange={e => { setInviteName(e.target.value); setError(null) }}
                className="mt-1 w-full rounded-xl border border-line bg-white px-4 py-3" />
            </label>
            <label className="block text-sm">{copy.auth.invitePhone}
              <input required type="tel" maxLength={25} autoComplete="tel" placeholder={copy.auth.phonePlaceholder} value={invitePhone}
                onChange={e => { setInvitePhone(e.target.value); setError(null) }}
                className="mt-1 w-full rounded-xl border border-line bg-white px-4 py-3" />
            </label>
            {error && <p role="alert" className="text-sm text-warn">{error}</p>}
            <button disabled={busy || invite.trim().length !== 6 || !validInviteIdentity(inviteName, invitePhone)} className="w-full rounded-xl bg-leaf py-3 font-semibold text-white disabled:opacity-50">
              {busy ? copy.auth.busy : copy.auth.inviteCheck}
            </button>
          </form>
        </>
      ) : <>
      {mode === 'signup' && <>
        <p role="status" className="mt-2 text-sm text-leaf-dark">{copy.auth.inviteVerified}</p>
        <button disabled={busy} onClick={() => { setVerifiedInvite(null); setError(null); setPassword('') }} className="mt-2 text-left text-sm text-muted underline">{copy.auth.inviteChange}</button>
      </>}
      {isLocalDemo && <p className="mt-2 text-sm leading-relaxed text-muted">{copy.demo.signupGuide}</p>}
      {message && <p role="status" className="mt-2 text-sm text-leaf-dark">{message}</p>}
      <form onSubmit={submit} className="mt-5 space-y-3">
        <label className="block text-sm">
          {copy.auth.email}
        <input
          type="email" required autoComplete="email" placeholder="hello@example.com" value={email}
          {...authInputMessages(copy.auth.emailRequired, copy.auth.invalidEmail)}
          onChange={(e) => setEmail(e.target.value)}
          className="mt-1 w-full rounded-xl border border-line bg-white px-4 py-3"
        />
        </label>
        <label className="block text-sm">
          {copy.auth.password}
        <input
          type="password" required minLength={6} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} value={password}
          {...authInputMessages(copy.auth.passwordRequired, copy.auth.passwordTooShort)}
          onChange={(e) => setPassword(e.target.value)}
          className="mt-1 w-full rounded-xl border border-line bg-white px-4 py-3"
        />
        </label>
        {error && <p role="alert" className="text-sm text-warn">{error}</p>}
        <button disabled={busy} className="w-full rounded-xl bg-leaf py-3 font-semibold text-white disabled:opacity-50">
          {busy ? copy.auth.busy : mode === 'signin' ? copy.auth.signin : copy.auth.submit}
        </button>
      </form>
      {mode === 'signin' && !isLocalDemo && Capacitor.isNativePlatform() &&
        <p className="mt-3 text-sm text-muted">{copy.auth.resetOnWeb}</p>}
      {mode === 'signin' && !isLocalDemo && !Capacitor.isNativePlatform() && <button disabled={busy} onClick={async () => {
        if (!email.trim()) { setError(copy.auth.emailRequired); return }
        setBusy(true); setError(null); setMessage(null)
        try {
          const result = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${window.location.origin}/set-password` })
          if (result.error) setError(getAuthErrorMessage(result.error, copy.auth.resetFailed))
          else setMessage(copy.auth.resetSent)
        } catch { setError(copy.auth.failure) }
        finally { setBusy(false) }
      }} className="mt-3 text-left text-sm text-leaf-dark underline disabled:opacity-40">{copy.auth.reset}</button>}
      </>}
      <button
        disabled={busy}
        onClick={() => { setMode(mode === 'signin' ? 'signup' : 'signin'); setError(null); setMessage(null); setVerifiedInvite(null); setPassword('') }}
        className="mt-4 text-sm text-muted underline"
      >
        {mode === 'signin' ? copy.auth.first : copy.auth.existing}
      </button>
    </div>
  )
}
