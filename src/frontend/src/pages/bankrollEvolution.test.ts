import { describe, expect, it } from 'vitest'
import type { BankrollSnapshot } from '../api'
import { bankrollHistory, expressoExpectation, parseSimulationBuyIn, simulateBankroll } from './bankrollEvolution'

describe('bankroll history', () => {
  const account: BankrollSnapshot = {
    opening_balance_cents: 10000, current_balance_cents: 11234,
    imported_profit_cents: -200, movement_total_cents: 1434, created_at: '2026-11-18T12:00:00Z',
    settings: { warning_buy_ins: 150, shot_buy_ins: 300, strong_shot_buy_ins: 250, min_cev: 50, min_sample: 1000, target_buy_in_cents: null },
    tournament_results: [{ id: 'late-import', started_at: '2026-01-01T10:00:00Z', amount_cents: -200 }],
    movements: [
      { id: 2, kind: 'correction', amount_cents: 434, note: '', created_at: '2026-11-18T14:00:00Z' },
      { id: 1, kind: 'deposit', amount_cents: 1000, note: '', created_at: '2026-11-18T13:00:00Z' },
    ],
  }
  it('starts from the initialized balance and includes late imports and correction deltas exactly once', () => {
    const points = bankrollHistory(account)
    expect(points.map((p) => p.balance)).toEqual([100, 98, 108, 112.34])
    expect(points[1].timestamp).toBe(points[0].timestamp)
    expect(points[points.length - 1].balance).toBe(account.current_balance_cents / 100)
  })
  it('reports invalid dates and missing events instead of drawing a false balance', () => {
    expect(() => bankrollHistory({ ...account, current_balance_cents: 1 })).toThrow('solde courant')
    expect(() => bankrollHistory({ ...account, created_at: 'invalid' })).toThrow('Date')
    expect(() => bankrollHistory({ ...account, tournament_results: [{ id: 'bad', started_at: '', amount_cents: 1 }] })).toThrow('Date')
  })
})

describe('Betclic standard bankroll model', () => {
  it('converts cEV to win probability and applies the prize multiplier only once', () => {
    const flat = expressoExpectation(0, 2)
    expect(flat.winProbability).toBeCloseTo(1 / 3)
    expect(flat.netPerGame).toBeCloseTo(2 * (2.79 / 3 - 1))
    expect(expressoExpectation(50, 2).netPerGame).toBeCloseTo(2 * ((550 / 1500) * 2.79 - 1))
    expect(expressoExpectation(-500, 2).netPerGame).toBe(-2)
    for (const cev of [-501, 1001, NaN, Infinity]) expect(() => expressoExpectation(cev, 2)).toThrow()
  })
  it('starts all projections at the current balance, keeps the horizon and reproduces seeded draws', () => {
    const result = simulateBankroll(100, { games: 123, cev: 50, buyIn: 2 }, 42)
    const end = result.points[result.points.length - 1]
    expect(result.points[0]).toEqual({ games: 0, expected: 100, interval: [100, 100], trajectory: 100 })
    expect(end.games).toBe(123)
    expect(end.expected).toBeCloseTo(100 + 123 * result.netPerGame)
    expect(end).not.toHaveProperty('recent')
    expect(result.points.every((p) => p.interval[0] <= p.interval[1])).toBe(true)
    expect(result).toEqual(simulateBankroll(100, { games: 123, cev: 50, buyIn: 2 }, 42))
    const other = simulateBankroll(100, { games: 123, cev: 50, buyIn: 2 }, 43)
    expect(result.points.map((p) => p.trajectory)).not.toEqual(other.points.map((p) => p.trajectory))
  })
  it('simulates all 250,000 tournaments without increasing the number of chart points or hiding negative balances', () => {
    const result = simulateBankroll(10, { games: 250_000, cev: -500, buyIn: 2 }, 42)
    expect(result.points.length).toBeLessThanOrEqual(101)
    expect(result.points[result.points.length - 1]).toEqual({
      games: 250_000, expected: -499_990, interval: [-499_990, -499_990], trajectory: -499_990,
    })
  }, 20_000)
  it('rejects invalid horizons including the first volume above the cap', () => {
    for (const games of [0, -1, 250_001, 1.5, NaN]) {
      expect(() => simulateBankroll(100, { games, cev: 50, buyIn: 2 }, 42)).toThrow()
    }
  })
  it('scales the expectation, trajectory and interval with a fractional average buy-in', () => {
    const baseline = simulateBankroll(100, { games: 123, cev: 50, buyIn: 2 }, 42)
    const mixed = simulateBankroll(100, { games: 123, cev: 50, buyIn: 2.75 }, 42)
    expect(mixed.netPerGame).toBeCloseTo(baseline.netPerGame * 2.75 / 2)
    expect(mixed.winProbability).toBe(baseline.winProbability)
    mixed.points.forEach((point, index) => {
      const base = baseline.points[index]
      expect(point.expected - 100).toBeCloseTo((base.expected - 100) * 2.75 / 2)
      expect(point.trajectory - 100).toBeCloseTo((base.trajectory - 100) * 2.75 / 2)
      point.interval.forEach((value, i) => expect(value - 100).toBeCloseTo((base.interval[i] - 100) * 2.75 / 2))
    })
  })
  it('draws from the Betclic standard distribution rather than the Winamax distribution', () => {
    const result = simulateBankroll(100, { games: 1, cev: 1000, buyIn: 2 }, 10)
    expect(result.points[1].trajectory).toBe(104)
  })
  it('accepts decimal average buy-ins and rejects invalid or unsafe values', () => {
    expect(parseSimulationBuyIn(' 2,375 ')).toBe(2.375)
    expect(parseSimulationBuyIn('2.5')).toBe(2.5)
    for (const value of ['', '0', '-1', '1e2', '1,2.3', 'Infinity']) {
      expect(() => parseSimulationBuyIn(value)).toThrow()
    }
    for (const buyIn of [0, -1, NaN, Infinity, Number.MAX_VALUE]) {
      expect(() => simulateBankroll(100, { games: 10, cev: 50, buyIn }, 42)).toThrow()
    }
  })
})
