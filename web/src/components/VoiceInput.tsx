import { useEffect, useRef, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { copy } from '../copy'

interface Recognition {
  lang: string; interimResults: boolean; continuous: boolean
  onresult: ((event: { results: { [index: number]: { [index: number]: { transcript: string } }; length: number } }) => void) | null
  onerror: (() => void) | null; onend: (() => void) | null
  start(): void; stop(): void; abort(): void
}
type VoiceWindow = Window & { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition }

export default function VoiceInput({ onText, disabled = false }: { onText: (text: string) => void; disabled?: boolean }) {
  const [consent, setConsent] = useState(false)
  const [listening, setListening] = useState(false)
  const [error, setError] = useState(false)
  const recognition = useRef<Recognition | null>(null)
  const callback = useRef(onText)
  callback.current = onText
  const voiceWindow = window as VoiceWindow
  const Constructor = voiceWindow.SpeechRecognition ?? voiceWindow.webkitSpeechRecognition
  const supported = Boolean(Constructor) && !Capacitor.isNativePlatform()
  useEffect(() => () => {
    if (recognition.current) {
      recognition.current.onresult = null
      recognition.current.onerror = null
      recognition.current.onend = null
      recognition.current.abort()
    }
  }, [])
  function start() {
    if (!Constructor || disabled || recognition.current) return
    const input = new Constructor()
    input.lang = 'ko-KR'; input.interimResults = false; input.continuous = false
    input.onresult = event => {
      const text = Array.from({ length: event.results.length }, (_, i) => event.results[i][0].transcript).join(' ')
      callback.current(text)
    }
    input.onerror = () => { setError(true); setListening(false) }
    input.onend = () => { recognition.current = null; setListening(false) }
    recognition.current = input
    setError(false); setConsent(false)
    try { input.start(); setListening(true) }
    catch { recognition.current = null; setListening(false); setError(true) }
  }
  if (!supported) return <p className="text-xs leading-relaxed text-muted">{copy.voice.fallback}</p>
  return <div className="space-y-2 text-xs">
    {consent ? <div className="space-y-3 rounded-xl border border-line bg-paper p-3">
      <p>{copy.voice.guide}</p>
      <button disabled={disabled} onClick={start} className="rounded-lg bg-leaf px-3 py-2 font-semibold text-white">{copy.voice.start}</button>
      <button onClick={() => setConsent(false)} className="ml-2 underline">{copy.voice.cancel}</button>
    </div> : <button disabled={disabled} onClick={() => listening ? recognition.current?.stop() : setConsent(true)} className="rounded-lg border border-line bg-white px-3 py-2 disabled:opacity-40">
      {listening ? copy.voice.stop : copy.voice.open}
    </button>}
    {listening && <p role="status" className="text-leaf-dark">{copy.voice.listening}</p>}
    {error && <p role="alert" className="text-warn">{copy.voice.error}</p>}
  </div>
}
