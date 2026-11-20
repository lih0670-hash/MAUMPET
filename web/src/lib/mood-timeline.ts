import type { ReportStats } from './types'

// An active season may continue past its planned consultation date. Include every saved record.
export function moodTimelineRange(stats: ReportStats, today: string) {
  const recorded = stats.mood_by_day.map(record => record.day)
  const start = [stats.period.start, ...recorded].sort()[0]
  const plannedEnd = stats.period.end && stats.period.end < today ? stats.period.end : today
  const end = [start, plannedEnd, ...recorded].sort().at(-1) ?? start
  const days = Math.max(1, Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000) + 1)
  return { start, end, days }
}
