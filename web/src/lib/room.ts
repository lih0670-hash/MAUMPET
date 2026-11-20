// 방 안의 고정 자리(%) — items.slot 값과 이름을 맞춘다.
// 디자인 담당이 방 배경을 그리면 좌표만 조정한다.
export const ROOM_SLOTS: Record<string, { left: number; top: number; size: number }> = {
  desk: { left: 12, top: 52, size: 18 },
  floor: { left: 30, top: 78, size: 16 },
  sofa: { left: 62, top: 60, size: 18 },
  wall: { left: 18, top: 14, size: 18 },
  shelf: { left: 70, top: 22, size: 14 },
  table: { left: 46, top: 58, size: 14 },
  window: { left: 44, top: 10, size: 16 },
}

export function daysUntil(dateStr: string | null): number | null {
  if (!dateStr) return null
  const today = new Date(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' }))
  return Math.round((new Date(dateStr).getTime() - today.getTime()) / 86_400_000)
}
