import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { DistributionChart } from './FinalHands'
import { analyze, compareThreshold, count } from './finalHandStats'
import type { Category, FinalHand } from './finalHandStats'

type Seat = FinalHand['seats'][number]
const seat = (hero: boolean, category: Category | null, source: Seat['source'] = category ? 'dealt' : null): Seat =>
  ({ hero, source, category })
const hand = (seats: Seat[], status: FinalHand['status'] = 'ok', tournament_id = 'T1'): FinalHand =>
  ({ tournament_id, players: seats.length || 3, status, seats })

describe('final hand distribution', () => {
  const hands = [
    hand([seat(true, 'trips'), seat(false, 'pair'), seat(false, 'board_only')]),
    hand([seat(true, 'high_card'), seat(false, 'straight')]),
    hand([seat(true, 'two_pair'), seat(false, null), seat(false, 'flush', 'showdown')]),
    hand([], 'no_river'),
    hand([], 'incomplete'),
    hand([seat(true, 'quads'), seat(false, 'pair')], 'ok', 'other'),
  ]

  it('compares only fully dealt hands and keeps board-only hands as non-events', () => {
    const result = analyze(hands, new Set(['T1']), 'all', 'complete')
    expect(result.hands).toBe(5)
    expect(result.river).toBe(3)
    expect(result.excluded).toEqual({ no_river: 1, incomplete: 1, partial: 1 })
    expect([result.hero.analysed, result.hero.exploitable]).toEqual([5, 2])
    expect([result.opponents.analysed, result.opponents.exploitable]).toEqual([9, 3])
    expect(result.opponents.categories.board_only).toBe(1)
    expect(count(result.hero, 'trips')).toBe(1)
    expect(count(result.opponents, 'two_pair')).toBe(1)
    expect(count(result.opponents, 'straight')).toBe(1)
  })

  it('uses showdown-only cards in the known sample but never unknown seats, and filters by format', () => {
    const known = analyze(hands, new Set(['T1']), 'all', 'known')
    expect([known.hero.exploitable, known.opponents.exploitable]).toEqual([3, 4])
    expect(known.opponents.categories.flush).toBe(1)
    const headsUp = analyze(hands, new Set(['T1']), 2, 'known')
    expect([headsUp.hands, headsUp.hero.exploitable, headsUp.opponents.exploitable]).toEqual([1, 1, 1])
  })

  it('tests the gap with per-hand clusters and requires enough observations', () => {
    const balanced = (n: number) => Array.from({ length: n }, (_, i) => ({
      hero: [i % 2 ? 'trips' : 'pair'] as Category[], opponents: [i % 2 ? 'pair' : 'trips', 'high_card'] as Category[],
    }))
    expect(compareThreshold(balanced(20), 'trips')).toBeNull()
    const p = compareThreshold(balanced(60), 'trips')
    expect(p).not.toBeNull()
    expect(p!).toBeLessThan(0.05)
    const equal = Array.from({ length: 60 }, (_, i) => ({
      hero: [i % 2 ? 'trips' : 'pair'] as Category[], opponents: [i % 4 < 2 ? 'trips' : 'pair'] as Category[],
    }))
    expect(compareThreshold(equal, 'trips')).toBe(1)
  })

  it('labels every category with its rate and count for both sides', () => {
    const { hero, opponents } = analyze(hands, new Set(['T1']), 'all', 'complete')
    const html = renderToStaticMarkup(createElement(DistributionChart, { hero, opponents }))
    expect(html).toContain('Brelan · Hero : 50 % (1 / 2)')
    expect(html).toContain('Board seul (non crédité) · Adversaires : 33,3 % (1 / 3)')
    expect(html).toContain('Quinte flush · Hero : 0 % (0 / 2)')
  })
})
