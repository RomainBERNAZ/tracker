import { describe, expect, it } from 'vitest'
import type { TournamentRow } from '../api'
import { multiplierComparison, multiplierResults } from './multiplierComparison'

function tournament(room: TournamentRow['room'], buyIn: number): TournamentRow {
  return {
    id: `${room}-${buyIn}`, room, buy_in_euros: buyIn, rake_euros: 0, player_name: 'Hero',
    prizepool_euros: buyIn * 2, multiplier: 2, finish_position: 1, started_at: '2026-01-01',
    duration_secs: 300, net_eur: buyIn, hand_count: 1, hero_cev_sum: 0,
    all_in_correction_eur: null, adjusted_all_in_count: 0, calculated_all_in_count: 0,
    wsd_cev_sum: 0, sd_cev_sum: 0,
  }
}

describe('multiplier comparison', () => {
  it('weights the correct Betclic models for mixed buy-ins and rooms', () => {
    const result = multiplierComparison([
      tournament('betclic', 0.5), tournament('betclic', 200), tournament('winamax', 2),
    ])
    expect(result.unmodeled).toBe(0)
    expect(result.rows.find((row) => row.mult === 2)?.expectedCount)
      .toBeCloseTo(0.478185 + 0.479337 + 0.5363697)
  })

  it('does not present an incomplete theoretical comparison as a full one', () => {
    const result = multiplierComparison([tournament('betclic', 2), tournament(null, 2)])
    expect(result.unmodeled).toBe(1)
    expect(result.rows.find((row) => row.mult === 2)).toMatchObject({ realCount: 2, expectedCount: null })
  })

  it('shows all available modeled multipliers through x1000 even when none were observed', () => {
    const result = multiplierComparison([tournament('betclic', 2), tournament('betclic', 200)])
    expect(result.rows.map((row) => row.mult)).toEqual([2, 3, 4, 5, 10, 20, 50, 100, 500, 1000])
    expect(result.rows.find((row) => row.mult === 1000)).toEqual({
      mult: 1000, realCount: 0, expectedCount: 0.000005,
    })
  })

  it('retains the available model multipliers when the comparison is incomplete', () => {
    const result = multiplierComparison([tournament('betclic', 2), tournament(null, 2)])
    expect(result.rows.find((row) => row.mult === 1000)).toEqual({
      mult: 1000, realCount: 0, expectedCount: null,
    })
  })

  it('keeps observed multipliers above x1000', () => {
    const result = multiplierComparison([{ ...tournament('betclic', 200), multiplier: 5000 }])
    expect(result.rows.find((row) => row.mult === 5000)).toMatchObject({
      realCount: 1, expectedCount: 0.000001,
    })
  })

  it('calculates results per observed multiplier using paid buy-ins and eligible corrections', () => {
    const first = {
      ...tournament('betclic', 2), buy_in_euros: 1.8, rake_euros: 0.2,
      net_eur: 3, hero_cev_sum: 60, hand_count: 7,
      all_in_correction_eur: 1, adjusted_all_in_count: 1, calculated_all_in_count: 1,
      started_at: '2026-01-01T10:00:00Z', duration_secs: 1800,
    }
    const second = {
      ...first, id: 'second', net_eur: -2, hero_cev_sum: 20, hand_count: 5,
      all_in_correction_eur: null, adjusted_all_in_count: 0, calculated_all_in_count: 0,
      started_at: '2026-01-01T10:15:00Z',
    }
    const other = { ...first, id: 'other', multiplier: 5, net_eur: -2, hero_cev_sum: -30 }
    const rows = multiplierResults([first, second, other])

    expect(rows.map((row) => row.mult)).toEqual([2, 5])
    expect(rows[0]).toMatchObject({
      totalTournaments: 2, totalHands: 12, totalNetEur: 1, avgNetEurPerTournament: 0.5,
      avgCev: 40, roiPct: 25, adjustedNetEur: 2, allInCorrection: 1,
      activeHours: 0.75, hourlyRateEur: 1 / 0.75,
    })
    expect(rows[1]).toMatchObject({ totalTournaments: 1, avgCev: -30, roiPct: -100 })
  })

  it('keeps unavailable EV adjustments and labels incomplete hourly coverage per multiplier', () => {
    const timed = {
      ...tournament('betclic', 2), started_at: '2026-01-01T10:00:00Z', duration_secs: 1800,
    }
    const untimed = { ...timed, id: 'untimed', duration_secs: 0, net_eur: -2 }
    const [row] = multiplierResults([timed, untimed])
    expect(row).toMatchObject({
      adjustedNetEur: null, allInCorrection: null, hourlyRateEur: 4,
      timedTournamentCount: 1, excludedTournamentCount: 1,
    })
  })
})
