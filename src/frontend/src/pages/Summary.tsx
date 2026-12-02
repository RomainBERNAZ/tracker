import { useEffect, useMemo, useState, memo, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ResponsiveContainer,
  Tooltip,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  ReferenceLine,
  ReferenceDot,
} from 'recharts'
import { api } from '../api'
import type {
  CoachBlunderSpot, CoachFormatStats, CoachStatsSnapshot, HandChipPoint, HandReviewEntry, ShortStackSnapshot,
  StackStatsSnapshot, TournamentRow,
} from '../api'
import { CumulativeChart } from '../components/CumulativeChart'
import { endLabel } from '../components/EndLabel'
import ChallengePanel from '../components/ChallengePanel'
import { InfoTip } from '../components/InfoTip'
import { formatEuro, formatHourlyRate, formatNumber, formatPercent } from '../components/formatNumber'
import { filterChipHands, filterChipTournaments, restrictPositionsToFormat, summarizeChips } from './summaryChips'
import type { HeroPosition } from './summaryChips'
import { TournamentFilters } from '../components/TournamentFilters'
import { HandFormatFilter, HeroPositionFilter, HeroStackFilter } from './StackHandFilters'
import { STACK_BUCKETS, stackDiagnostics, toggleStackBucket } from './stackAnalysis'
import type { StackFormat } from './stackAnalysis'
import StartingHands from './StartingHands'
import SummaryStacks from './SummaryStacks'
import SummaryAllIns from './SummaryAllIns'
import { createReviewState } from '../reviewState'
import { multiplierComparison, multiplierResults } from './multiplierComparison'
import { isLowSample, LOW_SAMPLE_THRESHOLD } from './summaryPresentation'
import {
  DEFAULT_FILTER, applyTournamentRange, calendarDayRange, computeFilteredStats, computeTournamentFinancialMetrics,
  endOfDay, formatDateInput, handsForTournaments, inferTablingCounts, parseDateInput, periodToRange,
  summarizeByTablingCount, recoverBetclicDurations,
} from './tournamentFilters'
import { combineCounts } from './hittingBoardStats'
import type { TournamentFlops } from './hittingBoardStats'
import { summarizeAllInRunout } from './coachAnalysis'

const useSummaryFilter = createReviewState(() => DEFAULT_FILTER)
const useSummaryTab = createReviewState<'summary' | 'chips' | 'stacks' | 'allins' | 'variance' | 'coach'>(() => 'summary')
const useCoachFrom = createReviewState(() => '')
const useCoachTo = createReviewState(() => '')
const useCoachAction = createReviewState<'all' | 'call' | 'push'>(() => 'all')
const useCoachSeverity = createReviewState<'all' | 'bad' | 'critical'>(() => 'all')

function fmtEur(n: number) {
  return formatEuro(n)
}

function fmtPercent(n: number | null) {
  if (n == null) return '—'
  return formatPercent(n)
}

function fmtHourlyRate(n: number | null) {
  if (n == null) return '—'
  return formatHourlyRate(n)
}

function resultClass(value: number | null) {
  if (value == null) return 'neutral'
  return value >= 0 ? 'positive' : 'negative'
}

function tableResultClass(value: number | null) {
  if (value == null || value === 0) return ''
  return value > 0 ? 'positive' : 'negative'
}

function fmtCev(value: number) {
  return formatNumber(value, 1, true)
}

type FilteredStats = ReturnType<typeof computeFilteredStats>

function computeEmpiricalLuck(deltaSamples: number[]): { zScore: number; sigmaTotal: number; delta: number } | null {
  const n = deltaSamples.length
  if (n < 5) return null

  const delta = deltaSamples.reduce((acc, d) => acc + d, 0)
  const mean = delta / n
  const variance = deltaSamples.reduce((acc, d) => acc + Math.pow(d - mean, 2), 0) / (n - 1)
  if (!Number.isFinite(variance) || variance <= 0) return null

  const sigmaTotal = Math.sqrt(variance * n)
  if (!Number.isFinite(sigmaTotal) || sigmaTotal <= 0) return null

  const zScore = delta / sigmaTotal
  return { zScore, sigmaTotal, delta }
}

interface PositionsPieProps {
  readonly wins: number
  readonly secondPlace: number
  readonly thirdPlace: number
}

interface CoachReview {
  realRoiPct: number
  allinSamples: number
  allinMissing: number
  realizedChips: number | null
  expectedChips: number | null
  deltaChips: number | null
  bbSamples: number
  deltaBb: number | null
}

function buildCoachReview(
  stats: FilteredStats,
  tournaments: TournamentRow[],
  hands: HandChipPoint[],
): CoachReview | null {
  if (stats.totalTournaments === 0) return null
  const { roiPct } = computeTournamentFinancialMetrics(tournaments)
  const allIn = summarizeAllInRunout(hands)

  return {
    realRoiPct: roiPct ?? 0,
    allinSamples: allIn.comparableCount,
    allinMissing: allIn.missingCount,
    realizedChips: allIn.actualChips,
    expectedChips: allIn.expectedChips,
    deltaChips: allIn.deltaChips,
    bbSamples: allIn.bbCount,
    deltaBb: allIn.deltaBb,
  }
}

function luckLabel(zScore: number): { label: string; color: string } {
  const absZ = Math.abs(zScore)
  const pos = zScore >= 0
  if (absZ < 0.5) return { label: 'Variance normale', color: 'var(--text-dim)' }
  if (absZ < 1) return { label: pos ? 'Léger run good' : 'Léger run bad', color: pos ? '#10b981' : '#f59e0b' }
  if (absZ < 2) return { label: pos ? 'Run good' : 'Run bad', color: pos ? '#10b981' : '#ef4444' }
  return { label: pos ? 'Gros run good' : 'Gros run bad', color: pos ? '#10b981' : '#ef4444' }
}

function AdjustedEuro({ value }: { value: number | null }) {
  return <div className={`value ${value == null ? 'neutral' : value >= 0 ? 'positive' : 'negative'}`}>
    {value == null ? '—' : fmtEur(value)}
  </div>
}

const CoachReviewCard = memo(({
  review,
  stats,
}: {
  readonly review: CoachReview | null
  readonly stats: FilteredStats
}) => {
  if (!review) return null

  const chips = (value: number | null) => value == null ? '—' :
    `${value > 0 ? '+' : ''}${value.toLocaleString('fr-FR', { maximumFractionDigits: 0 })}`
  const bb = (value: number | null) => value == null ? '—' :
    `${value > 0 ? '+' : ''}${value.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

  return (
    <section className="summary-card coach-overview">
      <div className="summary-card-header">
        <div>
          <h3>Bilan factuel de la période</h3>
          <p className="stack-method">Pas de note globale : les résultats ne suffisent pas à juger la qualité des décisions.</p>
        </div>
      </div>
      <div className="stats-bar">
        <div className="stat-card"><div className="label">Tournois · mains</div>
          <div className="value">{stats.totalTournaments} · {stats.totalHands}</div></div>
        <div className="stat-card"><div className="label">Résultat net (€)</div>
          <div className={`value ${stats.totalNetEur >= 0 ? 'positive' : 'negative'}`}>{fmtEur(stats.totalNetEur)}</div></div>
        <div className="stat-card"><div className="label">Net ajusté des tapis (€)</div>
          <AdjustedEuro value={stats.adjustedNetEur} />
          <small className="stack-sample">{stats.adjustedAllInCount} tapis corrigés</small></div>
        <div className="stat-card"><div className="label">cEV moyen / tournoi</div>
          <div className={`value ${stats.avgCev >= 0 ? 'positive' : 'negative'}`}>
            {stats.avgCev > 0 ? '+' : ''}{stats.avgCev.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} jetons
          </div></div>
        <div className="stat-card"><div className="label">ROI réel</div>
          <div className={`value ${review.realRoiPct >= 0 ? 'positive' : 'negative'}`}>
            {review.realRoiPct >= 0 ? '+' : ''}{review.realRoiPct.toFixed(1)} %
          </div></div>
      </div>
      <section className="coach-runout" aria-label="Résultats réels et attendus sur les mains avec EV">
        <div><span>Réalisé sur les mêmes mains</span><strong>{chips(review.realizedChips)} jetons</strong></div>
        <div><span>Net EV calculée</span><strong>{chips(review.expectedChips)} jetons</strong></div>
        <div><span>Écart réalisé − EV</span><strong>{chips(review.deltaChips)} jetons</strong></div>
        <div><span>Écart normalisé ({review.bbSamples} mains)</span><strong>{bb(review.deltaBb)} BB</strong></div>
      </section>
      <p className="variance-description">
        Écart calculé sur {review.allinSamples} mains ayant une EV disponible
        {review.allinMissing > 0 ? ` (${review.allinMissing} autres mains non comparables)` : ''}.
        {' '}En BB, seules les {review.bbSamples} mains avec une grosse blinde valide sont retenues.
        Ce résultat décrit la réalisation des all-ins, pas l’ensemble des décisions ni un « run good/bad » statistiquement validé.
      </p>
    </section>
  )
})

function fmtPct(count: number, denominator: number) {
  if (denominator <= 0) return '—'
  return `${formatNumber(count * 100 / denominator, 1)}\u00a0%`
}

const CoachPreflopStatsCard = memo(({
  title,
  stats,
}: {
  readonly title: string
  readonly stats: CoachFormatStats
}) => {
  const metrics = [
    { label: 'VPIP', count: stats.vpip_count, opportunities: stats.hands },
    { label: 'PFR', count: stats.pfr_count, opportunities: stats.hands },
    { label: '3-bet', count: stats.three_bet_count, opportunities: stats.three_bet_opportunities },
    { label: 'Limp', count: stats.limp_count, opportunities: stats.hands },
    { label: 'Fold vs 3-bet', count: stats.fold_to_three_bet_count, opportunities: stats.fold_to_three_bet_opportunities },
  ]

  return (
    <div className="summary-card">
      <div className="summary-card-header" style={{ marginBottom: 12 }}>
        <h3>{title}</h3>
        <span style={{ color: 'var(--text-dim)', fontSize: 12 }}>{stats.hands} mains</span>
      </div>
      <div className="coach-rate-grid">
        {metrics.map((metric) => (
          <div className="coach-rate-item" key={metric.label}>
            <span>{metric.label}</span>
            <strong>{fmtPct(metric.count, metric.opportunities)}</strong>
            <small>{metric.count} / {metric.opportunities} occasions</small>
          </div>
        ))}
      </div>

      <p className="stack-method">Fréquences descriptives : sans position, stack effectif, sizing et range adverse, elles ne définissent pas une stratégie optimale.</p>
    </div>
  )
})

function useCoachData(
  enabled: boolean,
  coachDatesValid: boolean,
  fromMs: number | null,
  toMs: number | null,
  buyIns: readonly number[],
  tournamentIds: readonly string[],
) {
  const [coachSnapshot, setCoachSnapshot] = useState<CoachStatsSnapshot | null>(null)
  const [coachBlunders, setCoachBlunders] = useState<CoachBlunderSpot[]>([])
  const [stackSnapshot, setStackSnapshot] = useState<StackStatsSnapshot | null>(null)
  const [shortStackSnapshot, setShortStackSnapshot] = useState<ShortStackSnapshot | null>(null)
  const [flopSnapshot, setFlopSnapshot] = useState<TournamentFlops[]>([])
  const [reviewEntries, setReviewEntries] = useState<Awaited<ReturnType<typeof api.getHandReviews>>>([])
  const [coachLoading, setCoachLoading] = useState(false)
  const [coachError, setCoachError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!enabled || !coachDatesValid) {
      setCoachSnapshot(null)
      setCoachBlunders([])
      setStackSnapshot(null)
      setShortStackSnapshot(null)
      setFlopSnapshot([])
      setReviewEntries([])
      setCoachLoading(false)
      setCoachError(null)
      return
    }

    const fromTs = fromMs == null ? null : new Date(fromMs).toISOString()
    const toTs = toMs == null ? null : new Date(toMs).toISOString()

    let cancelled = false
    setCoachLoading(true)
    setCoachError(null)
    Promise.all([
      api.getCoachStats(fromTs, toTs, buyIns),
      api.getCoachBlunders(fromTs, toTs, 150, 'bad', buyIns),
      api.getStackStats(tournamentIds),
      api.getShortStackAnalysis(),
      api.getHittingBoard(),
      api.getHandReviews(),
    ])
      .then(([snapshot, blunders, stacks, shortStack, flops, reviews]) => {
        if (cancelled) return
        setCoachSnapshot(snapshot)
        setCoachBlunders(blunders)
        setStackSnapshot(stacks)
        setShortStackSnapshot(shortStack)
        setFlopSnapshot(flops)
        setReviewEntries(reviews)
      })
      .catch((err) => {
        console.error(err)
        if (cancelled) return
        setCoachSnapshot(null)
        setCoachBlunders([])
        setStackSnapshot(null)
        setShortStackSnapshot(null)
        setFlopSnapshot([])
        setReviewEntries([])
        setCoachError(err instanceof Error ? err.message : String(err))
      })
      .finally(() => {
        if (!cancelled) setCoachLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [enabled, coachDatesValid, fromMs, toMs, buyIns, tournamentIds, attempt])

  return {
    coachSnapshot, coachBlunders, stackSnapshot, shortStackSnapshot, flopSnapshot,
    reviewEntries, coachLoading, coachError, retry: () => setAttempt((value) => value + 1),
  }
}

function coachRate(count: number, opportunities: number) {
  return opportunities > 0
    ? `${(count * 100 / opportunities).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} % (${count}/${opportunities})`
    : '—'
}

function stackStatus(outcome: ReturnType<typeof stackDiagnostics>[number]['outcome'], hasFindings: boolean) {
  if (hasFindings) return 'Fréquence à vérifier'
  if (outcome === 'limited') return 'Échantillon limité'
  if (outcome === 'incomplete') return 'EV incomplète'
  if (outcome === 'negative-ev') return 'EV négative'
  if (outcome === 'below-ev') return 'Réel sous EV'
  return 'Pas de signal'
}

const CoachStackStatsCard = memo(({ snapshot }: { readonly snapshot: StackStatsSnapshot }) => {
  const diagnostics = useMemo(() => stackDiagnostics(snapshot.groups, 'all', []), [snapshot])
  const signals = diagnostics.filter((diagnostic) =>
    diagnostic.findings.length > 0 || diagnostic.outcome === 'negative-ev',
  )

  return (
    <section className="summary-card coach-stack-card">
      <h3>Jeu par profondeur et format</h3>
      <p className="variance-description">
        Fréquences et EV normalisées par stack, séparées entre heads-up et 3 joueurs.
        Les taux sont des observations, pas des ranges cibles.
      </p>
      {snapshot.excluded_hands > 0 && <p className="variance-warning">
        {snapshot.excluded_hands} mains exclues : format, stack ou grosse blinde invalide.
      </p>}
      <div className="stack-table-wrap" role="region" aria-label="Statistiques coach par stack" tabIndex={0}>
        <table className="stack-table coach-stack-table">
          <thead><tr>
            <th>Format · stack</th><th>Mains</th><th>EV (BB / 100 mains)</th><th>VPIP</th><th>PFR</th>
            <th>Limp</th><th>3-bet</th><th>Fold au 3-bet</th><th>Lecture</th>
          </tr></thead>
          <tbody>{diagnostics.map(({ playerCount, row, outcome, findings }) => {
            const evPer100 = row.hands > 0 && row.missingEvHands === 0
              ? row.bb.ev * 100 / row.hands
              : null
            return <tr key={`${playerCount}-${row.bucket}`}>
              <th>{playerCount === 2 ? 'HU' : '3 joueurs'} · {STACK_BUCKETS[row.bucket]}</th>
              <td>{row.hands}<small className="stack-sample">
                Actions préflop {row.preflopHands} · EV absente {row.missingEvHands}
              </small></td>
              <td className={evPer100 == null || evPer100 === 0 ? '' : evPer100 > 0 ? 'positive' : 'negative'}>
                {evPer100 == null ? row.hands === 0 ? '—' : 'Incomplète' :
                  `${evPer100 > 0 ? '+' : ''}${evPer100.toLocaleString('fr-FR', { maximumFractionDigits: 2 })}`}
              </td>
              <td>{coachRate(row.vpip, row.preflopHands)}</td>
              <td>{coachRate(row.pfr, row.preflopHands)}</td>
              <td>{coachRate(row.limp, row.preflopHands)}</td>
              <td>{coachRate(row.threeBet, row.threeBetOpportunities)}</td>
              <td>{coachRate(row.foldToThreeBet, row.foldToThreeBetOpportunities)}</td>
              <td>{stackStatus(outcome, findings.length > 0)}</td>
            </tr>
          })}</tbody>
        </table>
      </div>
      <div className="coach-signals">
        <h4>Pistes à vérifier</h4>
        {signals.length === 0 ? <p>
          Aucun signal ne franchit les repères exploratoires sur un échantillon suffisant.
          Cela ne prouve ni l’absence d’erreur ni la validité de ta stratégie.
        </p> : signals.map(({ playerCount, row, outcome, findings, focus }) => (
          <article key={`${playerCount}-${row.bucket}`}>
            <h5>{playerCount === 2 ? 'Heads-up' : '3 joueurs'} · {STACK_BUCKETS[row.bucket]} · {row.hands} mains</h5>
            {outcome === 'negative-ev' && <p>
              Résultat EV négatif dans au moins une unité : {row.chips.ev.toLocaleString('fr-FR', { maximumFractionDigits: 0 })} jetons ;
              {' '}{row.bb.ev.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} BB au total
              ({(row.bb.ev * 100 / row.hands).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} BB / 100 mains).
              C’est une priorité de review, pas une preuve de leak.
            </p>}
            <p>{focus}</p>
            {findings.map((finding) => <div key={finding.id}>
              <strong>{finding.title}</strong>
              <p>{finding.evidence}</p>
              <p>{finding.action}</p>
            </div>)}
          </article>
        ))}
        <p className="stack-diagnostic-limits">
          Les pistes de fréquence demandent au moins 200 mains par segment et les alertes de fold au 3-bet 30 décisions.
          Ces seuils ne sont pas des intervalles de confiance ; revois les mains, positions, sizings et stacks effectifs avant toute conclusion.
        </p>
      </div>
    </section>
  )
})

const CoachEvidenceCard = memo(({
  tournaments,
  shortStack,
  flops,
}: {
  readonly tournaments: readonly TournamentRow[]
  readonly shortStack: ShortStackSnapshot
  readonly flops: readonly TournamentFlops[]
}) => {
  const selectedIds = useMemo(() => new Set(tournaments.map((tournament) => tournament.id)), [tournaments])
  const shortStackRows = useMemo(
    () => shortStack.encounters.filter((encounter) => selectedIds.has(encounter.tournament_id)),
    [shortStack, selectedIds],
  )
  const flopCounts = useMemo(
    () => combineCounts(flops.filter((row) => selectedIds.has(row.tournament_id))
      .flatMap((tournament) => tournament.groups.map((group) => group.counts))),
    [flops, selectedIds],
  )
  const revealed = shortStackRows.filter((row) => row.villain_cards != null).length
  const connectedRate = flopCounts.flops > 0 ? flopCounts.connected * 100 / flopCounts.flops : null

  return (
    <section className="summary-card coach-evidence-card">
      <h3>Autres données de review</h3>
      <p className="variance-description">
        Ces mesures orientent vers les analyses détaillées ; elles ne qualifient pas une décision isolée.
      </p>
      <div className="stats-bar">
        <div className="stat-card"><div className="label">Interactions short-stack</div>
          <div className="value">{shortStackRows.length}</div>
          <small className="stack-sample">{revealed} avec cartes adverses révélées</small></div>
        <div className="stat-card"><div className="label">Flops analysables</div>
          <div className="value">{flopCounts.flops}</div>
          <small className="stack-sample">
            {connectedRate == null ? 'Connexion indisponible' : `${flopCounts.connected} connectés · ${connectedRate.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %`}
          </small></div>
      </div>
      <div className="coach-analysis-links">
        <Link to="/advanced/short-stack">Étudier le short-stack</Link>
        <Link to="/advanced/flops">Étudier les flops</Link>
        <Link to="/advanced/confrontations">Comparer les confrontations</Link>
      </div>
    </section>
  )
})

const CoachGoalCard = memo(function CoachGoalCard() {
  const [goal, setGoal] = useState('')
  const [draft, setDraft] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState('')

  useEffect(() => {
    let cancelled = false
    api.getCoachGoal()
      .then((value) => {
        if (cancelled) return
        setGoal(value)
        setDraft(value)
      })
      .catch((cause: unknown) => {
        console.error(cause)
        if (!cancelled) setError(cause instanceof Error ? cause.message : String(cause))
      })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [])

  async function save(event: FormEvent) {
    event.preventDefault()
    setSaving(true)
    setError(null)
    setNotice('')
    try {
      const saved = await api.saveCoachGoal(draft)
      setGoal(saved)
      setDraft(saved)
      setNotice('Objectif enregistré.')
    } catch (cause) {
      console.error(cause)
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="summary-card coach-goal-card" onSubmit={(event) => { void save(event) }}>
      <h3>Objectif de travail</h3>
      <p className="variance-description">Garde un axe concret pour les prochaines sessions, puis retrouve les mains correspondantes grâce aux tags.</p>
      <label>
        Mon objectif
        <textarea maxLength={240} rows={2} value={draft} disabled={loading || saving}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="Ex. revoir mes défenses de BB entre 10 et 15 BB" />
      </label>
      <div className="hand-review-footer">
        <button className="btn-primary" type="submit" disabled={loading || saving || draft === goal}>
          {saving ? 'Enregistrement…' : 'Enregistrer l’objectif'}
        </button>
        <span className="stack-method">{draft.length}/240 caractères</span>
        {notice && <span className="positive" role="status">{notice}</span>}
      </div>
      {error && <p className="negative" role="alert">{error}</p>}
    </form>
  )
})

const CoachBlundersCard = memo(({
  blunders,
  onOpenReplay,
}: {
  readonly blunders: CoachBlunderSpot[]
  readonly onOpenReplay: (handId: string) => void
}) => {
  const [actionFilter, setActionFilter] = useCoachAction()
  const [severityFilter, setSeverityFilter] = useCoachSeverity()

  const filtered = useMemo(
    () => blunders.filter((spot) => {
      if (actionFilter !== 'all' && spot.action_kind !== actionFilter) return false
      if (severityFilter !== 'all' && spot.severity !== severityFilter) return false
      return true
    }),
    [blunders, actionFilter, severityFilter],
  )

  if (blunders.length === 0) {
    return (
      <div className="summary-card" style={{ marginBottom: 16 }}>
        <div className="summary-card-header" style={{ marginBottom: 8 }}>
          <h3>Spots call/push à vérifier</h3>
        </div>
        <p style={{ color: 'var(--text-dim)', fontSize: 13 }}>
          Aucun spot ne correspond aux filtres de détection. Cela ne garantit pas l’absence d’erreur.
        </p>
        <p className="stack-method">Une EV négative signalée n’est pas à elle seule une preuve de mauvaise décision : vérifie le contexte dans le replay.</p>
      </div>
    )
  }

  const criticalCount = blunders.filter((s) => s.severity === 'critical').length
  const callCount = blunders.filter((s) => s.action_kind === 'call').length
  const pushCount = blunders.filter((s) => s.action_kind === 'push').length

  return (
    <div className="summary-card" style={{ marginBottom: 16 }}>
      <div className="summary-card-header" style={{ marginBottom: 12 }}>
        <h3>Spots call/push à vérifier</h3>
      </div>
      <p className="stack-method">Repérage heuristique limité aux calls/pushes préflop détectés comme EV négative. Chaque spot doit être revu dans son contexte, ce n’est pas un verdict automatique.</p>

      <div className="stats-bar" style={{ marginBottom: 12 }}>
        <div className="stat-card">
          <div className="label">Spots retenus</div>
          <div className="value">{blunders.length}</div>
        </div>
        <div className="stat-card">
          <div className="label">Critiques</div>
          <div className="value negative">{criticalCount}</div>
        </div>
        <div className="stat-card">
          <div className="label">Calls</div>
          <div className="value">{callCount}</div>
        </div>
        <div className="stat-card">
          <div className="label">Pushes</div>
          <div className="value">{pushCount}</div>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
        <select
          className="filter-input"
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value as 'all' | 'call' | 'push')}
          aria-label="Filtre action blunders"
          style={{ maxWidth: 180 }}
        >
          <option value="all">Action: toutes</option>
          <option value="call">Action: call</option>
          <option value="push">Action: push</option>
        </select>
        <select
          className="filter-input"
          value={severityFilter}
          onChange={(e) => setSeverityFilter(e.target.value as 'all' | 'bad' | 'critical')}
          aria-label="Filtre gravite blunders"
          style={{ maxWidth: 180 }}
        >
          <option value="all">Gravité: toutes</option>
          <option value="bad">Gravité: mauvais</option>
          <option value="critical">Gravité: critique</option>
        </select>
      </div>

      {filtered.length === 0 ? (
        <p style={{ color: 'var(--text-dim)', fontSize: 13 }}>
          Aucun spot pour ce filtre.
        </p>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table className="table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Action</th>
                <th>Stacks</th>
                <th>EV</th>
                <th>Equity</th>
                <th>Motif</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {filtered.slice(0, 30).map((spot) => (
                <tr key={`${spot.hand_id}-${spot.action_type}`}>
                  <td>{new Date(spot.timestamp).toLocaleString('fr-FR')}</td>
                  <td>
                    <span style={{
                      borderRadius: 999,
                      padding: '2px 8px',
                      background: 'rgba(255,255,255,0.05)',
                      border: `1px solid ${spot.severity === 'critical' ? 'rgba(239,68,68,0.6)' : 'rgba(245,158,11,0.6)'}`,
                      color: spot.severity === 'critical' ? '#ef4444' : '#f59e0b',
                      fontSize: 12,
                      fontWeight: 700,
                    }}>
                      {spot.action_kind.toUpperCase()} · {spot.severity === 'critical' ? 'CRITIQUE' : 'MAUVAIS'}
                    </span>
                  </td>
                  <td>{spot.hero_stack_bb.toFixed(1)}bb · {spot.action_amount_bb.toFixed(1)}bb</td>
                  <td className="negative">{spot.net_ev_bb.toFixed(1)}bb</td>
                  <td>{spot.allin_equity == null ? '—' : `${(spot.allin_equity * 100).toFixed(1)}%`}</td>
                  <td style={{ color: 'var(--text-dim)' }}>{spot.reason}</td>
                  <td>
                    <button
                      type="button"
                      className="back-link"
                      onClick={() => onOpenReplay(spot.hand_id)}
                      style={{ margin: 0 }}
                    >
                      Replay
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
})

const CoachReviewQueueCard = memo(({
  reviews,
  tournamentIds,
}: {
  readonly reviews: readonly HandReviewEntry[]
  readonly tournamentIds: readonly string[]
}) => {
  const selectedIds = useMemo(() => new Set(tournamentIds), [tournamentIds])
  const selectedReviews = useMemo(
    () => reviews.filter((review) => selectedIds.has(review.tournament_id)),
    [reviews, selectedIds],
  )
  const pending = selectedReviews.filter((review) => !review.reviewed).length
  const favorites = selectedReviews.filter((review) => review.favorite).length

  return (
    <section className="summary-card coach-review-queue">
      <div className="summary-card-header">
        <div>
          <h3>Ta file de review</h3>
          <p className="stack-method">Dans les tournois de la période sélectionnée</p>
        </div>
        <Link className="filter-reset" to="/review">Ouvrir la file</Link>
      </div>
      <div className="coach-review-counts">
        <span><strong>{pending}</strong> à revoir</span>
        <span><strong>{selectedReviews.length}</strong> annotées</span>
        <span><strong>{favorites}</strong> favorites</span>
      </div>
    </section>
  )
})

const CoachTabPanel = memo(({
  coachFrom,
  coachTo,
  setCoachFrom,
  setCoachTo,
  coachDatesValid,
  coachLoading,
  coachError,
  coachSnapshot,
  coachReview,
  coachStats,
  coachTournaments,
  stackSnapshot,
  shortStackSnapshot,
  flopSnapshot,
  reviewEntries,
  coachBlunders,
  onRetry,
  onOpenReplay,
}: {
  readonly coachFrom: string
  readonly coachTo: string
  readonly setCoachFrom: (value: string) => void
  readonly setCoachTo: (value: string) => void
  readonly coachDatesValid: boolean
  readonly coachLoading: boolean
  readonly coachError: string | null
  readonly coachSnapshot: CoachStatsSnapshot | null
  readonly coachReview: CoachReview | null
  readonly coachStats: FilteredStats
  readonly coachTournaments: readonly TournamentRow[]
  readonly stackSnapshot: StackStatsSnapshot | null
  readonly shortStackSnapshot: ShortStackSnapshot | null
  readonly flopSnapshot: readonly TournamentFlops[]
  readonly reviewEntries: readonly HandReviewEntry[]
  readonly coachBlunders: CoachBlunderSpot[]
  readonly onRetry: () => void
  readonly onOpenReplay: (handId: string) => void
}) => {
  const tournamentIds = useMemo(() => coachTournaments.map((tournament) => tournament.id), [coachTournaments])

  return (
    <>
      <section className="summary-card coach-filter-card">
        <div className="summary-card-header">
          <div>
            <h3>Période du Coach</h3>
            <p className="stack-method">Les buy-ins suivent les filtres de Summary.</p>
          </div>
        </div>
        <div className="period-pill-bar" role="group" aria-label="Raccourcis dates coach">
          {([['today', "Aujourd'hui"], ['yesterday', 'Hier']] as const).map(([period, label]) =>
            <button type="button" className="period-pill" key={period} onClick={() => {
              const date = formatDateInput(calendarDayRange(period).fromMs)
              setCoachFrom(date)
              setCoachTo(date)
            }}>{label}</button>)}
        </div>
        <div className="summary-custom-dates" style={{ marginTop: 0 }}>
          <input
            className="filter-input summary-date-input"
            type="date"
            value={coachFrom}
            onChange={(e) => setCoachFrom(e.target.value)}
            aria-label="Date de debut coach"
          />
          <span style={{ color: 'var(--text-dim)', fontSize: 13 }}>→</span>
          <input
            className="filter-input summary-date-input"
            type="date"
            value={coachTo}
            onChange={(e) => setCoachTo(e.target.value)}
            aria-label="Date de fin coach"
          />
        </div>
        <p className="stack-method">
          Dates indépendantes de la période Summary. Laisse les deux champs vides pour travailler sur tout l’historique.
        </p>
      </section>

      <CoachGoalCard />

      {!coachDatesValid && (
        <div className="summary-card" role="alert">
          <p className="negative">Renseigne des dates valides pour afficher les analyses.</p>
        </div>
      )}

      {coachDatesValid && coachLoading && (
        <div className="summary-card" role="status">
          <p>Chargement des données du Coach…</p>
        </div>
      )}

      {coachError && coachDatesValid && !coachLoading && (
        <div className="summary-card" role="alert">
          <p className="negative">Impossible de charger les analyses du Coach : {coachError}</p>
          <button type="button" className="filter-reset" onClick={onRetry}>Réessayer</button>
        </div>
      )}

      {coachDatesValid && !coachLoading && coachSnapshot && (
        <>
          {coachReview && <CoachReviewCard review={coachReview} stats={coachStats} />}
          <CoachReviewQueueCard reviews={reviewEntries} tournamentIds={tournamentIds} />
          <CoachBlundersCard blunders={coachBlunders} onOpenReplay={onOpenReplay} />
          <div className="summary-grid">
            <CoachPreflopStatsCard title="Early · 3-way niveaux 1-3" stats={coachSnapshot.early_phase} />
            <CoachPreflopStatsCard title="Mid · 3-way niveaux 4-6" stats={coachSnapshot.mid_phase} />
            <CoachPreflopStatsCard title="Late · 3-way niveaux 7+" stats={coachSnapshot.late_phase} />
            <CoachPreflopStatsCard title="Heads-up" stats={coachSnapshot.heads_up} />
          </div>
          {stackSnapshot && <CoachStackStatsCard snapshot={stackSnapshot} />}
          {shortStackSnapshot && (
            <CoachEvidenceCard
              tournaments={coachTournaments}
              shortStack={shortStackSnapshot}
              flops={flopSnapshot}
            />
          )}
        </>
      )}
    </>
  )
})

export const SummaryPositions = memo(({ wins, secondPlace, thirdPlace }: PositionsPieProps) => {
  const data = [
    { name: '1er', value: wins, fill: '#10b981' },
    { name: '2e', value: secondPlace, fill: '#a9b0c8' },
    { name: '3e', value: thirdPlace, fill: '#ef4444' },
  ]
  const totalTournaments = wins + secondPlace + thirdPlace
  if (totalTournaments === 0) {
    return <p style={{ color: 'var(--text-dim)' }}>Aucune donnée</p>
  }

  return (
    <div className="summary-position-chart" role="group" aria-label="Répartition des positions d'arrivée, repère théorique à 33,3 %">
      <div className="summary-bar-legend"><span><i className="summary-expected-marker-legend" />Attendu 33,3&nbsp;%</span></div>
      {data.map((d) => <div className="summary-position-row" key={d.name}>
        <div className="summary-position-heading">
          <strong>{d.name}</strong>
          <span>{formatNumber(d.value, 0)} tournoi{d.value === 1 ? '' : 's'} · {fmtPct(d.value, totalTournaments)}</span>
        </div>
        <div className="summary-bar-track">
          <div className="summary-bar" style={{ width: `${d.value * 100 / totalTournaments}%`, background: d.fill }} />
          <i className="summary-expected-marker" style={{ left: `${100 / 3}%` }} />
        </div>
      </div>)}
    </div>
  )
})

export const SummaryMultiplierChart = memo(({ sortedMultipliers }: {
  readonly sortedMultipliers: { mult: number; expectedCount: number | null; realCount: number }[]
}) => {
  if (sortedMultipliers.length === 0) {
    return <p className="variance-description">Aucune donnée.</p>
  }

  const showExpected = sortedMultipliers.some((row) => row.expectedCount != null)
  const maximum = Math.max(1, ...sortedMultipliers.map((row) => Math.max(row.realCount, row.expectedCount ?? 0)))

  return (
    <div className="summary-multiplier-chart" aria-labelledby="summary-multipliers-title">
      <div className="summary-bar-legend">
        <span><i className="summary-observed" />Observé</span>
        {showExpected && <><span><i className="summary-expected-marker-legend" />Attendu</span><span>Écart = observé − attendu</span></>}
      </div>
      <table className="summary-multiplier-table">
        <thead><tr>
          <th scope="col">Multi</th>
          <th scope="col" aria-label="Comparaison graphique"></th>
          <th scope="col">Observé</th>
          {showExpected && <><th scope="col">Attendu</th><th scope="col">Écart</th></>}
        </tr></thead>
        <tbody>
          {sortedMultipliers.map((row) => {
            const delta = row.expectedCount == null ? null : row.realCount - row.expectedCount
            const deltaClass = delta == null || Math.abs(delta) < 0.05 ? '' : delta > 0 ? ' positive' : ' negative'
            return <tr className={row.realCount === 0 ? 'summary-multiplier-unobserved' : undefined} key={row.mult}>
              <th scope="row">×{formatNumber(row.mult, 0)}</th>
              <td><div className="summary-bar-track" aria-hidden="true">
                <div className="summary-bar summary-observed" style={{ width: `${row.realCount * 100 / maximum}%` }} />
                {row.expectedCount != null && <i className="summary-expected-marker" style={{ left: `${row.expectedCount * 100 / maximum}%` }} />}
              </div></td>
              <td>{formatNumber(row.realCount, 0)}</td>
              {showExpected && <>
                <td>{row.expectedCount == null ? '—' : <span tabIndex={0}
                  title={`Attendu exact : ${row.expectedCount.toLocaleString('fr-FR', { maximumFractionDigits: 8 })}`}>
                  {formatNumber(row.expectedCount, 1)}
                </span>}</td>
                <td className={`summary-multiplier-delta${deltaClass}`}>{delta == null ? '—' : formatNumber(delta, 1, true)}</td>
              </>}
            </tr>
          })}
        </tbody>
      </table>
    </div>
  )
})

export const SummaryTablingTable = memo(({ rows, tournaments }: {
  readonly rows: ReturnType<typeof summarizeByTablingCount>
  readonly tournaments: readonly TournamentRow[]
}) => (
  <div className="summary-card summary-tabling-card">
    <h3>Résultats selon le nombre de tables <InfoTip text="Nombre de tables le plus fréquent pendant le tournoi (égalité : nombre le plus élevé). Les durées inconnues ne comptent pas dans le nombre de tables." /></h3>
    {rows.length === 0 ? <p className="variance-description">Aucune donnée.</p> : (
      <div className="multiplier-table-wrap">
        <table className="multiplier-table">
          <thead><tr>
            <th scope="col">Tables</th>
            <th scope="col">Tournois</th>
            <th scope="col">cEV / tournoi</th>
            <th scope="col">Net</th>
            <th scope="col">ROI</th>
            <th scope="col">Taux horaire</th>
          </tr></thead>
          <tbody>
            {rows.map((row) => <tr key={row.tableCount ?? 'unknown'} className={isLowSample(row.tournamentCount) ? 'summary-low-sample' : undefined}>
              <th scope="row"><span className="summary-row-badge">{row.tableCount ?? 'Indéterminé'}</span>
                {row.tableCount == null && <InfoTip warning text={`Indéterminé : ${tournaments.filter((t) => !Number.isFinite(Date.parse(t.started_at))).length} date(s) invalides ; ${tournaments.filter((t) => Number.isFinite(Date.parse(t.started_at)) && (!Number.isFinite(t.duration_secs) || t.duration_secs <= 0)).length} durée(s) nulles ou absentes. Sur Betclic, la reconstitution nécessite deux mains horodatées distinctes.`} />}
              </th>
              <td>{formatNumber(row.tournamentCount, 0)}{isLowSample(row.tournamentCount) &&
                <InfoTip text={`Échantillon faible (n < ${LOW_SAMPLE_THRESHOLD}) : résultats peu fiables`} />}</td>
              <td>{fmtCev(row.avgCev)}</td>
              <td className={tableResultClass(row.netEur)}>{fmtEur(row.netEur)}</td>
              <td className={tableResultClass(row.roiPct)}>{fmtPercent(row.roiPct)}</td>
              <td>{fmtHourlyRate(row.hourlyRateEur)}{row.excludedTournamentCount > 0 &&
                <InfoTip text={`Partiel : ${formatNumber(row.timedTournamentCount, 0)}/${formatNumber(row.tournamentCount, 0)} tournois`} />}</td>
            </tr>)}
          </tbody>
        </table>
      </div>
    )}
  </div>
))

export const SummaryMultiplierResults = memo(({ rows }: {
  readonly rows: ReturnType<typeof multiplierResults>
}) => (
  <section className="summary-card summary-multiplier-results">
    <h3>Résultats par multiplicateur <InfoTip text="Mêmes filtres que le résumé. Le cEV est moyen par tournoi ; ROI et net ajusté suivent les mêmes règles que le global. Le taux horaire utilise uniquement le temps actif des tournois du multiplicateur ; il est partiel si des durées manquent." /></h3>
    {rows.length === 0 ? <p className="variance-description">Aucune donnée.</p> : (
      <div className="multiplier-table-wrap">
        <table className="multiplier-table">
          <thead><tr>
            <th scope="col">Multi</th>
            <th scope="col">Tournois</th>
            <th scope="col">Mains</th>
            <th scope="col">cEV / tournoi</th>
            <th scope="col">Net</th>
            <th scope="col">Net / tournoi</th>
            <th scope="col">ROI réel</th>
            <th scope="col">Taux horaire</th>
            <th scope="col">Net ajusté</th>
            <th scope="col">Correction tapis</th>
          </tr></thead>
          <tbody>
            {rows.map((row) => <tr key={row.mult} className={isLowSample(row.totalTournaments) ? 'summary-low-sample' : undefined}>
              <th scope="row"><span className="summary-row-badge">×{formatNumber(row.mult, 0)}</span></th>
              <td data-label="Tournois">{formatNumber(row.totalTournaments, 0)}{isLowSample(row.totalTournaments) &&
                <InfoTip text={`Échantillon faible (n < ${LOW_SAMPLE_THRESHOLD}) : résultats peu fiables`} />}</td>
              <td data-label="Mains">{formatNumber(row.totalHands, 0)}</td>
              <td data-label="cEV / tournoi">{fmtCev(row.avgCev)}</td>
              <td data-label="Net" className={tableResultClass(row.totalNetEur)}>{fmtEur(row.totalNetEur)}</td>
              <td data-label="Net / tournoi">{fmtEur(row.avgNetEurPerTournament)}</td>
              <td data-label="ROI réel" className={tableResultClass(row.roiPct)}>{fmtPercent(row.roiPct)}</td>
              <td data-label="Taux horaire">{fmtHourlyRate(row.hourlyRateEur)}
                {row.excludedTournamentCount > 0 && <InfoTip text={`Partiel : ${formatNumber(row.timedTournamentCount, 0)}/${formatNumber(row.totalTournaments, 0)} tournois`} />}
              </td>
              <td data-label="Net ajusté" className={tableResultClass(row.adjustedNetEur)}>{row.adjustedNetEur == null ? '—' : fmtEur(row.adjustedNetEur)}</td>
              <td data-label="Correction tapis">{row.allInCorrection == null ? '—' : fmtEur(row.allInCorrection)}</td>
            </tr>)}
          </tbody>
        </table>
      </div>
    )}
  </section>
))

type ChipsCurveKey = 'cev' | 'ev' | 'wsd' | 'sd'

const CHIPS_CURVES: Array<{ key: ChipsCurveKey; label: string; stroke: string; dash?: string }> = [
  { key: 'cev', label: 'cEV réel', stroke: '#6c63ff' },
  { key: 'ev', label: 'cEV EV', stroke: '#7f89b8', dash: '6 3' },
  { key: 'wsd', label: 'WSD', stroke: '#10b981', dash: '4 2' },
  { key: 'sd', label: 'Showdown', stroke: '#f59e0b', dash: '4 2' },
]

const useChipCurves = createReviewState<Set<ChipsCurveKey>>(() => new Set(['cev', 'ev']))
const useChipFormat = createReviewState<StackFormat>(() => 'all')
const useChipBuckets = createReviewState<readonly number[]>(() => [])
const useChipPositions = createReviewState<readonly HeroPosition[]>(() => [])
const useChipMultipliers = createReviewState<readonly number[]>(() => [])

export const SummaryChipsTab = memo(({ filteredHands, filteredTournaments }: {
  readonly filteredHands: HandChipPoint[]
  readonly filteredTournaments: TournamentRow[]
}) => {
  const [activeCurves, setActiveCurves] = useChipCurves()
  const [format, setFormat] = useChipFormat()
  const [buckets, setBuckets] = useChipBuckets()
  const [positions, setPositions] = useChipPositions()
  const [multipliers, setMultipliers] = useChipMultipliers()
  const availableMultipliers = useMemo(
    () => [...new Set([...filteredTournaments.map((tournament) => tournament.multiplier), ...multipliers])].sort((a, b) => a - b),
    [filteredTournaments, multipliers],
  )
  const selectedTournaments = useMemo(
    () => filterChipTournaments(filteredTournaments, multipliers),
    [filteredTournaments, multipliers],
  )
  const tournamentHands = useMemo(
    () => handsForTournaments(filteredHands, selectedTournaments),
    [filteredHands, selectedTournaments],
  )
  const selectedHands = useMemo(
    () => filterChipHands(tournamentHands, format, buckets, positions),
    [tournamentHands, format, buckets, positions],
  )
  const hasHandFilter = format !== 'all' || buckets.length > 0 || positions.length > 0
  const chipStats = useMemo(
    () => summarizeChips(selectedHands, selectedTournaments.length),
    [selectedHands, selectedTournaments.length],
  )

  const chipsLuck = useMemo(() => {
    const deltas = selectedHands.map((h) => h.realized_cev - (h.net_ev ?? h.realized_cev))
    return computeEmpiricalLuck(deltas)
  }, [selectedHands])

  const chartData = useMemo(() => {
    let cumCev = 0
    let cumEv = 0
    let cumWsd = 0
    let cumSd = 0
    const points: Array<{ label: string; cev: number; ev: number; wsd: number; sd: number }> = [
      { label: '', cev: 0, ev: 0, wsd: 0, sd: 0 },
    ]
    selectedHands.forEach((h, idx) => {
      cumCev += h.realized_cev
      cumEv += h.net_ev ?? h.realized_cev
      if (h.has_showdown) {
        cumSd += h.realized_cev
      } else {
        cumWsd += h.realized_cev
      }
      points.push({ label: `${idx + 1}`, cev: cumCev, ev: cumEv, wsd: cumWsd, sd: cumSd })
    })
    return points
  }, [selectedHands])

  function toggleCurve(key: ChipsCurveKey) {
    setActiveCurves((prev) => {
      const next = new Set(prev)
      if (next.has(key)) {
        if (next.size > 1) next.delete(key)
      } else {
        next.add(key)
      }
      return next
    })
  }

  const fmtChips = (n: number) => `${n > 0 ? '+' : ''}${n}`
  const lastPoint = chartData[chartData.length - 1]
  const visibleCurves = CHIPS_CURVES.filter((curve) => activeCurves.has(curve.key))
    .sort((a, b) => lastPoint[b.key] - lastPoint[a.key])

  return (
    <div className="summary-chips-tab">
      <div className="summary-card">
        <div className="filter-groups">
          <fieldset className="filter-group">
            <legend>Multiplicateur</legend>
            <p className="filter-group-hint">Plusieurs multiplicateurs possibles · Tous = aucune restriction</p>
            <div className="period-pill-bar">
              <button type="button" className={`period-pill${multipliers.length === 0 ? ' period-pill-active' : ''}`}
                aria-pressed={multipliers.length === 0} onClick={() => setMultipliers([])}>Tous</button>
              {availableMultipliers.map((multiplier) =>
                <button key={multiplier} type="button"
                  className={`period-pill${multipliers.includes(multiplier) ? ' period-pill-active' : ''}`}
                  aria-pressed={multipliers.includes(multiplier)}
                  onClick={() => setMultipliers((current) => current.includes(multiplier)
                    ? current.filter((selected) => selected !== multiplier) : [...current, multiplier])}>
                  ×{formatNumber(multiplier, 0)}
                </button>)}
            </div>
          </fieldset>
          <HandFormatFilter format={format} onChange={(nextFormat) => {
            setFormat(nextFormat)
            setPositions((current) => restrictPositionsToFormat(current, nextFormat))
          }} />
          <HeroStackFilter buckets={buckets} onReset={() => setBuckets([])}
            onToggle={(bucket) => setBuckets((current) => toggleStackBucket(current, bucket))} />
          <HeroPositionFilter format={format} positions={positions} onReset={() => setPositions([])}
            onToggle={(position) => setPositions((current) => current.includes(position)
              ? current.filter((selected) => selected !== position) : [...current, position])} />
        </div>
        {(hasHandFilter || multipliers.length > 0) && <p className="filter-group-hint" aria-live="polite">
          {selectedHands.length} / {tournamentHands.length} mains retenues. Dénominateur du cEV après les filtres de période, de buy-in et de multiplicateur : {selectedTournaments.length} tournoi{selectedTournaments.length === 1 ? '' : 's'}.
        </p>}
      </div>
      <div className="stats-bar">
        <div className="stat-card">
          <div className="label">Net (chips)</div>
          <div className={`value ${chipStats.netChips >= 0 ? 'positive' : 'negative'}`}>
            {fmtChips(chipStats.netChips)}
          </div>
        </div>
        <div className="stat-card">
          <div className="label">NetEV (chips)</div>
          <div className={`value ${chipStats.netEvChips >= 0 ? 'positive' : 'negative'}`}>
            {fmtChips(chipStats.netEvChips)}
          </div>
        </div>
        <div className="stat-card">
          <div className="label">{hasHandFilter ? 'Contribution cEV (jetons / tournoi)' : 'cEV moyen (chips/game)'}</div>
          <div className={`value ${chipStats.avgCevPerGame >= 0 ? 'positive' : 'negative'}`}>
            {chipStats.avgCevPerGame > 0 ? '+' : ''}{chipStats.avgCevPerGame.toFixed(1)}
          </div>
        </div>
        <div className="stat-card">
          <div className="label">WSD net (chips)</div>
          <div className={`value ${chipStats.wsdNetChips >= 0 ? 'positive' : 'negative'}`}>
            {fmtChips(chipStats.wsdNetChips)}
          </div>
        </div>
        <div className="stat-card">
          <div className="label">SD net (chips)</div>
          <div className={`value ${chipStats.sdNetChips >= 0 ? 'positive' : 'negative'}`}>
            {fmtChips(chipStats.sdNetChips)}
          </div>
        </div>
      </div>

      <div className="summary-card summary-chips-card">
        <div className="summary-card-header">
          <h3>Évolution cumulée (chips) — {chartData.length - 1} mains</h3>
          {chipsLuck ? (
            <div
              title={`σ total sur ${chartData.length - 1} mains: ±${chipsLuck.sigmaTotal.toFixed(0)} chips`}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '4px 12px',
                borderRadius: 999,
                background: 'rgba(255,255,255,0.04)',
                border: '1px solid rgba(255,255,255,0.1)',
                fontSize: 12,
                cursor: 'default',
              }}
            >
              {(() => {
                const { label, color } = luckLabel(chipsLuck.zScore)
                const sign = chipsLuck.zScore >= 0 ? '+' : ''
                const delta = chipsLuck.delta
                return (
                  <>
                    <span style={{ color, fontWeight: 700, fontSize: 14 }}>{sign}{chipsLuck.zScore.toFixed(2)}σ</span>
                    <span style={{ color, fontWeight: 500 }}>{label}</span>
                    <span style={{ color: 'var(--text-dim)', fontSize: 11 }}>(net-EV: {delta >= 0 ? '+' : ''}{delta.toFixed(0)})</span>
                  </>
                )
              })()}
            </div>
          ) : null}
        </div>

        {chartData.length < 2 ? (
          <p style={{ color: 'var(--text-dim)', fontSize: 13 }}>Pas assez de données.</p>
        ) : (
          <div className="chips-chart">
            <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 0, height: 220 }}
              style={{ position: 'absolute', inset: 0 }}>
              <LineChart data={chartData} margin={{ top: 20, right: 105, bottom: 12, left: 8 }}>
                <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
                <XAxis dataKey="label" tick={{ fill: '#a9b0c8', fontSize: 11 }} tickLine={false} axisLine={false} interval="preserveStartEnd" />
                <YAxis tick={{ fill: '#a9b0c8', fontSize: 11 }} tickLine={false} axisLine={false} width={64} tickFormatter={fmtChips} />
                <Tooltip
                  contentStyle={{ background: '#1a1d2e', border: '1px solid #2a2d3e', borderRadius: 6, fontSize: 12 }}
                  labelStyle={{ color: '#a9b0c8', marginBottom: 4 }}
                  formatter={(value, name) => {
                    const numericValue = typeof value === 'number' ? value : Number(value ?? 0)
                    const seriesName = String(name ?? '')
                    const curve = CHIPS_CURVES.find((c) => c.key === seriesName)
                    return [fmtChips(Number.isFinite(numericValue) ? numericValue : 0), curve?.label ?? seriesName]
                  }}
                  isAnimationActive={false}
                />
                <ReferenceLine y={0} stroke="rgba(255,255,255,0.15)" strokeDasharray="4 4" />
                {CHIPS_CURVES.map((curve) =>
                  activeCurves.has(curve.key) ? (
                    <Line
                      key={curve.key}
                      dataKey={curve.key}
                      stroke={curve.stroke}
                      strokeWidth={curve.key === 'cev' ? 2 : 1.5}
                      dot={false}
                      strokeDasharray={curve.dash}
                      name={curve.key}
                      isAnimationActive={false}
                    />
                  ) : null,
                )}
                {visibleCurves.map((curve, index) => (
                  <ReferenceDot key={curve.key} x={lastPoint.label}
                    y={lastPoint[curve.key]} r={2} fill={curve.stroke} stroke="none"
                    label={endLabel(fmtChips(lastPoint[curve.key]), curve.stroke, (index - (visibleCurves.length - 1) / 2) * 15)} />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}

        <div className="chips-curve-toggles">
          {CHIPS_CURVES.map((curve) => {
            const isActive = activeCurves.has(curve.key)
            return (
              <button
                key={curve.key}
                type="button"
                onClick={() => toggleCurve(curve.key)}
                className={`chips-curve-btn ${isActive ? 'chips-curve-btn-active' : ''}`}
                style={isActive ? { borderColor: curve.stroke, color: curve.stroke } : {}}
              >
                <span className="chips-curve-btn-dot" style={{ background: isActive ? curve.stroke : 'var(--text-dim)' }} />
                {curve.label}
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
})

export default memo(function Summary() {
  const navigate = useNavigate()
  const [tournaments, setTournaments] = useState<TournamentRow[]>([])
  const [handEvolution, setHandEvolution] = useState<HandChipPoint[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [filter, setFilter] = useSummaryFilter()
  const [activeTab, setActiveTab] = useSummaryTab()
  const [coachFrom, setCoachFrom] = useCoachFrom()
  const [coachTo, setCoachTo] = useCoachTo()

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setLoadError(null)
    Promise.all([api.getTournaments(), api.getChipEvolution()])
      .then(([t, evolution]) => {
        if (cancelled) return
        setTournaments(t)
        setHandEvolution(evolution)
      })
      .catch((error: unknown) => {
        console.error(error)
        if (!cancelled) setLoadError(error instanceof Error ? error.message : String(error))
      })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [loadAttempt])

  const dayAnchor = filter.period === 'today' || filter.period === 'yesterday' ? new Date().setHours(0, 0, 0, 0) : null
  const filteredRange = useMemo(
    () => periodToRange(filter.period, filter.customFrom, filter.customTo, dayAnchor ?? Date.now()),
    [filter.period, filter.customFrom, filter.customTo, dayAnchor],
  )

  const filteredTournaments = useMemo(() => {
    return applyTournamentRange(tournaments, filteredRange.fromMs, filteredRange.toMs, filter.buyIns)
  }, [filteredRange.fromMs, filteredRange.toMs, tournaments, filter.buyIns])

  const filteredHands = useMemo(
    () => handsForTournaments(handEvolution, filteredTournaments),
    [handEvolution, filteredTournaments],
  )

  const coachRange = useMemo(() => {
    const fromMs = parseDateInput(coachFrom)
    const toMsRaw = parseDateInput(coachTo)
    const toMs = toMsRaw == null ? null : endOfDay(toMsRaw)
    return { fromMs, toMs }
  }, [coachFrom, coachTo])

  const coachDatesValid =
    (coachFrom.trim().length === 0 || coachRange.fromMs != null) &&
    (coachTo.trim().length === 0 || coachRange.toMs != null)

  const coachTournaments = useMemo(
    () => applyTournamentRange(tournaments, coachRange.fromMs, coachRange.toMs, filter.buyIns),
    [tournaments, coachRange.fromMs, coachRange.toMs, filter.buyIns],
  )

  const coachStats = useMemo(
    () => computeFilteredStats(coachTournaments),
    [coachTournaments],
  )

  const coachTournamentIds = useMemo(
    () => coachTournaments.map((tournament) => tournament.id),
    [coachTournaments],
  )

  const {
    coachSnapshot, coachBlunders, stackSnapshot, shortStackSnapshot, flopSnapshot,
    reviewEntries, coachLoading, coachError, retry: retryCoachData,
  } = useCoachData(
    activeTab === 'coach',
    coachDatesValid,
    coachRange.fromMs,
    coachRange.toMs,
    filter.buyIns,
    coachTournamentIds,
  )

  const coachHands = useMemo(
    () => handsForTournaments(handEvolution, coachTournaments),
    [handEvolution, coachTournaments],
  )

  const filteredStats = useMemo(
    () => computeFilteredStats(filteredTournaments),
    [filteredTournaments],
  )
  const timedTournaments = useMemo(
    () => recoverBetclicDurations(tournaments, handEvolution),
    [tournaments, handEvolution],
  )
  const filteredTimedTournaments = useMemo(() => {
    const ids = new Set(filteredTournaments.map((tournament) => tournament.id))
    return timedTournaments.filter((tournament) => ids.has(tournament.id))
  }, [timedTournaments, filteredTournaments])
  const financialMetrics = useMemo(
    () => computeTournamentFinancialMetrics(filteredTimedTournaments),
    [filteredTimedTournaments],
  )
  const tablingCounts = useMemo(() => inferTablingCounts(timedTournaments), [timedTournaments])
  const tablingStats = useMemo(
    () => summarizeByTablingCount(filteredTimedTournaments, tablingCounts),
    [filteredTimedTournaments, tablingCounts],
  )
  const multiplierStats = useMemo(() => multiplierComparison(filteredTournaments), [filteredTournaments])
  const resultsByMultiplier = useMemo(() => multiplierResults(filteredTimedTournaments), [filteredTimedTournaments])

  const coachReview = useMemo(
    () => buildCoachReview(coachStats, coachTournaments, coachHands),
    [coachStats, coachTournaments, coachHands],
  )

  if (loading) return <p style={{ color: 'var(--text-dim)' }}>Chargement…</p>
  if (loadError) return <div role="alert">
    <p className="negative">Impossible de charger le résumé : {loadError}</p>
    <button type="button" className="filter-reset" onClick={() => setLoadAttempt((attempt) => attempt + 1)}>Réessayer</button>
  </div>

  return (
    <div className="summary-page">
      <div className="page-header">
        <div className="summary-header-row">
          <div>
            <h1>Résumé de session</h1>
            <p>{formatNumber(activeTab === 'coach' ? coachStats.totalTournaments : filteredStats.totalTournaments, 0)} tournois · {formatNumber(activeTab === 'coach' ? coachStats.totalHands : filteredStats.totalHands, 0)} mains</p>
          </div>
        </div>
        <TournamentFilters tournaments={tournaments} value={filter} onChange={setFilter} showPeriod={activeTab !== 'coach'} compact />
      </div>

      <ChallengePanel />

      {/* Tab Navigation */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 24, borderBottom: '1px solid rgba(255,255,255,0.1)' }}>
        <button
          onClick={() => setActiveTab('summary')}
          style={{
            padding: '8px 16px',
            background: activeTab === 'summary' ? 'rgba(255,255,255,0.1)' : 'transparent',
            border: 'none',
            color: activeTab === 'summary' ? 'var(--text)' : 'var(--text-dim)',
            cursor: 'pointer',
            borderBottom: activeTab === 'summary' ? '2px solid var(--accent)' : 'none',
            fontSize: 14,
            fontWeight: activeTab === 'summary' ? '600' : '400',
          }}
        >
          Vue d'ensemble
        </button>
        <button
          onClick={() => setActiveTab('chips')}
          style={{
            padding: '8px 16px',
            background: activeTab === 'chips' ? 'rgba(255,255,255,0.1)' : 'transparent',
            border: 'none',
            color: activeTab === 'chips' ? 'var(--text)' : 'var(--text-dim)',
            cursor: 'pointer',
            borderBottom: activeTab === 'chips' ? '2px solid var(--accent)' : 'none',
            fontSize: 14,
            fontWeight: activeTab === 'chips' ? '600' : '400',
          }}
        >
          Jetons
        </button>
        <button
          onClick={() => setActiveTab('stacks')}
          style={{
            padding: '8px 16px',
            background: activeTab === 'stacks' ? 'rgba(255,255,255,0.1)' : 'transparent',
            border: 'none',
            color: activeTab === 'stacks' ? 'var(--text)' : 'var(--text-dim)',
            cursor: 'pointer',
            borderBottom: activeTab === 'stacks' ? '2px solid var(--accent)' : 'none',
            fontSize: 14,
            fontWeight: activeTab === 'stacks' ? '600' : '400',
          }}
        >
          Stacks
        </button>
        <button
          onClick={() => setActiveTab('allins')}
          style={{
            padding: '8px 16px',
            background: activeTab === 'allins' ? 'rgba(255,255,255,0.1)' : 'transparent',
            border: 'none',
            color: activeTab === 'allins' ? 'var(--text)' : 'var(--text-dim)',
            cursor: 'pointer',
            borderBottom: activeTab === 'allins' ? '2px solid var(--accent)' : 'none',
            fontSize: 14,
            fontWeight: activeTab === 'allins' ? '600' : '400',
          }}
        >
          Tapis
        </button>
        <button
          onClick={() => setActiveTab('variance')}
          style={{
            padding: '8px 16px',
            background: activeTab === 'variance' ? 'rgba(255,255,255,0.1)' : 'transparent',
            border: 'none',
            color: activeTab === 'variance' ? 'var(--text)' : 'var(--text-dim)',
            cursor: 'pointer',
            borderBottom: activeTab === 'variance' ? '2px solid var(--accent)' : 'none',
            fontSize: 14,
            fontWeight: activeTab === 'variance' ? '600' : '400',
          }}
        >
          Mains de départ
        </button>
        <button
          onClick={() => setActiveTab('coach')}
          style={{
            padding: '8px 16px',
            background: activeTab === 'coach' ? 'rgba(255,255,255,0.1)' : 'transparent',
            border: 'none',
            color: activeTab === 'coach' ? 'var(--text)' : 'var(--text-dim)',
            cursor: 'pointer',
            borderBottom: activeTab === 'coach' ? '2px solid var(--accent)' : 'none',
            fontSize: 14,
            fontWeight: activeTab === 'coach' ? '600' : '400',
          }}
        >
          Coach
        </button>
      </div>

      {/* Summary Tab */}
      {activeTab === 'summary' && (
        <div className="summary-overview">
          <div className="summary-card summary-gains-card">
            <h3>Gains (€)</h3>
            <div className="summary-kpis">
              <div className="stat-card">
                <div className="label">Net total</div>
                <div className={`value ${filteredStats.totalNetEur >= 0 ? 'positive' : 'negative'}`}>
                  {fmtEur(filteredStats.totalNetEur)}
                </div>
              </div>
              <div className="stat-card">
                <div className="label">ROI réel</div>
                <div className={`value ${resultClass(financialMetrics.roiPct)}`}>
                  {fmtPercent(financialMetrics.roiPct)}
                </div>
              </div>
              <div className="stat-card">
                <div className="label">Taux horaire actif
                  {financialMetrics.excludedTournamentCount > 0 && <InfoTip text={`Partiel : ${financialMetrics.timedTournamentCount}/${filteredStats.totalTournaments} tournois`} />}
                </div>
                <div className={`value ${resultClass(financialMetrics.hourlyRateEur)}`}>
                  {fmtHourlyRate(financialMetrics.hourlyRateEur)}
                </div>
              </div>
              <div className="stat-card summary-kpi-secondary">
                <div className="label">Moyenne / tournoi</div>
                <div className={`value ${filteredStats.avgNetEurPerTournament >= 0 ? 'positive' : 'negative'}`}>
                  {fmtEur(filteredStats.avgNetEurPerTournament)}
                </div>
              </div>
              <div className="stat-card summary-kpi-secondary">
                <div className="label">Net ajusté des tapis (€)</div>
                <AdjustedEuro value={filteredStats.adjustedNetEur} />
              </div>
              <div className="stat-card summary-kpi-secondary">
                <div className="label">Correction des tapis (€)</div>
                <AdjustedEuro value={filteredStats.allInCorrection} />
              </div>
            </div>
            <details className="stack-method">
              <summary>Comprendre les résultats</summary>
              <p>ROI = net / buy-ins engagés (rake inclus). Le taux horaire est le net des tournois
                mesurables divisé par leur durée active cumulée, sans double-compter les chevauchements.
                Il est partiel si des dates ou durées manquent.</p>
              <p>{filteredStats.adjustedAllInCount} tapis corrigés sur {filteredStats.calculatedAllInCount} avec une EV calculée.
                Une correction positive signifie que le résultat réel a été inférieur à l’attendu sur ces tapis.</p>
              <p>On part du net réel. Pour chaque tapis calculable, préflop ou postflop, on ajoute l’écart
                entre les jetons attendus et les jetons gagnés ou perdus, valorisé à la cagnotte réelle divisée par
                le total des jetons au début de la main. Les multiplicateurs tirés ne changent pas.</p>
              <p>Seuls les tournois identifiés comme payant exclusivement le vainqueur sont corrigés.
                Les autres restent au résultat net importé. Cette estimation n’isole que les tirages après les tapis
                pris en compte, pas toute la variance ni les gains à long terme.</p>
            </details>
          </div>

          <div className="summary-card summary-euro-card">
            <div className="summary-card-header">
              <h3>Évolution cumulative</h3>
              <div className="chart-legend">
                <span className="chart-legend-item chart-legend-net">Net réel</span>
                {filteredStats.adjustedNetEur != null &&
                  <span className="chart-legend-item chart-legend-ev">Net ajusté des tapis</span>}
              </div>
            </div>
            <CumulativeChart tournaments={filteredTournaments} />
          </div>

          <SummaryMultiplierResults rows={resultsByMultiplier} />

          <div className="summary-overview-grid">
          <SummaryTablingTable rows={tablingStats} tournaments={filteredTimedTournaments} />
          <div className="summary-overview-distributions">
            <div className="summary-card">
              <h3>Positions</h3>
              <SummaryPositions
                wins={filteredStats.wins}
                secondPlace={filteredStats.secondPlace}
                thirdPlace={filteredStats.thirdPlace}
              />
            </div>

            <div className="summary-card">
              <h3 id="summary-multipliers-title">Répartition des multiplicateurs</h3>
              {multiplierStats.unmodeled > 0 &&
                <p className="variance-description">{multiplierStats.unmodeled} tournois sans modèle connu : seuls les résultats observés sont affichés.</p>}
              <p className="variance-description">L’attendu est une moyenne théorique, pas une garantie de tirage.</p>
              <SummaryMultiplierChart sortedMultipliers={multiplierStats.rows} />
            </div>
          </div>

          </div>
        </div>
      )}

      {/* Chips Tab */}
      {activeTab === 'chips' && (
        <SummaryChipsTab
          filteredHands={filteredHands}
          filteredTournaments={filteredTournaments}
        />
      )}

      {activeTab === 'variance' && <StartingHands hands={filteredHands} />}
      {activeTab === 'stacks' && <SummaryStacks tournaments={filteredTournaments} />}
      {activeTab === 'allins' && <SummaryAllIns tournaments={filteredTournaments} />}

      {activeTab === 'coach' && (
        <CoachTabPanel
          coachFrom={coachFrom}
          coachTo={coachTo}
          setCoachFrom={setCoachFrom}
          setCoachTo={setCoachTo}
          coachDatesValid={coachDatesValid}
          coachLoading={coachLoading}
          coachError={coachError}
          coachSnapshot={coachSnapshot}
          coachReview={coachReview}
          coachStats={coachStats}
          coachTournaments={coachTournaments}
          stackSnapshot={stackSnapshot}
          shortStackSnapshot={shortStackSnapshot}
          flopSnapshot={flopSnapshot}
          reviewEntries={reviewEntries}
          coachBlunders={coachBlunders}
          onRetry={retryCoachData}
          onOpenReplay={(handId) => navigate(`/hands/${handId}/replay`)}
        />
      )}
    </div>
  )
})
