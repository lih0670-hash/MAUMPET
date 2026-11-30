import { copy } from '../copy'
import { useEffect, useRef, useState } from 'react'
import CrisisCard from '../components/CrisisCard'
import ReportView, { REPORT_FIELDS } from '../components/ReportView'
import { AI_API_URL, isLocalDemo, supabase } from '../lib/supabase'
import { useClientData } from '../lib/data'
import { daysUntil } from '../lib/calendar'
import { isPresentation } from '../lib/presentation'
import type { Report as ReportT } from '../lib/types'

// 상담 전 리포트: 만들기(AI 서비스) → 확인·숨기기·메모 → 공유
export default function Report() {
  const { season, loading } = useClientData()
  const [report, setReport] = useState<ReportT | null>(null)
  const [hidden, setHidden] = useState<string[]>([])
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [saving, setSaving] = useState(false)
  const inFlight = useRef(false)
  const draftAvailable = isLocalDemo || Boolean(AI_API_URL)

  useEffect(() => {
    let current = true
    setReport(null)
    setHidden([])
    setNote('')
    if (!season) return
    supabase.from('reports').select('*').eq('season_id', season.id).maybeSingle().then(({ data }) => {
      if (!current) return
      const r = data as ReportT | null
      setReport(r)
      setHidden(r?.hidden_fields ?? [])
      setNote(r?.client_note ?? '')
    })
    return () => { current = false }
  }, [season])

  async function draft() {
    if (!season || !draftAvailable || inFlight.current) return
    inFlight.current = true
    setBusy(true)
    try {
      if (report?.shared_at) {
        const { error } = await supabase.rpc('review_report', {
          p_report: report.id, p_hidden: hidden, p_note: note, p_summary: null, p_share: false,
        })
        if (error) throw new Error(error.message)
        setReport({ ...report, shared_at: null })
      }
      if (isLocalDemo) {
        const { data, error } = await supabase.rpc('draft_report', { p_season: season.id })
        if (error) throw new Error(error.message)
        setReport(data as ReportT)
        setHidden((data as ReportT).hidden_fields)
        setNote((data as ReportT).client_note ?? '')
        return
      }
      const { data: s } = await supabase.auth.getSession()
      const res = await fetch(`${AI_API_URL}/reports/draft`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s.session?.access_token ?? ''}` },
        body: JSON.stringify({ season_id: season.id }),
      })
      if (!res.ok) throw new Error(copy.demo.draftError)
      const { data, error } = await supabase.from('reports').select('*').eq('season_id', season.id).single()
      if (error) throw new Error(error.message)
      setReport(data as ReportT)
      setHidden((data as ReportT).hidden_fields)
      setNote((data as ReportT).client_note ?? '')
    } catch (error) {
      alert(error instanceof Error ? error.message : copy.demo.draftError)
    } finally {
      setBusy(false)
      inFlight.current = false
    }
  }

  async function save(share: boolean) {
    if (!report || inFlight.current) return
    if (share && report.stats.source_stale) return alert(copy.report.staleShare)
    inFlight.current = true
    setSaving(true)
    try {
      const { error } = await supabase.rpc('review_report', {
      p_report: report.id, p_hidden: hidden, p_note: note, p_summary: null, p_share: share,
    })
      if (error) return alert(error.message)
      setReport({ ...report, hidden_fields: hidden, client_note: note, shared_at: share ? new Date().toISOString() : null })
    } catch (error) {
      alert(error instanceof Error ? error.message : copy.demo.draftError)
    } finally {
      inFlight.current = false
      setSaving(false)
    }
  }

  if (loading) return <p className="text-muted">불러오는 중…</p>
  if (!season) return <p className="text-muted">홈에서 다음 상담일을 먼저 정해 주세요.</p>

  const dday = daysUntil(season.next_session_date)
  const canDraft = isLocalDemo || import.meta.env.DEV || (dday !== null && dday <= 2) // 개발 중에는 언제나 가능

  return (
    <div className="space-y-5">
      <h1 className="text-lg font-bold">상담 전 리포트</h1>
      <p className="text-sm leading-relaxed text-muted">{isPresentation ? copy.presentation.reportGuide : copy.report.summarySource}</p>

      {!report && (
        <div className="rounded-2xl bg-white p-5 text-sm">
          <p>{!draftAvailable ? copy.reportDraftUnavailable : isPresentation ? copy.presentation.reportDraftGuide : isLocalDemo ? copy.demo.reportGuide : '상담 이틀 전부터 이번 시즌 기록을 정리할 수 있어요.'}</p>
          {draftAvailable && (
            <button disabled={!canDraft || busy} onClick={draft}
              className="mt-4 w-full rounded-xl bg-leaf py-3 font-semibold text-white disabled:opacity-40">
              {busy ? '정리하는 중… (최대 1분)' : '리포트 만들기'}
            </button>
          )}
        </div>
      )}

      {report && (
        <>
          {report.safety_flag && <CrisisCard onClose={() => {}} />}
          <div className="rounded-2xl bg-white p-5"><ReportView report={{ ...report, client_note: note }} /></div>

          <section className="space-y-2 rounded-2xl bg-white p-5 text-sm">
            {report.stats.source_stale && <p role="status" className="font-semibold text-leaf-dark">{copy.report.stale}</p>}
            <p className="text-muted">{isPresentation ? copy.presentation.rebuildGuide : copy.report.rebuildGuide}</p>
            {draftAvailable ? <button disabled={busy || saving} onClick={draft}
              className="min-h-11 w-full rounded-xl border border-line px-4 py-3 font-semibold text-leaf-dark disabled:opacity-40">
              {busy ? copy.report.rebuilding : copy.report.rebuild}
            </button> : <p className="text-muted">{copy.report.rebuildingUnavailable}</p>}
          </section>

          <section className="rounded-2xl bg-white p-5 text-sm">
            <p className="mb-2 font-semibold">상담사에게 보여주지 않을 항목</p>
            {REPORT_FIELDS.map((f) => (
              <label key={f.key} className="flex gap-2 py-1">
                <input type="checkbox" checked={hidden.includes(f.key)}
                  onChange={(e) => setHidden(e.target.checked ? [...hidden, f.key] : hidden.filter((h) => h !== f.key))} />
                {f.label} 숨기기
              </label>
            ))}
            {report.summary && <p className="mt-1 text-xs text-muted">{copy.report.summarySharing}</p>}
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={500}
              placeholder="다음 상담에서 말하고 싶은 것" className="mt-3 w-full rounded-xl border border-line p-3" />
            <p className="mt-2 text-xs text-muted">한 줄 기록 원문은 공유되지 않아요.</p>
          </section>

          {report.shared_at ? (
            <button disabled={busy || saving} onClick={() => save(false)} className="w-full rounded-xl border border-line bg-white py-3 disabled:opacity-40">
              {saving ? copy.report.saveBusy : isLocalDemo ? copy.demo.unshare : '공유 취소 (상담사가 더 이상 볼 수 없어요)'}
            </button>
          ) : (
            <button disabled={busy || saving || report.stats.source_stale} onClick={() => save(true)} className="w-full rounded-xl bg-leaf py-3 font-semibold text-white disabled:opacity-40">
              {saving ? copy.report.saveBusy : isPresentation ? copy.presentation.share : isLocalDemo ? copy.demo.share : '상담사에게 공유하기'}
            </button>
          )}

          {isPresentation && report.shared_at && (
            <details className="rounded-2xl border border-line bg-white p-5">
              <summary className="cursor-pointer text-sm font-semibold">{copy.presentation.simulatedShareTitle}</summary>
              <p className="my-3 text-xs text-muted">{copy.presentation.shareGuide}</p>
              <ReportView report={report} forCounselor />
            </details>
          )}
        </>
      )}
    </div>
  )
}
