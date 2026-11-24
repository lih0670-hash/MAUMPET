import type { Report } from '../lib/types'
import { copy } from '../copy'
import MoodChart from './MoodChart'
import { moodTimelineRange } from '../lib/mood-timeline'
import { todayKST } from '../lib/data'

export const REPORT_FIELDS = [
  { key: 'mood', label: '기분 흐름' },
  { key: 'emotions', label: '자주 고른 감정' },
  { key: 'missions', label: '미션 수행' },
  { key: 'summary', label: '요약 문장' },
] as const

// 내담자 확인 화면과 상담사 화면이 같은 모양을 쓴다.
// 상담사 화면(forCounselor)에서는 내담자가 숨긴 항목을 아예 그리지 않는다.
export default function ReportView({ report, forCounselor = false }: { report: Report; forCounselor?: boolean }) {
  const s = report.stats
  const range = moodTimelineRange(s, todayKST())
  const show = (k: string) => !(forCounselor && report.hidden_fields.includes(k))

  return (
    <div className="space-y-4 text-sm">
      <p className="text-muted">
        {range.start} ~ {range.end} · 기록한 날 {s.days_recorded}일 / {range.days}일
      </p>

      {show('mood') && (
        <section>
          <p className="mb-2 font-semibold">{copy.moodChart.title}</p>
          <MoodChart stats={s} />
        </section>
      )}

      {show('emotions') && (
        <section>
          <p className="mb-1 font-semibold">자주 고른 감정</p>
          <p>{s.top_emotions.map((e) => `${e.tag} ${e.count}회`).join(' · ') || '없음'}</p>
        </section>
      )}

      {show('missions') && (
        <section>
          <p className="mb-1 font-semibold">미션 수행</p>
          <p>{s.missions.map((m) => `${m.title} ${m.count}회`).join(' · ') || '없음'}</p>
        </section>
      )}

      {show('summary') && (report.summary || !forCounselor) && (
        <section>
          <p className="mb-1 font-semibold">{copy.report.summaryTitle}</p>
          {report.summary
            ? <p className="whitespace-pre-line">{report.summary}</p>
            : <p className="text-muted">{copy.report.summaryUnavailable}</p>}
        </section>
      )}

      {report.client_note && (
        <section className="rounded-xl bg-leaf/10 p-3">
          <p className="mb-1 font-semibold">상담에서 말하고 싶은 것</p>
          <p className="whitespace-pre-line">{report.client_note}</p>
        </section>
      )}
    </div>
  )
}
