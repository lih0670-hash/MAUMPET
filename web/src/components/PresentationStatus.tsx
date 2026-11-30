import { useEffect, useRef, useState } from 'react'
import { copy } from '../copy'
import { presentationEvents, presentationRecorded, presentationRecording, recordPresentationCompletion } from '../lib/presentation'
import { demoClient } from '../lib/supabase'

type Count = 'idle' | 'sending' | 'saved' | 'pending'

export default function PresentationStatus() {
  const config = copy.presentation
  const [count, setCount] = useState<Count>('idle')
  const inFlight = useRef(false)

  async function record() {
    if (inFlight.current) return
    inFlight.current = true
    setCount('sending')
    try {
      await recordPresentationCompletion()
      setCount('saved')
    } catch {
      setCount('pending')
    } finally {
      inFlight.current = false
    }
  }

  useEffect(() => {
    if (!presentationRecording || !demoClient) return
    try {
      if (demoClient.practiceCompleted()) setCount(presentationRecorded() ? 'saved' : 'pending')
    } catch { /* The session provider displays storage failures. */ }

    const complete = () => { void record() }
    presentationEvents.addEventListener('complete', complete)
    return () => presentationEvents.removeEventListener('complete', complete)
  }, [])

  return (
    <aside className="text-right text-xs text-muted">
      <p>{config.privacy}{presentationRecording && ` ${config.counting}`}</p>
      {count === 'sending' && <p role="status">{config.saving}</p>}
      {count === 'saved' && <p role="status">{config.recorded}</p>}
      {count === 'pending' && (
        <p role="status">
          {config.pending}{' '}
          <button type="button" className="min-h-10 text-leaf-dark underline" onClick={() => void record()}>{config.retry}</button>
        </p>
      )}
    </aside>
  )
}
