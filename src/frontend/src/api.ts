import { invoke } from '@tauri-apps/api/core'
import type { TournamentFlops } from './pages/hittingBoardStats'
import type { FinalHand } from './pages/finalHandStats'

function invokeTauri<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const hasTauriRuntime =
    globalThis.window !== undefined &&
    (globalThis.window as typeof globalThis.window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ !== undefined

  if (!hasTauriRuntime) {
    return Promise.reject(
      new Error(
        "Cette interface doit etre ouverte dans l'application desktop Tauri (pas directement dans le navigateur). Lance './dev'.",
      ),
    )
  }

  return invoke<T>(cmd, args)
}

// ─── Types mirroring Rust read models ────────────────────────────────────────

export interface TournamentRow {
  id: string
  room?: 'betclic' | 'winamax' | null
  player_name: string
  buy_in_euros: number
  rake_euros: number
  prizepool_euros: number
  multiplier: number
  finish_position: number
  started_at: string
  duration_secs: number
  net_eur: number
  hand_count: number
  hero_cev_sum: number
  all_in_correction_eur: number | null
  adjusted_all_in_count: number
  calculated_all_in_count: number
  wsd_cev_sum: number
  sd_cev_sum: number
}

export interface PlayerStats {
  player_name: string
  game_count: number
  hand_count: number
  total_chips: number
  chips_per_game: number
  heads_up_hands: number
  three_way_hands: number
  last_seen: string
}

export type HolePair = readonly [string, string]
export type ShortStackMatchup = readonly [HolePair, HolePair]

export interface ShortStackTournament {
  id: string
  started_at: string
  buy_in: number
  net_eur: number
  room: string
}

export interface ShortStackEncounter {
  hand_id: string
  tournament_id: string
  timestamp: string
  villain: string
  position: 'BTN' | 'SB' | 'BB' | '?'
  player_count: number
  effective_bb: number
  villain_bb: number
  hero_bb: number
  rank: number | null
  villain_actions: string[]
  hero_actions: string[]
  villain_cards: HolePair | null
  hero_cards: HolePair | null
  result: 'won' | 'lost' | 'split' | 'multiple'
  hero_ev_bb: number | null
}

export interface ShortStackSnapshot {
  tournaments: ShortStackTournament[]
  encounters: ShortStackEncounter[]
}

export interface HandRow {
  id: string
  tournament_id: string
  level: number
  small_blind: number
  big_blind: number
  timestamp: string
  hero_cev: number
  hero_collected: number
  hero_net_ev: number | null
  hero_allin_equity: number | null
  hero_cards: string | null
  total_pot: number
  seat_count: number
  invariants_ok: boolean
  hero_net_ev_eur: number | null
  has_showdown: boolean | null
  hero_showed: boolean | null
}

export interface PlayerDetailRow {
  seat_number: number
  player_name: string
  starting_stack: number
  ending_stack: number
  contributions: number
  collected: number
  realized_cev: number
  net_ev: number | null
  allin_equity: number | null
  hero: boolean
  hole_cards: string | null
}

export interface ActionRow {
  street: string
  action_index: number
  player_name: string
  action_type: string
  amount: number | null
  increment_amount: number | null
  to_amount: number | null
}

export interface HandDetail {
  hand: HandRow
  players: PlayerDetailRow[]
  actions: ActionRow[]
}

export interface SessionStats {
  total_tournaments: number
  total_hands: number
  total_net_eur: number
  avg_net_eur_per_tournament: number
  wins: number
  second_place: number
  third_place: number
  multiplier_dist: [number, number][]
}

export interface ChipSummary {
  net_chips: number
  net_ev_chips: number
  avg_cev_per_game: number
  wsd_net_chips: number
  sd_net_chips: number
}

export interface ReplayerPlayer {
  seat_number: number
  name: string
  hero: boolean
  starting_stack: number
  current_stack: number
  hole_cards: string | null
  folded: boolean
}

export interface ReplayerStep {
  step_number: number
  street: string
  actor_name: string
  action_type: string
  amount: number | null
  increment_amount: number | null
  to_amount: number | null
  pot_size_after: number
  players_after: ReplayerPlayer[]
  description: string
}

export interface ReplayerState {
  hand_id: string
  tournament_id: string
  table_name: string
  timestamp: string
  level: number
  small_blind: number
  big_blind: number
  players: ReplayerPlayer[]
  button_pos: number
  board: string[]
  current_step: number
  total_steps: number
  steps: ReplayerStep[]
}

export interface HandChipPoint {
  tournament_id: string
  hero_cards: string | null
  hero_position: 'BTN' | 'SB' | 'BB' | 'Middle' | 'Unknown'
  big_blind: number
  player_count: number
  hero_starting_stack: number
  hero_stack_bucket: number | null
  timestamp: string
  realized_cev: number
  net_ev: number | null
  has_showdown: boolean
}

export interface CoachSpot {
  hand_id: string
  tournament_id: string
  timestamp: string
  delta_chips: number
  has_showdown: boolean
  severity: 'low' | 'medium' | 'high'
  reason: string
}

export interface PreflopDuel {
  hero_starting_stack: number
  villain_starting_stack: number
  hero_equity: number | null
  outcome: 'win' | 'loss' | 'split' | null
  issues: string[]
}

export interface PreflopMatchup {
  total_starting_chips: number
  hand_id: string
  tournament_id: string
  timestamp: string
  big_blind: number
  hero_cards: string | null
  realized_cev: number
  net_ev: number | null
  allin_equity: number | null
  opponents: { player_name: string; cards: string | null }[]
  duel: PreflopDuel | null
}

export interface CoachFormatStats {
  hands: number
  vpip_count: number
  vpip_pct: number
  pfr_count: number
  pfr_pct: number
  three_bet_count: number
  three_bet_opportunities: number
  three_bet_pct: number
  limp_count: number
  limp_pct: number
  fold_to_three_bet_count: number
  fold_to_three_bet_opportunities: number
  fold_to_three_bet_pct: number
  feedback: string[]
}

export interface CoachStatsSnapshot {
  early_phase: CoachFormatStats
  mid_phase: CoachFormatStats
  late_phase: CoachFormatStats
  heads_up: CoachFormatStats
}

export interface StackChipTotals {
  net: number
  ev: number
  sd: number
  sd_ev: number
  wsd: number
  wsd_ev: number
}

export interface StackStatsGroup {
  bucket: number
  player_count: number
  hands: number
  preflop: CoachFormatStats
  chips: StackChipTotals
  bb: StackChipTotals
  missing_ev_hands: number
  missing_preflop_hands: number
}

export interface StackStatsSnapshot {
  groups: StackStatsGroup[]
  excluded_hands: number
}

export interface CoachBlunderSpot {
  hand_id: string
  tournament_id: string
  timestamp: string
  level: number
  big_blind: number
  action_kind: 'call' | 'push'
  action_type: string
  hero_stack_bb: number
  action_amount_bb: number
  net_ev_chips: number
  net_ev_bb: number
  allin_equity: number | null
  has_showdown: boolean
  severity: 'bad' | 'critical'
  reason: string
}

export interface HandReview {
  hand_id: string
  note: string
  tags: string[]
  favorite: boolean
  reviewed: boolean
  updated_at: string
}

export interface HandReviewEntry extends HandReview {
  tournament_id: string
  timestamp: string
  level: number
  big_blind: number
  player_count: number
  hero_cev: number
  hero_net_ev: number | null
  hero_cards: string | null
}

export type ChallengeMetric = 'cev_cumulative' | 'result_eur' | 'ev_eur'

export interface Challenge {
  id: number
  metric: ChallengeMetric
  target: number
  duration_days: number
  started_at: string
  ends_at: string
  created_at: string
  current_value: number | null
  tournament_count: number
  adjusted_all_in_count: number
}

export interface GtoRange {
  position: string
  stack_depth: string
  push_range: string[]
  call_range: string[]
  fold_range: string[]
}

export interface ImportResult {
  session_id: string
  total_hands: number
  inserted_hands: number
  skipped_hands: number
  parse_errors: number
  invalid_hands: number
}

export interface BatchImportResult {
  tournaments_total: number
  tournaments_imported: number
  tournaments_failed: number
  total_hands: number
  inserted_hands: number
  skipped_hands: number
  parse_errors: number
  invalid_hands: number
  failures: string[]
}

export interface ImportProgress {
  session_id: string
  total_hands: number
  processed_hands: number
  inserted_hands: number
  skipped_hands: number
  parse_errors: number
  invalid_hands: number
  warnings: string[]
  done: boolean
  error: string | null
}

export interface ClearDataResult {
  tournaments: number
  hands: number
  hand_players: number
  hand_actions: number
  hole_cards: number
  invariant_checks: number
  import_sessions: number
}

export interface BankrollSettings {
  warning_buy_ins: number
  shot_buy_ins: number
  strong_shot_buy_ins: number
  min_cev: number
  min_sample: number
  target_buy_in_cents: number | null
}

export type BankrollMovementKind = 'deposit' | 'withdrawal' | 'correction'

export interface BankrollSnapshot {
  opening_balance_cents: number
  current_balance_cents: number
  imported_profit_cents: number
  movement_total_cents: number
  created_at: string
  settings: BankrollSettings
  tournament_results: { id: string; started_at: string; amount_cents: number }[]
  movements: {
    id: number
    kind: BankrollMovementKind
    amount_cents: number
    note: string
    created_at: string
  }[]
}

// ─── API calls ────────────────────────────────────────────────────────────────

export const api = {
  getBankroll: (): Promise<BankrollSnapshot | null> =>
    invokeTauri('get_bankroll'),

  initializeBankroll: (amountCents: number): Promise<BankrollSnapshot> =>
    invokeTauri('initialize_bankroll', { amountCents }),

  recordBankrollMovement: (kind: BankrollMovementKind, amountCents: number, note: string): Promise<BankrollSnapshot> =>
    invokeTauri('record_bankroll_movement', { kind, amountCents, note }),

  saveBankrollSettings: (settings: BankrollSettings): Promise<BankrollSnapshot> =>
    invokeTauri('save_bankroll_settings', { settings }),

  moveWindowToPrimary: (): Promise<void> =>
    invokeTauri('move_window_to_primary'),

  pickImportFile: (defaultDir?: string | null): Promise<string | null> =>
    invokeTauri('pick_import_file', { defaultDir }),

  pickImportFiles: (defaultDir?: string | null): Promise<string[] | null> =>
    invokeTauri('pick_import_files', { defaultDir }),

  pickImportFolder: (defaultDir?: string | null): Promise<string | null> =>
    invokeTauri('pick_import_folder', { defaultDir }),

  importTournament: (hhPath: string, summaryPath: string): Promise<ImportResult> =>
    invokeTauri('import_tournament', { hhPath, summaryPath }),

  importFolder: (folderPath: string): Promise<BatchImportResult> =>
    invokeTauri('import_folder', { folderPath }),

  getTournaments: (limit?: number, offset?: number): Promise<TournamentRow[]> =>
    invokeTauri('get_tournaments', { limit, offset }),

  getPlayerStats: (): Promise<PlayerStats[]> =>
    invokeTauri('get_player_stats'),

  getHandsForTournament: (tournamentId: string): Promise<HandRow[]> =>
    invokeTauri('get_hands_for_tournament', { tournamentId }),

  getHand: (handId: string): Promise<HandDetail | null> =>
    invokeTauri('get_hand', { handId }),

  getHandForReplay: (handId: string): Promise<ReplayerState | null> =>
    invokeTauri('get_hand_for_replay', { handId }),

  getHandReview: (handId: string): Promise<HandReview | null> =>
    invokeTauri('get_hand_review_cmd', { handId }),

  saveHandReview: (
    handId: string, note: string, tags: readonly string[], favorite: boolean, reviewed: boolean,
  ): Promise<HandReview | null> =>
    invokeTauri('save_hand_review_cmd', { handId, note, tags, favorite, reviewed }),

  getHandReviews: (): Promise<HandReviewEntry[]> =>
    invokeTauri('list_hand_reviews_cmd'),

  getCoachGoal: (): Promise<string> =>
    invokeTauri('get_coach_goal_cmd'),

  saveCoachGoal: (goal: string): Promise<string> =>
    invokeTauri('save_coach_goal_cmd', { goal }),

  getChallenges: (): Promise<Challenge[]> =>
    invokeTauri('list_challenges_cmd'),

  createChallenge: (metric: ChallengeMetric, target: number, durationDays: number): Promise<number> =>
    invokeTauri('create_challenge_cmd', { metric, target, durationDays }),

  getStats: (): Promise<SessionStats> =>
    invokeTauri('get_stats'),

  getChipSummary: (): Promise<ChipSummary> =>
    invokeTauri('get_chip_summary_cmd'),

  getChipEvolution: (): Promise<HandChipPoint[]> =>
    invokeTauri('get_chip_evolution_cmd'),

  getPreflopMatchups: (): Promise<PreflopMatchup[]> =>
    invokeTauri('get_preflop_matchups'),

  getCoachSpots: (limit?: number): Promise<CoachSpot[]> =>
    invokeTauri('get_coach_spots', { limit }),

  getCoachStats: (fromTs?: string | null, toTs?: string | null, buyIns: readonly number[] = []): Promise<CoachStatsSnapshot> =>
    invokeTauri('get_coach_stats_cmd', { fromTs, toTs, buyIns }),

  getStackStats: (tournamentIds: readonly string[]): Promise<StackStatsSnapshot> =>
    invokeTauri('get_stack_stats_cmd', { tournamentIds }),
  getShortStackAnalysis: (): Promise<ShortStackSnapshot> =>
    invokeTauri('get_short_stack_analysis'),
  getHittingBoard: (): Promise<TournamentFlops[]> =>
    invokeTauri('get_hitting_board'),
  getFinalHands: (): Promise<FinalHand[]> =>
    invokeTauri('get_final_hands'),
  getShortStackEquities: (matchups: readonly ShortStackMatchup[]): Promise<(number | null)[]> =>
    invokeTauri('get_short_stack_equities', { matchups }),

  getCoachBlunders: (
    fromTs?: string | null,
    toTs?: string | null,
    limit?: number,
    minSeverity?: 'bad' | 'critical' | null,
    buyIns: readonly number[] = [],
  ): Promise<CoachBlunderSpot[]> =>
    invokeTauri('get_coach_blunders_cmd', { fromTs, toTs, limit, minSeverity, buyIns }),

  getGtoRanges: (): Promise<GtoRange[]> =>
    invokeTauri('get_gto_ranges_cmd'),

  clearAllData: (): Promise<ClearDataResult> =>
    invokeTauri('clear_all_data'),
}
