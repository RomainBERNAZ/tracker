import { useEffect, useMemo, useState } from 'react'
import { api, PlayerStats } from '../api'
import './Players.css'

type PlayerFilter = 'all' | 'reg' | 'fish'

const REG_GAME_THRESHOLD = 50

function playerTag(gameCount: number): 'Reg' | 'Fish' {
  return gameCount >= REG_GAME_THRESHOLD ? 'Reg' : 'Fish'
}

function formatLastSeen(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

export default function Players() {
  const [players, setPlayers] = useState<PlayerStats[]>([])
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<PlayerFilter>('all')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api.getPlayerStats()
      .then(setPlayers)
      .catch((cause: unknown) => setError(errorMessage(cause)))
      .finally(() => setLoading(false))
  }, [])

  const filteredPlayers = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('fr-FR')
    return players.filter((player) => {
      const matchesSearch = player.player_name.toLocaleLowerCase('fr-FR').includes(query)
      const matchesFilter = filter === 'all' || playerTag(player.game_count).toLowerCase() === filter
      return matchesSearch && matchesFilter
    })
  }, [players, search, filter])

  const regCount = players.filter((player) => player.game_count >= REG_GAME_THRESHOLD).length
  const fishCount = players.length - regCount

  return (
    <div className="players-page">
      <div className="page-header">
        <h1>Joueurs</h1>
        <p>Adversaires rencontrés dans {players.reduce((sum, player) => sum + player.game_count, 0)} games · classification indicative basée sur le volume</p>
      </div>

      <div className="stats-bar">
        <div className="stat-card">
          <div className="label">Adversaires</div>
          <div className="value">{players.length}</div>
        </div>
        <div className="stat-card">
          <div className="label">Regs estimés</div>
          <div className="value player-reg-value">{regCount}</div>
        </div>
        <div className="stat-card">
          <div className="label">Fish / échantillon court</div>
          <div className="value player-fish-value">{fishCount}</div>
        </div>
      </div>

      <div className="players-controls">
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.currentTarget.value)}
          placeholder="Rechercher un pseudo…"
          aria-label="Rechercher un joueur"
        />
        <div className="players-filter" aria-label="Filtrer par profil">
          {(['all', 'reg', 'fish'] as const).map((value) => (
            <button
              key={value}
              type="button"
              className={filter === value ? 'active' : ''}
              onClick={() => setFilter(value)}
            >
              {value === 'all' ? 'Tous' : value === 'reg' ? 'Regs' : 'Fish'}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <p className="players-message">Chargement des joueurs…</p>
      ) : error ? (
        <p className="players-message players-error" role="alert">Impossible de charger les joueurs : {error}</p>
      ) : players.length === 0 ? (
        <p className="players-message">Aucun adversaire trouvé. Importez des historiques de mains pour commencer.</p>
      ) : (
        <>
          <div className="players-note">
            Reg à partir de {REG_GAME_THRESHOLD} games, Fish en dessous. Le cEV affiché est une estimation à partir des variations de stack, non corrigée de l’EV all-in adverse.
          </div>
          <div className="table-wrap players-table-wrap">
            <table>
              <thead>
                <tr>
                  <th scope="col">Joueur</th>
                  <th scope="col">Profil</th>
                  <th scope="col">Games</th>
                  <th scope="col">Mains</th>
                  <th scope="col">cEV estimé / game</th>
                  <th scope="col">HU</th>
                  <th scope="col">3-max</th>
                  <th scope="col">Dernière fois</th>
                </tr>
              </thead>
              <tbody>
                {filteredPlayers.map((player) => {
                  const tag = playerTag(player.game_count)
                  return (
                    <tr key={player.player_name}>
                      <td className="player-name">{player.player_name}</td>
                      <td><span className={`player-tag ${tag.toLowerCase()}`}>{tag}</span></td>
                      <td>{player.game_count}</td>
                      <td>{player.hand_count.toLocaleString('fr-FR')}</td>
                      <td className={player.chips_per_game >= 0 ? 'positive' : 'negative'}>
                        {player.chips_per_game > 0 ? '+' : ''}{player.chips_per_game.toFixed(1)}
                      </td>
                      <td>{player.heads_up_hands.toLocaleString('fr-FR')}</td>
                      <td>{player.three_way_hands.toLocaleString('fr-FR')}</td>
                      <td>{formatLastSeen(player.last_seen)}</td>
                    </tr>
                  )
                })}
                {filteredPlayers.length === 0 && (
                  <tr><td colSpan={8} className="players-empty">Aucun joueur ne correspond à ces filtres.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  )
}
