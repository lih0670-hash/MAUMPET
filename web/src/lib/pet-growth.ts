import type { PetStage } from './types'

// 표시용 기준. 보상·성장 판정은 DB의 stage_for(데모에서는 어댑터)가 담당한다.
export const STAGE_XP = [0, 100, 300, 450, 600, 800, 1000, 1250, 1500, 1800] as const
export function stageFor(xp: number): PetStage {
  return Math.max(1, STAGE_XP.filter(start => xp >= start).length) as PetStage
}
export function growthProgress(stage: PetStage, xp: number) {
  const start = STAGE_XP[stage - 1], goal = stage === 10 ? null : STAGE_XP[stage]
  return { goal, remaining: goal === null ? 0 : Math.max(0, goal - xp),
    percent: goal === null ? 100 : Math.min(100, Math.max(0, (xp - start) / (goal - start) * 100)) }
}
