import type { Challenge } from '../api'

const DAY_MS = 24 * 60 * 60 * 1000

export interface ChallengeProgress {
  timePercent: number | null
  goalPercent: number | null
  isActive: boolean
  goalReached: boolean
  daysRemaining: number
}

function clampPercent(value: number): number {
  return Math.min(100, Math.max(0, value))
}

export function getChallengeProgress(challenge: Challenge, now = Date.now()): ChallengeProgress {
  const start = Date.parse(challenge.started_at)
  const end = Date.parse(challenge.ends_at)
  const validDuration = Number.isFinite(start) && Number.isFinite(end) && end > start
  const isActive = validDuration && now >= start && now < end
  const timePercent = validDuration ? clampPercent(((now - start) / (end - start)) * 100) : null
  const goalReached = challenge.current_value != null && challenge.current_value >= challenge.target
  const goalPercent = challenge.current_value == null
    ? null
    : clampPercent((challenge.current_value / challenge.target) * 100)

  return {
    timePercent,
    goalPercent,
    isActive,
    goalReached,
    daysRemaining: isActive ? Math.ceil((end - now) / DAY_MS) : 0,
  }
}
