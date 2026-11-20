import type { MissionLog } from './client'
import type { Mission } from './types'

export const BREATHING_SECONDS = 90

export function weekStart(day: string): string {
  const date = new Date(day + 'T00:00:00Z')
  date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7)
  return date.toISOString().slice(0, 10)
}

export function missionCompleted(mission: Mission, logs: MissionLog[], day: string, seasonId: string | null): boolean {
  return logs.some(log => log.mission_id === mission.id && (
    mission.kind === 'basic' ? log.day === day :
    mission.kind === 'weekly' ? weekStart(log.day) === weekStart(day) :
    log.season_id === seasonId
  ))
}
