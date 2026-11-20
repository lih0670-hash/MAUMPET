import { useEffect, useRef, useState } from 'react'
import { copy } from '../copy'

export default function BreathingExercise({ onFinish, busy }: { onFinish: (elapsed: number) => void; busy: boolean }) {
  const [elapsed, setElapsed] = useState(0)
  const [running, setRunning] = useState(false)
  const accumulated = useRef(0)
  const started = useRef(0)
  useEffect(() => {
    if (!running) return
    started.current = performance.now()
    const update = () => {
      const seconds = Math.min(180, accumulated.current + (performance.now() - started.current) / 1000)
      setElapsed(seconds)
      if (seconds >= 180) { accumulated.current = 180; setRunning(false) }
    }
    const pause = () => {
      if (document.hidden) {
        accumulated.current = Math.min(180, accumulated.current + (performance.now() - started.current) / 1000)
        setElapsed(accumulated.current); setRunning(false)
      }
    }
    const timer = window.setInterval(update, 200)
    document.addEventListener('visibilitychange', pause)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', pause) }
  }, [running])
  function toggle() {
    if (running) accumulated.current = Math.min(180, accumulated.current + (performance.now() - started.current) / 1000)
    setRunning(!running)
  }
  const done = elapsed >= 180
  const inhale = Math.floor(elapsed) % 10 < 4
  return <div className="space-y-4 rounded-2xl border border-line bg-paper p-4 text-center">
    <h3 className="font-semibold">{copy.breathing.title}</h3>
    <p className="text-sm leading-relaxed text-muted">{copy.breathing.guide}</p>
    <div className={`mx-auto flex h-32 w-32 items-center justify-center rounded-full border-4 border-leaf/30 bg-leaf/10 p-3 text-sm font-semibold text-leaf-dark motion-safe:transition-transform motion-safe:duration-[3500ms] ${running && inhale ? 'scale-110' : 'scale-100'}`}>
      {done ? copy.breathing.done : running ? inhale ? copy.breathing.inhale : copy.breathing.exhale : elapsed > 0 ? copy.breathing.paused : copy.breathing.ready}
    </div>
    <p className="font-mono text-2xl tabular-nums" aria-label={copy.breathing.progress(Math.ceil(180 - elapsed))}>
      {Math.floor(Math.ceil(180 - elapsed) / 60)}:{String(Math.ceil(180 - elapsed) % 60).padStart(2, '0')}
    </p>
    <progress className="h-2 w-full accent-leaf" max={180} value={elapsed} aria-label={copy.breathing.title} />
    {done ? <button disabled={busy} onClick={() => onFinish(180)} className="w-full rounded-xl bg-leaf py-3 font-semibold text-white disabled:opacity-40">{copy.missions.finish}</button>
      : <button onClick={toggle} className="w-full rounded-xl bg-leaf py-3 font-semibold text-white">{running ? copy.breathing.pause : elapsed > 0 ? copy.breathing.resume : copy.breathing.start}</button>}
    <p className="text-xs text-muted">{copy.breathing.background}</p>
  </div>
}
