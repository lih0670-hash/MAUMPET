const koreanCalendar = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Seoul', calendar: 'gregory', numberingSystem: 'latn',
  year: 'numeric', month: '2-digit', day: '2-digit',
})

export function todayKST(now = new Date()): string {
  const parts = koreanCalendar.formatToParts(now)
  const year = parts.find(part => part.type === 'year')?.value
  const month = parts.find(part => part.type === 'month')?.value
  const day = parts.find(part => part.type === 'day')?.value
  return `${year}-${month}-${day}`
}

export function daysUntil(date: string | null, now = new Date()): number | null {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null
  const target = new Date(`${date}T00:00:00Z`)
  if (!Number.isFinite(target.getTime()) || target.toISOString().slice(0, 10) !== date) return null
  const today = Date.parse(`${todayKST(now)}T00:00:00Z`)
  return (target.getTime() - today) / 86_400_000
}
