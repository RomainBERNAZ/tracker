import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { api } from '../api'
import type { Challenge, ChallengeMetric } from '../api'
import { getChallengeProgress } from './challengeProgress'
import { formatEuro, formatNumber } from './formatNumber'
import './ChallengePanel.css'

const metricOptions: { value: ChallengeMetric; label: string; description: string }[] = [
  {
    value: 'cev_cumulative',
    label: 'cEV cumulé',
    description: 'Somme du Net EV en jetons sur les tournois de la période.',
  },
  {
    value: 'result_eur',
    label: 'Résultat net (€)',
    description: 'Somme des résultats nets des tournois de la période.',
  },
  {
    value: 'ev_eur',
    label: 'EV en € (tapis ajustés)',
    description: 'Résultat net ajusté des tapis calculables ; ce n’est pas une EV globale.',
  },
]

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function formatPercent(value: number | null): string {
  return value == null
    ? '—'
    : `${formatNumber(value, 1)}\u00a0%`
}

function formatCurrentValue(value: number | null, metric: ChallengeMetric): string {
  if (value == null) return '—'
  if (metric === 'cev_cumulative') {
    return `${formatNumber(value, 0, true)} jetons`
  }
  return formatEuro(value)
}

function formatTarget(target: number, metric: ChallengeMetric): string {
  if (metric === 'cev_cumulative') {
    return `${formatNumber(target, 0)} jetons`
  }
  return formatEuro(target, 2, false)
}

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })
}

function ChallengeProgressBar({
  label,
  percent,
  kind,
}: {
  readonly label: string
  readonly percent: number | null
  readonly kind: 'goal' | 'time'
}) {
  return (
    <div className={`challenge-progress-row challenge-progress-${kind}`}>
      <div className="challenge-progress-label">
        <span>{label}</span>
        <strong>{formatPercent(percent)}</strong>
      </div>
      <div
        className="challenge-progress-track"
        role="progressbar"
        aria-label={`${label} : ${formatPercent(percent)}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent ?? undefined}
      >
        <div
          className="challenge-progress-fill"
          style={{ width: `${percent ?? 0}%` }}
        />
      </div>
    </div>
  )
}

export function ChallengeHomeProgress({ challenges, now }: {
  readonly challenges: readonly Challenge[]
  readonly now: number
}) {
  return <div className="challenge-home-progress">
    {challenges.map((challenge) => {
      const progress = getChallengeProgress(challenge, now)
      const metric = metricOptions.find((option) => option.value === challenge.metric)
      return <article className="challenge-home-progress-pair" key={challenge.id}
        aria-label={`Challenge : ${metric?.label ?? challenge.metric}`}>
        <div className="challenge-home-progress-title">
          <strong>{metric?.label ?? challenge.metric}</strong>
          <span>{formatCurrentValue(challenge.current_value, challenge.metric)} / {formatTarget(challenge.target, challenge.metric)}</span>
        </div>
        <div className="challenge-home-progress-bars">
          <ChallengeProgressBar label="Objectif" percent={progress.goalPercent} kind="goal" />
          <ChallengeProgressBar label="Temps écoulé" percent={progress.timePercent} kind="time" />
        </div>
      </article>
    })}
  </div>
}

function ChallengeCard({ challenge, now }: { readonly challenge: Challenge; readonly now: number }) {
  const progress = getChallengeProgress(challenge, now)
  const metric = metricOptions.find((option) => option.value === challenge.metric)
  const metricLabel = metric?.label ?? challenge.metric
  const status = progress.isActive
    ? progress.goalReached ? 'Objectif atteint' : 'En cours'
    : progress.goalReached ? 'Terminé · objectif atteint' : 'Terminé'

  return (
    <article className={`challenge-item${progress.goalReached ? ' challenge-item-achieved' : ''}`}>
      <div className="challenge-item-header">
        <div>
          <span className="challenge-metric-label">{metricLabel}</span>
          <h3>{formatCurrentValue(challenge.current_value, challenge.metric)} <span>/ {formatTarget(challenge.target, challenge.metric)}</span></h3>
        </div>
        <span className={`challenge-status${progress.goalReached ? ' challenge-status-achieved' : ''}`}>
          {status}
        </span>
      </div>

      <ChallengeProgressBar label="Objectif" percent={progress.goalPercent} kind="goal" />
      <ChallengeProgressBar label="Temps écoulé" percent={progress.timePercent} kind="time" />

      <div className="challenge-item-footer">
        <span>
          {formatDate(challenge.started_at)} – {formatDate(challenge.ends_at)}
          {progress.isActive
            ? ` · ${progress.daysRemaining} j restant${progress.daysRemaining > 1 ? 's' : ''}`
            : ''}
        </span>
        <span>
          {challenge.tournament_count} tournoi{challenge.tournament_count === 1 ? '' : 's'}
          {challenge.metric === 'ev_eur'
            ? ` · ${challenge.adjusted_all_in_count} tapis ajusté${challenge.adjusted_all_in_count === 1 ? '' : 's'}`
            : ''}
        </span>
      </div>
      {challenge.metric === 'ev_eur' && challenge.current_value == null && (
        <p className="challenge-ev-note">L’EV en euros apparaîtra dès qu’un tapis calculable sera disponible.</p>
      )}
    </article>
  )
}

export default function ChallengePanel() {
  const [challenges, setChallenges] = useState<Challenge[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [modalOpen, setModalOpen] = useState(false)
  const [formOpen, setFormOpen] = useState(false)
  const [metric, setMetric] = useState<ChallengeMetric>('cev_cumulative')
  const [target, setTarget] = useState('')
  const [durationChoice, setDurationChoice] = useState('7')
  const [customDuration, setCustomDuration] = useState('30')
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [now, setNow] = useState(Date.now())

  const refreshChallenges = useCallback(async (): Promise<boolean> => {
    setLoading(true)
    setLoadError(null)
    try {
      setChallenges(await api.getChallenges())
      return true
    } catch (error) {
      setLoadError(errorMessage(error))
      return false
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refreshChallenges()
  }, [refreshChallenges])

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    if (!modalOpen) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setModalOpen(false)
        setFormOpen(false)
        setFormError(null)
      }
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [modalOpen])

  const activeChallenges = useMemo(
    () => challenges.filter((challenge) => getChallengeProgress(challenge, now).isActive),
    [challenges, now],
  )
  const endedChallenges = useMemo(
    () => challenges.filter((challenge) => !getChallengeProgress(challenge, now).isActive),
    [challenges, now],
  )
  const selectedMetric = metricOptions.find((option) => option.value === metric)
  const numericTarget = Number(target)
  const durationDays = durationChoice === 'custom' ? Number(customDuration) : Number(durationChoice)
  const validTarget = Number.isFinite(numericTarget) && numericTarget > 0 &&
    (metric !== 'cev_cumulative' || Number.isInteger(numericTarget))
  const validDuration = Number.isInteger(durationDays) && durationDays >= 1 && durationDays <= 3650

  async function submitChallenge(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!validTarget || !validDuration || saving) return

    setSaving(true)
    setFormError(null)
    try {
      await api.createChallenge(metric, numericTarget, durationDays)
      setTarget('')
      setFormOpen(false)
      if (!await refreshChallenges()) {
        setLoadError('Challenge créé, mais la liste n’a pas pu être actualisée.')
      }
    } catch (error) {
      setFormError(errorMessage(error))
    } finally {
      setSaving(false)
    }
  }

  function closeModal() {
    setModalOpen(false)
    setFormOpen(false)
    setFormError(null)
  }

  return (
    <>
      <section className="challenge-home" aria-label="Suivi des challenges">
        <div className="challenge-home-card">
          <div className="challenge-home-heading">
            <div className="challenge-home-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <path d="M5 21V4" />
                <path d="M5 5h13l-3 4 3 4H5" />
              </svg>
            </div>
            <div className="challenge-home-copy">
              <strong aria-live="polite">
                {loading && challenges.length === 0
                  ? 'Chargement…'
                  : loadError && challenges.length === 0
                    ? 'Suivi indisponible'
                    : `${activeChallenges.length} challenge${activeChallenges.length === 1 ? '' : 's'} en cours`}
              </strong>
              {activeChallenges.length > 0 && <span className="challenge-status">En cours</span>}
            </div>
          </div>
          <ChallengeHomeProgress challenges={activeChallenges} now={now} />
          <button type="button" className="btn-ghost challenge-open-button" onClick={() => setModalOpen(true)}>
            {activeChallenges.length > 0 || endedChallenges.length > 0 ? 'Gérer mes challenges' : 'Créer un challenge'}
          </button>
        </div>
        {loadError && <p className="challenge-form-error" role="alert">
          Impossible d’actualiser les challenges : {loadError}{' '}
          <button type="button" className="challenge-text-button" onClick={() => void refreshChallenges()}>Réessayer</button>
        </p>}
        {activeChallenges.some((challenge) => challenge.metric === 'ev_eur') && (
          <p className="challenge-home-note">EV en € : net ajusté des tapis éligibles calculables, pas une EV globale.</p>
        )}
      </section>

      {modalOpen && (
        <div
          className="challenge-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeModal()
          }}
        >
          <section className="challenge-dialog" role="dialog" aria-modal="true" aria-labelledby="challenge-dialog-title">
            <header className="challenge-dialog-header">
              <div>
                <span className="challenge-eyebrow">SUIVI PERSONNEL</span>
                <h2 id="challenge-dialog-title">Mes challenges</h2>
                <p>{activeChallenges.length} en cours · un seul objectif par challenge</p>
              </div>
              <button type="button" className="challenge-close-button" onClick={closeModal} aria-label="Fermer">
                ×
              </button>
            </header>

            {loadError && (
              <div className="challenge-error" role="alert">
                <span>{loadError}</span>
                <button type="button" className="btn-ghost" onClick={() => void refreshChallenges()}>
                  Réessayer
                </button>
              </div>
            )}

            {challenges.some((challenge) => challenge.metric === 'ev_eur') && (
              <p className="challenge-ev-disclaimer">
                EV en € = résultat net + correction des tapis éligibles calculables ; ce n’est pas une EV globale.
              </p>
            )}

            {loading && challenges.length === 0 ? (
              <p className="challenge-empty">Chargement des challenges…</p>
            ) : activeChallenges.length > 0 ? (
              <div className="challenge-list">
                {activeChallenges.map((challenge) => (
                  <ChallengeCard key={challenge.id} challenge={challenge} now={now} />
                ))}
              </div>
            ) : (
              <div className="challenge-empty">
                <strong>Aucun challenge en cours</strong>
                <p>Crée un challenge pour suivre un objectif sur la durée.</p>
              </div>
            )}

            {endedChallenges.length > 0 && (
              <details className="challenge-history">
                <summary>Challenges terminés ({endedChallenges.length})</summary>
                <div className="challenge-list">
                  {endedChallenges.map((challenge) => (
                    <ChallengeCard key={challenge.id} challenge={challenge} now={now} />
                  ))}
                </div>
              </details>
            )}

            {formOpen ? (
              <form className="challenge-form" onSubmit={(event) => { void submitChallenge(event) }}>
                <div className="challenge-form-heading">
                  <h3>Nouveau challenge</h3>
                  <button type="button" className="challenge-text-button" onClick={() => setFormOpen(false)}>
                    Annuler
                  </button>
                </div>

                <label htmlFor="challenge-metric">Objectif unique</label>
                <select
                  id="challenge-metric"
                  value={metric}
                  onChange={(event) => {
                    const selected = metricOptions.find((option) => option.value === event.currentTarget.value)
                    if (selected) setMetric(selected.value)
                  }}
                >
                  {metricOptions.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
                <p className="challenge-field-hint">{selectedMetric?.description}</p>

                <label htmlFor="challenge-target">Cible</label>
                <div className="challenge-target-field">
                  <input
                    id="challenge-target"
                    type="number"
                    min={metric === 'cev_cumulative' ? '1' : '0.01'}
                    step={metric === 'cev_cumulative' ? '1' : '0.01'}
                    required
                    value={target}
                    onChange={(event) => setTarget(event.currentTarget.value)}
                    placeholder={metric === 'cev_cumulative' ? 'Ex. 5000' : 'Ex. 100'}
                  />
                  <span>{metric === 'cev_cumulative' ? 'jetons' : '€'}</span>
                </div>

                <label htmlFor="challenge-duration">Durée</label>
                <select
                  id="challenge-duration"
                  value={durationChoice}
                  onChange={(event) => setDurationChoice(event.currentTarget.value)}
                >
                  <option value="7">1 semaine (7 jours)</option>
                  <option value="14">2 semaines (14 jours)</option>
                  <option value="30">1 mois (30 jours)</option>
                  <option value="90">3 mois (90 jours)</option>
                  <option value="custom">Personnalisée</option>
                </select>
                {durationChoice === 'custom' && (
                  <div className="challenge-duration-field">
                    <input
                      aria-label="Durée personnalisée en jours"
                      type="number"
                      min="1"
                      max="3650"
                      step="1"
                      required
                      value={customDuration}
                      onChange={(event) => setCustomDuration(event.currentTarget.value)}
                    />
                    <span>jours (1 à 3650)</span>
                  </div>
                )}
                <p className="challenge-field-hint">Le challenge démarre dès sa création.</p>

                {formError && <p className="challenge-form-error" role="alert">{formError}</p>}
                <button type="submit" className="btn-primary challenge-submit-button" disabled={!validTarget || !validDuration || saving}>
                  {saving ? 'Création…' : 'Démarrer le challenge'}
                </button>
              </form>
            ) : (
              <button type="button" className="btn-primary challenge-create-button" onClick={() => setFormOpen(true)}>
                + Nouveau challenge
              </button>
            )}

            <p className="challenge-progress-disclaimer">
              Le pourcentage de l’objectif est un repère de progression, pas une prédiction du résultat final.
            </p>
          </section>
        </div>
      )}
    </>
  )
}
