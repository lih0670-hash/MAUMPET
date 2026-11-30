import type { DemoCompletion } from './types'

export const presentationPath = '/demo'
export const isPresentation = window.location.pathname === presentationPath
  || window.location.pathname.startsWith(presentationPath + '/')
export const presentationOpen = import.meta.env.VITE_MAUMPET_DEMO_OPEN === 'true'
  || (import.meta.env.DEV && import.meta.env.VITE_MAUMPET_DEMO_OPEN !== 'false')
export const presentationRecording = import.meta.env.VITE_MAUMPET_DEMO_RECORDING_ENABLED === 'true'
export const presentationEvents = new EventTarget()

const prefix = 'maumpet.presentation.v1.'
const completionKey = prefix + 'completion'
const recordedKey = prefix + 'recorded'

export const presentationStorage = {
  getItem: (key: string) => localStorage.getItem(prefix + key),
  setItem: (key: string, value: string) => localStorage.setItem(prefix + key, value),
}

export function presentationRecorded() {
  const id = localStorage.getItem(completionKey)
  return Boolean(id && id === localStorage.getItem(recordedKey))
}

function getCompletionId() {
  const existing = localStorage.getItem(completionKey)
  if (existing) return existing
  const id = crypto.randomUUID()
  localStorage.setItem(completionKey, id)
  return id
}

export async function recordPresentationCompletion() {
  if (presentationRecorded()) return
  const id = navigator.locks
    ? await navigator.locks.request(completionKey, getCompletionId)
    : getCompletionId()
  const completion: Pick<DemoCompletion, 'completion_id'> = { completion_id: id }
  const response = await fetch('/.netlify/functions/maumpet-demo-completion', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(completion),
    signal: AbortSignal.timeout(8000),
  })
  if (response.status !== 204) throw new Error('Completion request failed')
  localStorage.setItem(recordedKey, id)
}
