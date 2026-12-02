import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { TournamentRow } from '../api'
import { SummaryChipsTab, SummaryMultiplierChart, SummaryMultiplierResults, SummaryPositions, SummaryTablingTable } from './Summary'
import { multiplierComparison, multiplierResults } from './multiplierComparison'
import { summarizeByTablingCount } from './tournamentFilters'

function tournament(id: number, multiplier: number): TournamentRow {
  return {
    id: String(id), room: 'betclic', player_name: 'Hero', buy_in_euros: 2, rake_euros: 0,
    prizepool_euros: 2 * multiplier, multiplier, finish_position: 1,
    started_at: '2026-01-01T10:00:00Z', duration_secs: 300, net_eur: -1,
    hand_count: 2, hero_cev_sum: 123, all_in_correction_eur: 0.5,
    adjusted_all_in_count: 1, calculated_all_in_count: 1, wsd_cev_sum: 0, sd_cev_sum: 0,
  }
}

describe('summary display', () => {
  it('offers sorted multiplier filters in Jetons with all tournaments selected by default', () => {
    const html = renderToStaticMarkup(<SummaryChipsTab filteredHands={[]}
      filteredTournaments={[tournament(1, 10), tournament(2, 2), tournament(3, 10)]} />)

    expect(html).toContain('<legend>Multiplicateur</legend>')
    expect(html).toContain('aria-pressed="true">Tous</button>')
    expect(html.match(/aria-pressed="false">×/g)).toHaveLength(2)
    expect(html.indexOf('>×2</button>')).toBeLessThan(html.indexOf('>×10</button>'))
  })

  it('distinguishes low samples and colors only the selected financial columns', () => {
    const tournaments = [
      ...Array.from({ length: 36 }, (_, i) => tournament(i, 5)),
      ...Array.from({ length: 7 }, (_, i) => tournament(100 + i, 10)),
    ]
    const html = renderToStaticMarkup(<SummaryMultiplierResults rows={multiplierResults(tournaments)} />)
    const rows = [...html.matchAll(/<tr(?: class="([^"]*)")?>(.*?)<\/tr>/g)]
    const large = rows.find((row) => row[2].includes('×5'))
    const small = rows.find((row) => row[2].includes('×10'))

    expect(large?.[1]).toBeUndefined()
    expect(small?.[1]).toBe('summary-low-sample')
    expect(small?.[2]).toContain('Échantillon faible')
    expect(small?.[2]).toContain('<td data-label="cEV / tournoi">+123,0</td>')
    expect(small?.[2]).toContain('class="negative">−7,00')
    expect(small?.[2]).toContain('<td data-label="Correction tapis">+3,50')
    expect(small?.[2]).not.toContain('stack-sample')
  })

  it('shows low table samples and associates missing timing details with the unknown row', () => {
    const tournaments = Array.from({ length: 13 }, (_, i) => ({ ...tournament(i, 2), duration_secs: 0 }))
    const rows = summarizeByTablingCount(tournaments, new Map(tournaments.map((t) => [t.id, null])))
    const html = renderToStaticMarkup(<SummaryTablingTable rows={rows} tournaments={tournaments} />)

    expect(html).toContain('class="summary-low-sample"')
    expect(html).toContain('Indéterminé')
    expect(html).toContain('13 durée(s) nulles ou absentes')
    expect(html).toContain('Échantillon faible')
  })

  it('shows the expected markers and preserves precise rare expectations on hover', () => {
    const multipliers = multiplierComparison([tournament(1, 2)])
    const html = renderToStaticMarkup(<SummaryMultiplierChart sortedMultipliers={multipliers.rows} />)
    const positions = renderToStaticMarkup(<SummaryPositions wins={1} secondPlace={1} thirdPlace={1} />)

    expect(html).toContain('×1 000')
    expect(html).toContain('summary-multiplier-unobserved')
    expect(html).toContain('Attendu exact : 0,000005')
    expect(html).toContain('summary-expected-marker')
    expect(positions).toContain('Attendu 33,3')
    expect(positions.match(/class="summary-expected-marker"/g)).toHaveLength(3)
  })
})
