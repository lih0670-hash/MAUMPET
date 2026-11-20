import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import CrisisCard from '../components/CrisisCard'
import Pet from '../components/Pet'
import { supabase } from '../lib/supabase'
import { hasCrisisSignal } from '../lib/safety'
import type { PetState } from '../lib/types'
import { copy } from '../copy'
import VoiceInput from '../components/VoiceInput'

// 마음 체크: 기분 5단계 → 감정 태그 1~3개 → 한 줄(선택). 1분 안에 끝나야 한다.
export default function CheckIn() {
  const nav = useNavigate()
  const [mood, setMood] = useState<number | null>(null)
  const [tags, setTags] = useState<string[]>([])
  const [note, setNote] = useState('')
  const [result, setResult] = useState<PetState | null>(null)
  const [crisis, setCrisis] = useState(false)
  const [busy, setBusy] = useState(false)
  const [response, setResponse] = useState(copy.checkIn.responses[0])

  function toggleTag(t: string) {
    setTags((prev) => (prev.includes(t) ? prev.filter((x) => x !== t) : prev.length < 3 ? [...prev, t] : prev))
  }

  async function submit() {
    if (!mood || busy) return
    setBusy(true)
    const { data, error } = await supabase.rpc('submit_check_in', { p_mood: mood, p_tags: tags, p_note: note })
    setBusy(false)
    if (error) return alert(error.message)
    setResult(data as PetState)
    setResponse(copy.checkIn.responses[Math.floor(Math.random() * copy.checkIn.responses.length)])
    setCrisis(hasCrisisSignal(note))
    setMood(null)
    setTags([])
    setNote('')
  }

  if (result) {
    return (
      <div className="space-y-6 text-center">
        {crisis && <CrisisCard onClose={() => setCrisis(false)} />}
        <Pet stage={result.stage} happy />
        <p role="status" className="text-lg font-semibold">{copy.checkIn.saved}</p>
        <p className="text-sm leading-relaxed">{response}</p>
        <p className="text-sm text-muted">
          {result.gained_xp > 0 ? `+${result.gained_xp} XP` : '오늘 받을 수 있는 경험치는 다 받았어요'}
        </p>
        <button onClick={() => nav('/missions')} className="w-full rounded-xl bg-leaf py-3 font-semibold text-white">
          미션 하러 가기
        </button>
        <button onClick={() => { setResult(null); setCrisis(false) }} className="w-full rounded-xl border border-line bg-white py-3 font-semibold">
          {copy.checkIn.again}
        </button>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <h1 className="text-lg font-bold">오늘 마음은 어땠나요?</h1>
      <p className="text-sm text-muted">{copy.checkIn.replaceNotice}</p>

      <div className="grid grid-cols-5 gap-2">
        {copy.moods.map((label, i) => (
          <button key={label} aria-pressed={mood === i + 1} onClick={() => setMood(i + 1)}
            className={`rounded-xl border px-1 py-3 text-xs ${mood === i + 1 ? 'border-leaf bg-leaf/15 font-semibold' : 'border-line bg-white'}`}>
            {label}
          </button>
        ))}
      </div>

      <div>
        <p className="mb-2 text-sm text-muted">가까운 감정 (최대 3개)</p>
        <div className="flex flex-wrap gap-2">
          {copy.emotionTags.map((t) => (
            <button key={t} aria-pressed={tags.includes(t)} onClick={() => toggleTag(t)}
              className={`rounded-full border px-3 py-1.5 text-sm ${tags.includes(t) ? 'border-leaf bg-leaf/15' : 'border-line bg-white'}`}>
              {t}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-2">
        <label htmlFor="check-note" className="text-sm font-semibold">{copy.checkIn.noteLabel}</label>
        <p id="check-note-guide" className="text-xs leading-relaxed text-muted">{copy.checkIn.noteGuide}</p>
        <textarea id="check-note" aria-describedby="check-note-guide" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} rows={3}
          placeholder={copy.checkIn.notePlaceholder} className="w-full rounded-xl border border-line bg-white p-3" />
        <VoiceInput onText={text => setNote(previous => `${previous}${previous ? ' ' : ''}${text}`.slice(0, 200))} disabled={busy} />
      </div>

      <button disabled={!mood || busy} onClick={submit}
        className="w-full rounded-xl bg-leaf py-3 font-semibold text-white disabled:opacity-40">
        기록하기
      </button>
    </div>
  )
}
