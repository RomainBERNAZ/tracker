import { describe, expect, it } from 'vitest'
import type { Challenge } from '../api'
import { getChallengeProgress } from './challengeProgress'

function challenge(currentValue: number | null): Challenge {
  return {
    id: 1,
    metric: 'cev_cumulative',
    target: 100,
    duration_days: 10,
    started_at: '2026-01-01T00:00:00.000Z',
    ends_at: '2026-01-11T00:00:00.000Z',
    created_at: '2026-01-01T00:00:00.000Z',
    current_value: currentValue,
    tournament_count: 2,
    adjusted_all_in_count: 0,
  }
}

describe('challenge progress', () => {
  it('keeps elapsed time and objective progress as separate percentages', () => {
    const progress = getChallengeProgress(challenge(10), Date.parse('2026-01-02T00:00:00.000Z'))

    expect(progress.timePercent).toBe(10)
    expect(progress.goalPercent).toBe(10)
    expect(progress.isActive).toBe(true)
    expect(progress.daysRemaining).toBe(9)
  })

  it('clamps negative and over-target objective progress without changing the displayed value', () => {
    expect(getChallengeProgress(challenge(-25), Date.parse('2026-01-02T00:00:00.000Z')).goalPercent).toBe(0)
    const achieved = getChallengeProgress(challenge(150), Date.parse('2026-01-02T00:00:00.000Z'))
    expect(achieved.goalPercent).toBe(100)
    expect(achieved.goalReached).toBe(true)
  })

  it('leaves goal progress unavailable when the chosen metric has no calculable value', () => {
    const progress = getChallengeProgress(challenge(null), Date.parse('2026-01-12T00:00:00.000Z'))

    expect(progress.goalPercent).toBeNull()
    expect(progress.goalReached).toBe(false)
    expect(progress.isActive).toBe(false)
  })
})
