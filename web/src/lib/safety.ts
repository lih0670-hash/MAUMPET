// 위기 표현 1차 감지 (저장 직후 바로 안내하기 위해 화면에서 확인).
// ai/app/safety.py 와 같은 목록을 유지한다. 상담사 검수 후 확정.
const CRISIS_KEYWORDS = [
  '죽고 싶', '죽고싶', '자살', '자해', '사라지고 싶', '사라지고싶',
  '살기 싫', '살기싫', '끝내고 싶', '목숨', '없어지고 싶',
]

export function hasCrisisSignal(text: string | null | undefined): boolean {
  if (!text) return false
  const compact = text.replace(/\s/g, '')
  return CRISIS_KEYWORDS.some((k) => compact.includes(k.replace(/\s/g, '')))
}
