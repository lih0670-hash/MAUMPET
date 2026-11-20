import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useSession } from '../lib/session'
import { copy } from '../copy'
import { authInputMessages, getAuthErrorMessage } from '../lib/auth-errors'
import LogoutButton from '../components/LogoutButton'

// 가입 직후 1회: 닉네임, 펫 이름, 동의. 상담사 연결은 onboard에서 예약된 초대코드로 처리한다.
export default function Onboarding() {
  const { reloadProfile } = useSession()
  const navigate = useNavigate()
  const [nickname, setNickname] = useState('')
  const [petName, setPetName] = useState('')
  const [agreeService, setAgreeService] = useState(false)
  const [agreeSensitive, setAgreeSensitive] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    try {
      const { error } = await supabase.rpc('onboard', {
        p_nickname: nickname,
        p_pet_name: petName,
        p_sensitive_consent: agreeService && agreeSensitive,
      })
      if (error) return setError(getAuthErrorMessage(error, copy.auth.onboardingFailed))
      await reloadProfile()
      navigate('/', { replace: true })
    } catch { setError(copy.auth.onboardingFailed) }
  }

  return (
    <form onSubmit={submit} className="mx-auto max-w-md space-y-4 px-6 py-10">
      <header className="flex items-start justify-between gap-3">
        <h1 className="pt-2 text-xl font-bold">반가워요!</h1>
        <LogoutButton />
      </header>
      <label className="block">
        <span className="text-sm text-muted">닉네임 (실명 대신)</span>
        <input required maxLength={20} value={nickname} {...authInputMessages(copy.auth.nicknameRequired)} onChange={(e) => setNickname(e.target.value)}
          className="mt-1 w-full rounded-xl border border-line bg-white px-4 py-3" />
      </label>
      <label className="block">
        <span className="text-sm text-muted">펫 이름</span>
        <input required maxLength={12} value={petName} {...authInputMessages(copy.auth.petNameRequired)} onChange={(e) => setPetName(e.target.value)}
          className="mt-1 w-full rounded-xl border border-line bg-white px-4 py-3" />
      </label>
      <label className="flex gap-2 text-sm">
        <input type="checkbox" checked={agreeService} onChange={(e) => setAgreeService(e.target.checked)} />
        {copy.consent.service}
      </label>
      <label className="flex gap-2 text-sm">
        <input type="checkbox" checked={agreeSensitive} onChange={(e) => setAgreeSensitive(e.target.checked)} />
        {copy.consent.sensitive}
      </label>
      {error && <p role="alert" className="text-sm text-warn">{error}</p>}
      <button disabled={!agreeService || !agreeSensitive}
        className="w-full rounded-xl bg-leaf py-3 font-semibold text-white disabled:opacity-40">
        시작하기
      </button>
    </form>
  )
}
