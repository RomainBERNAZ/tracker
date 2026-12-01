import { useEffect, useMemo, useState } from 'react'
import { api } from '../api'
import type { TournamentRow } from '../api'
import { TournamentFilters } from '../components/TournamentFilters'
import { createReviewState } from '../reviewState'
import { FORMATS, selectPeriods } from './hittingBoardStats'
import type { Format } from './hittingBoardStats'
import { CATEGORIES, SAMPLES, THRESHOLDS, analyze, compareThreshold, count } from './finalHandStats'
import type { Category, FinalHand, SampleMode, Side, Threshold } from './finalHandStats'
import { DEFAULT_FILTER } from './tournamentFilters'

const useFilter = createReviewState(() => DEFAULT_FILTER)
const useFormat = createReviewState<Format>(() => 'all')
const useSample = createReviewState<SampleMode | null>(() => null)
const formats = ['all', 2, 3] as const
const fmt = (n: number) => n.toLocaleString('fr-FR', { maximumFractionDigits: 1 })
const percent = (n: number, total: number) => total ? `${fmt(100 * n / total)} %` : '—'
const gap = (a: number, na: number, b: number, nb: number) => {
  if (!na || !nb) return '—'
  const delta = 100 * (a / na - b / nb)
  return `${delta > 0 ? '+' : ''}${fmt(delta)} pp`
}

type Row = { label: string, hero: number, opponents: number, threshold?: Threshold }

export function DistributionChart({ hero, opponents }: { hero: Side, opponents: Side }) {
  const categories = Object.keys(CATEGORIES) as Category[]
  const max = Math.max(0.01, ...categories.flatMap((c) => [
    hero.exploitable ? hero.categories[c] / hero.exploitable : 0,
    opponents.exploitable ? opponents.categories[c] / opponents.exploitable : 0,
  ]))
  const sides = [
    { key: 'pair', label: 'Hero', side: hero },
    { key: 'draw', label: 'Adversaires', side: opponents },
  ] as const
  return <section aria-labelledby="final-chart-title" className="board-panel">
    <h2 id="final-chart-title">Répartition des combinaisons à la river</h2>
    <ul className="board-legend">
      {sides.map(({ key, label }) => <li key={key}><span className={`board-${key}`} aria-hidden="true" />{label}</li>)}
    </ul>
    <ul className="board-chart">
      {categories.flatMap((category) => sides.map(({ key, label, side }) => {
        const value = side.categories[category]
        const text = `${percent(value, side.exploitable)} (${fmt(value)} / ${fmt(side.exploitable)})`
        return <li key={`${category}-${key}`}>
          <strong>{key === 'pair' ? CATEGORIES[category] : ''}</strong>
          <div className="board-bar" role="img" aria-label={`${CATEGORIES[category]} · ${label} : ${text}`}>
            {value > 0 && <span className={`board-${key}`} title={`${label} : ${text}`}
              style={{ width: `${100 * value / side.exploitable / max}%` }} />}
          </div>
          <span className="board-chart-value">{label} · {text}</span>
        </li>
      }))}
    </ul>
    <p>Chaque barre est rapportée aux mains exploitables du camp concerné ; l’échelle est commune aux deux camps.</p>
  </section>
}

export default function FinalHands() {
  const [filter, setFilter] = useFilter()
  const [format, setFormat] = useFormat()
  const [chosenSample, setSample] = useSample()
  const [data, setData] = useState<{ tournaments: TournamentRow[], hands: FinalHand[] } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let active = true
    Promise.all([api.getTournaments(), api.getFinalHands()])
      .then(([tournaments, hands]) => { if (active) setData({ tournaments, hands }) })
      .catch((cause) => { if (active) setError(String(cause)) })
    return () => { active = false }
  }, [attempt])

  const periods = useMemo(() => selectPeriods(data?.tournaments ?? [], filter), [data, filter])
  const complete = useMemo(() => analyze(data?.hands ?? [], periods.current, format, 'complete'), [data, periods, format])
  const sample = chosenSample ?? (complete.clusters.length ? 'complete' : 'known')
  const result = useMemo(() => sample === 'complete' ? complete
    : analyze(data?.hands ?? [], periods.current, format, sample), [complete, data, periods, format, sample])
  const { hero, opponents } = result
  const rows: Row[] = [
    ...(Object.keys(CATEGORIES) as Category[]).map((c) => ({
      label: CATEGORIES[c], hero: hero.categories[c], opponents: opponents.categories[c],
    })),
    ...(Object.keys(THRESHOLDS) as Threshold[]).map((threshold) => ({
      label: THRESHOLDS[threshold], hero: count(hero, threshold), opponents: count(opponents, threshold), threshold,
    })),
  ]

  return <div className="hitting-board">
    <div className="page-header">
      <h2>Combinaisons à la river</h2>
      <p>Fréquence des catégories de mains finales de Hero et de ses adversaires, à partir des cartes réellement connues.</p>
    </div>
    {error && <p role="alert">Impossible de charger les historiques : {error}{' '}
      <button type="button" onClick={() => { setError(null); setAttempt(attempt + 1) }}>Réessayer</button></p>}
    {!data && !error && <p role="status">Analyse des historiques…</p>}
    {data && <>
      <fieldset className="filter-group board-format">
        <legend>Joueurs distribués</legend>
        <div className="period-pill-bar">{formats.map((value) => (
          <button key={value} type="button" className={`period-pill${format === value ? ' period-pill-active' : ''}`}
            aria-pressed={format === value} onClick={() => setFormat(value)}>{FORMATS[value]}</button>
        ))}</div>
      </fieldset>
      <fieldset className="filter-group board-format">
        <legend>Échantillon</legend>
        <div className="period-pill-bar">{(Object.keys(SAMPLES) as SampleMode[]).map((value) => (
          <button key={value} type="button" className={`period-pill${sample === value ? ' period-pill-active' : ''}`}
            aria-pressed={sample === value} onClick={() => setSample(value)}>{SAMPLES[value]}</button>
        ))}</div>
      </fieldset>
      <TournamentFilters tournaments={data.tournaments} value={filter} onChange={setFilter} />
      {sample === 'complete'
        ? <p>Seules les mains où la room révèle les cartes de tous les joueurs, même couchés (historiques Betclic),
          sont retenues : Hero et adversaires sont comparés sur les mêmes boards, sans biais de sélection.</p>
        : <p role="note"><strong>Biais :</strong> les cartes adverses connues uniquement au showdown proviennent de joueurs
          qui ont payé jusqu’au bout, donc de mains plus fortes que la moyenne. Les fréquences adverses sont
          surestimées et aucun test n’est proposé dans ce mode.</p>}
      {periods.invalid ? <p role="alert">La plage de dates est invalide.</p> : <>
        <section aria-label="Résumé de la sélection">
          <dl className="board-kpis">
            <div><dt>Mains analysées</dt><dd>{fmt(result.hands)}</dd><small>{FORMATS[format]} · période sélectionnée</small></div>
            <div><dt>Mains jusqu’à la river</dt><dd>{fmt(result.river)}</dd><small>board complet et historique cohérent</small></div>
            <div><dt>Hero exploitable</dt><dd>{percent(hero.exploitable, hero.analysed)}</dd>
              <small>{fmt(hero.exploitable)} / {fmt(hero.analysed)} mains</small></div>
            <div><dt>Adversaires exploitables</dt><dd>{percent(opponents.exploitable, opponents.analysed)}</dd>
              <small>{fmt(opponents.exploitable)} / {fmt(opponents.analysed)} mains-joueur</small></div>
          </dl>
          {hero.exploitable + opponents.exploitable === 0 && <p>Aucune main exploitable dans cette sélection.</p>}
        </section>
        <section aria-labelledby="final-table-title" className="board-panel">
          <h2 id="final-table-title">Comparatif Hero / adversaires</h2>
          <div className="stack-table-wrap"><table className="stack-table">
            <thead><tr><th scope="col">Combinaison</th><th scope="col">Hero</th><th scope="col">Adversaires</th>
              <th scope="col">Écart</th><th scope="col">Occurrences (Hero / adv.)</th>
              {sample === 'complete' && <th scope="col">Test</th>}</tr></thead>
            <tbody>{rows.map(({ label, hero: h, opponents: o, threshold }) => {
              const p = threshold && sample === 'complete' ? compareThreshold(result.clusters, threshold) : null
              return <tr key={label}>
                <th scope="row">{threshold ? <strong>{label}</strong> : label}</th>
                <td>{percent(h, hero.exploitable)}</td>
                <td>{percent(o, opponents.exploitable)}</td>
                <td>{gap(h, hero.exploitable, o, opponents.exploitable)}</td>
                <td>{fmt(h)} / {fmt(o)}</td>
                {sample === 'complete' && <td>{!threshold ? '' : p == null ? 'Volume insuffisant'
                  : `${p < 0.05 ? 'Écart significatif' : 'Pas d’écart significatif'} · p ajustée ${p < 0.001 ? '< 0,001'
                    : `= ${p.toLocaleString('fr-FR', { maximumFractionDigits: 4 })}`}`}</td>}
              </tr>
            })}</tbody>
          </table></div>
          <p>Fréquences calculées sur les mains exploitables de chaque camp ({fmt(hero.exploitable)} pour Hero,
            {' '}{fmt(opponents.exploitable)} pour les adversaires). Écart = Hero − adversaires, en points de pourcentage.</p>
          <p>« Board seul » : le board fait la combinaison sans les cartes du joueur (paire, brelan, deux paires, quinte,
            couleur… du board, cartes privatives en simple kicker). Ces mains restent dans le dénominateur mais ne comptent
            dans aucun seuil « ou mieux ».</p>
          {sample === 'complete' && <p>Test bilatéral sur l’écart de fréquence, variance calculée par main (les joueurs d’une
            même main partagent le board), seuil de 5 % corrigé pour les 3 seuils. Minimum : 30 mains, 5 succès et
            5 échecs par camp.</p>}
        </section>
        <DistributionChart hero={hero} opponents={opponents} />
        <details className="board-panel"><summary>Couverture des historiques</summary>
          <div className="stack-table-wrap"><table>
            <thead><tr><th scope="col">Mains exclues</th><th scope="col">Nombre</th></tr></thead>
            <tbody>
              <tr><th scope="row">Main terminée avant la river (board incomplet)</th><td>{fmt(result.excluded.no_river)}</td></tr>
              <tr><th scope="row">Historique incomplet ou cartes incohérentes (doublons, joueurs manquants)</th>
                <td>{fmt(result.excluded.incomplete)}</td></tr>
              {sample === 'complete' && <tr><th scope="row">Cartes d’au moins un joueur non distribuées dans l’historique</th>
                <td>{fmt(result.excluded.partial)}</td></tr>}
            </tbody>
          </table></div>
          <p>Une carte non révélée n’est jamais assimilée à une main faible : le joueur est simplement exclu.
            Chaque main-joueur est comptée une seule fois. Winamax ne révèle les cartes adverses qu’au showdown ;
            Betclic liste les cartes de tous les joueurs, y compris ceux qui se couchent.</p>
        </details>
      </>}
    </>}
  </div>
}
