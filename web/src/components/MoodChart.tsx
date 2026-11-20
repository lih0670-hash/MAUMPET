import { useState } from 'react'
import { copy } from '../copy'
import { todayKST } from '../lib/data'
import type { ReportStats } from '../lib/types'
import { moodTimelineRange } from '../lib/mood-timeline'

export default function MoodChart({ stats }: { stats: ReportStats }) {
  const [selected, setSelected] = useState<string | null>(null)
  const records = [...stats.mood_by_day].sort((a, b) => a.day.localeCompare(b.day))
  if (!records.length) return <p className="rounded-xl bg-paper p-4 text-muted">{copy.moodChart.empty}</p>
  const { start, end, days } = moodTimelineRange(stats, todayKST())
  const dayOffset = (day: string) => Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000)
  const x = (day: string) => 18 + (dayOffset(day) / Math.max(days - 1, 1)) * 264
  const y = (mood: number) => 16 + (5 - mood) * 38
  const current = records.find(record => record.day === selected) ?? records[records.length - 1]
  return <div className="space-y-3">
    <p className="text-xs leading-relaxed text-muted">{copy.moodChart.guide}</p>
    <div className="grid grid-cols-[68px_minmax(0,1fr)] gap-1 rounded-xl bg-paper p-2">
      <div className="relative h-[200px] text-[10px] text-muted" aria-hidden="true">
        {[...copy.moods].reverse().map((label, i) => <span key={label} className="absolute right-0" style={{ top: `${(16 + i * 38) / 200 * 100}%`, transform: 'translateY(-50%)' }}>{label}</span>)}
      </div>
      <svg className="h-[200px] w-full overflow-visible" viewBox="0 0 300 200" preserveAspectRatio="none" role="group" aria-label={copy.moodChart.title}>
        {[1, 2, 3, 4, 5].map(mood => <line key={mood} x1={0} x2={300} y1={y(mood)} y2={y(mood)} className="stroke-line" />)}
        {records.map((record, i) => {
          const before = records[i - 1]
          return <g key={record.day}>
            {before && dayOffset(record.day) - dayOffset(before.day) === 1 && <line x1={x(before.day)} y1={y(before.mood)} x2={x(record.day)} y2={y(record.mood)} className="stroke-leaf" strokeWidth={2} />}
            <g role="button" tabIndex={0} aria-label={copy.moodChart.label(record.day, copy.moods[record.mood - 1])}
              onClick={() => setSelected(record.day)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setSelected(record.day) } }} className="cursor-pointer">
              <circle cx={x(record.day)} cy={y(record.mood)} r={12} fill="transparent" />
              <circle cx={x(record.day)} cy={y(record.mood)} r={current.day === record.day ? 6 : 4} className="fill-leaf-dark" />
            </g>
          </g>
        })}
      </svg>
      <div />
      <div className="flex justify-between text-[10px] text-muted"><span>{start.slice(5).replace('-', '/')}</span><span>{end.slice(5).replace('-', '/')}</span></div>
    </div>
    <p className="text-xs text-muted">{copy.moodChart.gaps}</p>
    <div className="flex gap-2 overflow-x-auto pb-2" aria-label={copy.moodChart.title}>
      {records.map(record => <button key={record.day} aria-pressed={current.day === record.day} onClick={() => setSelected(record.day)}
        aria-label={copy.moodChart.label(record.day, copy.moods[record.mood - 1])}
        className="shrink-0 rounded-lg border border-line px-3 py-2 text-xs aria-pressed:border-leaf aria-pressed:bg-leaf/10">
        {record.day.slice(5).replace('-', '/')}
      </button>)}
    </div>
    <p role="status" className="rounded-xl bg-leaf/10 p-3 text-sm font-semibold text-leaf-dark">{copy.moodChart.label(current.day, copy.moods[current.mood - 1])}</p>
    <details className="text-xs">
      <summary className="cursor-pointer py-2 text-leaf-dark underline">{copy.moodChart.details}</summary>
      <table className="w-full text-left"><thead><tr><th className="py-2">{copy.moodChart.date}</th><th>{copy.moodChart.mood}</th></tr></thead>
        <tbody>{records.map(record => <tr key={record.day} className="border-t border-line"><td className="py-2">{record.day}</td><td>{copy.moods[record.mood - 1]}</td></tr>)}</tbody>
      </table>
    </details>
  </div>
}
