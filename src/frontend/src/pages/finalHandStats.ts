import { twoSidedP } from './hittingBoardStats'
import type { Format } from './hittingBoardStats'

export const CATEGORIES = {
  high_card: 'Carte haute',
  pair: 'Paire',
  two_pair: 'Deux paires',
  trips: 'Brelan',
  straight: 'Quinte',
  flush: 'Couleur',
  full_house: 'Full',
  quads: 'Carré',
  straight_flush: 'Quinte flush',
  board_only: 'Board seul (non crédité)',
} as const
export type Category = keyof typeof CATEGORIES
const ORDER = Object.keys(CATEGORIES) as Category[]

export const THRESHOLDS = {
  two_pair: 'Deux paires ou mieux',
  trips: 'Brelan ou mieux',
  straight: 'Quinte ou mieux',
} as const
export type Threshold = keyof typeof THRESHOLDS

export const SAMPLES = {
  complete: 'Mains entièrement distribuées',
  known: 'Toutes les cartes connues',
} as const
export type SampleMode = keyof typeof SAMPLES

export type FinalHand = {
  tournament_id: string
  players: number
  status: 'ok' | 'no_river' | 'incomplete'
  seats: { hero: boolean, source: 'dealt' | 'showdown' | null, category: Category | null }[]
}

export type Side = {
  /** Hands (Hero) or player-hands (opponents) in the selection. */
  analysed: number
  exploitable: number
  categories: Record<Category, number>
}

export const reaches = (category: Category, threshold: Threshold) =>
  category !== 'board_only' && ORDER.indexOf(category) >= ORDER.indexOf(threshold)

function emptySide(): Side {
  return { analysed: 0, exploitable: 0, categories: Object.fromEntries(ORDER.map((c) => [c, 0])) as Record<Category, number> }
}

/** Seats counted in a hand, or null when the hand is outside the sample. */
function sampleSeats(hand: FinalHand, sample: SampleMode) {
  if (hand.status !== 'ok') return null
  if (sample === 'known') return hand.seats.filter((seat) => seat.category != null)
  // Every dealt player is known whatever the action: no selection by showdown.
  return hand.seats.every((seat) => seat.source === 'dealt' && seat.category != null) ? hand.seats : null
}

export function analyze(hands: readonly FinalHand[], tournaments: ReadonlySet<string>, format: Format, sample: SampleMode) {
  const selected = hands.filter((hand) => tournaments.has(hand.tournament_id) && (format === 'all' || hand.players === format))
  const hero = emptySide()
  const opponents = emptySide()
  const excluded = { no_river: 0, incomplete: 0, partial: 0 }
  const clusters: { hero: Category[], opponents: Category[] }[] = []
  for (const hand of selected) {
    hero.analysed += 1
    opponents.analysed += Math.max(0, hand.players - 1)
    const seats = sampleSeats(hand, sample)
    if (seats == null) {
      excluded[hand.status === 'ok' ? 'partial' : hand.status] += 1
      continue
    }
    const cluster = { hero: [] as Category[], opponents: [] as Category[] }
    for (const { hero: isHero, category } of seats) {
      if (category == null) continue
      const side = isHero ? hero : opponents
      side.exploitable += 1
      side.categories[category] += 1
      cluster[isHero ? 'hero' : 'opponents'].push(category)
    }
    clusters.push(cluster)
  }
  return { hands: selected.length, river: selected.length - excluded.no_river - excluded.incomplete, hero, opponents, excluded, clusters }
}

export const count = (side: Side, threshold: Threshold) =>
  ORDER.reduce((n, category) => n + (reaches(category, threshold) ? side.categories[category] : 0), 0)

/**
 * Hero vs opponents rate difference. Variance uses per-hand residuals because
 * players of the same hand share the board, so their outcomes are not independent.
 */
export function compareThreshold(clusters: ReturnType<typeof analyze>['clusters'], threshold: Threshold) {
  const total = (side: 'hero' | 'opponents') => clusters.reduce((n, c) => n + c[side].length, 0)
  const hits = (categories: Category[]) => categories.filter((c) => reaches(c, threshold)).length
  const nh = total('hero')
  const no = total('opponents')
  const h = clusters.reduce((n, c) => n + hits(c.hero), 0)
  const o = clusters.reduce((n, c) => n + hits(c.opponents), 0)
  const n = clusters.length
  if (n < 30 || h < 5 || nh - h < 5 || o < 5 || no - o < 5) return null
  const ph = h / nh
  const po = o / no
  const variance = clusters.reduce((ss, c) => {
    const residual = (hits(c.hero) - ph * c.hero.length) / nh - (hits(c.opponents) - po * c.opponents.length) / no
    return ss + residual ** 2
  }, 0) * n / (n - 1)
  if (variance <= 0) return null
  // Bonferroni correction across the three thresholds.
  return Math.min(1, Object.keys(THRESHOLDS).length * twoSidedP((ph - po) / Math.sqrt(variance)))
}
