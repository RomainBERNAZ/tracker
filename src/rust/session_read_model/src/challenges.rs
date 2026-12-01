use super::{list_tournaments, TournamentRow};
use chrono::{DateTime, Duration, SecondsFormat, Utc};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ChallengeMetric {
    CevCumulative,
    ResultEur,
    EvEur,
}

impl ChallengeMetric {
    fn as_str(self) -> &'static str {
        match self {
            Self::CevCumulative => "cev_cumulative",
            Self::ResultEur => "result_eur",
            Self::EvEur => "ev_eur",
        }
    }

    fn from_str(value: &str) -> Option<Self> {
        match value {
            "cev_cumulative" => Some(Self::CevCumulative),
            "result_eur" => Some(Self::ResultEur),
            "ev_eur" => Some(Self::EvEur),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct Challenge {
    pub id: i64,
    pub metric: ChallengeMetric,
    pub target: f64,
    pub duration_days: i64,
    pub started_at: String,
    pub ends_at: String,
    pub created_at: String,
    pub current_value: Option<f64>,
    pub tournament_count: i64,
    pub adjusted_all_in_count: i64,
}

#[derive(Debug)]
struct StoredChallenge {
    id: i64,
    metric: String,
    target: f64,
    duration_days: i64,
    started_at: String,
    ends_at: String,
    created_at: String,
}

#[derive(Debug, Default, PartialEq)]
struct ChallengeMetrics {
    cev_cumulative: i64,
    result_eur: f64,
    ev_correction_eur: f64,
    tournament_count: i64,
    adjusted_all_in_count: i64,
}

impl ChallengeMetrics {
    fn ev_eur(&self) -> Option<f64> {
        (self.adjusted_all_in_count > 0).then_some(self.result_eur + self.ev_correction_eur)
    }

    fn value_for(&self, metric: ChallengeMetric) -> Option<f64> {
        match metric {
            ChallengeMetric::CevCumulative => Some(self.cev_cumulative as f64),
            ChallengeMetric::ResultEur => Some(self.result_eur),
            ChallengeMetric::EvEur => self.ev_eur(),
        }
    }
}

pub fn create_challenge(
    conn: &Connection,
    metric: ChallengeMetric,
    target: f64,
    duration_days: i64,
) -> Result<i64, String> {
    if !target.is_finite() || target <= 0.0 {
        return Err("L’objectif doit être un nombre positif.".to_string());
    }
    if metric == ChallengeMetric::CevCumulative && target.fract() != 0.0 {
        return Err("Un objectif cEV doit être un nombre entier de jetons.".to_string());
    }
    if !(1..=3650).contains(&duration_days) {
        return Err("La durée doit être comprise entre 1 et 3650 jours.".to_string());
    }

    let started_at = Utc::now();
    let ends_at = started_at
        .checked_add_signed(Duration::days(duration_days))
        .ok_or_else(|| "La date de fin du challenge est invalide.".to_string())?;
    let started_at = started_at.to_rfc3339_opts(SecondsFormat::Millis, true);
    let ends_at = ends_at.to_rfc3339_opts(SecondsFormat::Millis, true);

    conn.execute(
        "INSERT INTO challenges (metric, target, duration_days, started_at, ends_at)
         VALUES (?1, ?2, ?3, ?4, ?5)",
        params![metric.as_str(), target, duration_days, started_at, ends_at],
    )
    .map_err(|error| error.to_string())?;

    Ok(conn.last_insert_rowid())
}

pub fn list_challenges(conn: &Connection) -> Result<Vec<Challenge>, String> {
    let stored_challenges = {
        let mut statement = conn
            .prepare(
                "SELECT id, metric, target, duration_days, started_at, ends_at, created_at
                 FROM challenges
                 ORDER BY created_at DESC, id DESC",
            )
            .map_err(|error| error.to_string())?;
        let rows = statement
            .query_map([], |row| {
                Ok(StoredChallenge {
                    id: row.get(0)?,
                    metric: row.get(1)?,
                    target: row.get(2)?,
                    duration_days: row.get(3)?,
                    started_at: row.get(4)?,
                    ends_at: row.get(5)?,
                    created_at: row.get(6)?,
                })
            })
            .map_err(|error| error.to_string())?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|error| error.to_string())?
    };

    if stored_challenges.is_empty() {
        return Ok(Vec::new());
    }

    let tournaments = list_tournaments(conn, None, None).map_err(|error| error.to_string())?;
    stored_challenges
        .into_iter()
        .map(|stored| {
            let metric = ChallengeMetric::from_str(&stored.metric)
                .ok_or_else(|| format!("Métrique de challenge inconnue : {}.", stored.metric))?;
            let started_at = DateTime::parse_from_rfc3339(&stored.started_at)
                .map_err(|error| format!("Date de début du challenge invalide : {error}"))?;
            let ends_at = DateTime::parse_from_rfc3339(&stored.ends_at)
                .map_err(|error| format!("Date de fin du challenge invalide : {error}"))?;
            let metrics = summarize_challenge(&tournaments, started_at, ends_at)?;

            Ok(Challenge {
                id: stored.id,
                metric,
                target: stored.target,
                duration_days: stored.duration_days,
                started_at: stored.started_at,
                ends_at: stored.ends_at,
                created_at: stored.created_at,
                current_value: metrics.value_for(metric),
                tournament_count: metrics.tournament_count,
                adjusted_all_in_count: metrics.adjusted_all_in_count,
            })
        })
        .collect()
}

fn summarize_challenge(
    tournaments: &[TournamentRow],
    started_at: DateTime<chrono::FixedOffset>,
    ends_at: DateTime<chrono::FixedOffset>,
) -> Result<ChallengeMetrics, String> {
    let mut metrics = ChallengeMetrics::default();
    for tournament in tournaments {
        let tournament_started_at =
            DateTime::parse_from_rfc3339(&tournament.started_at).map_err(|error| {
                format!(
                    "Date de début invalide pour le tournoi {} : {error}",
                    tournament.id
                )
            })?;
        if tournament_started_at < started_at || tournament_started_at >= ends_at {
            continue;
        }

        metrics.cev_cumulative += tournament.hero_cev_sum;
        metrics.result_eur += tournament.net_eur;
        metrics.ev_correction_eur += tournament.all_in_correction_eur.unwrap_or(0.0);
        metrics.tournament_count += 1;
        metrics.adjusted_all_in_count += tournament.adjusted_all_in_count;
    }
    Ok(metrics)
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::Connection;

    fn tournament(
        id: &str,
        started_at: &str,
        cev: i64,
        result_eur: f64,
        ev_correction_eur: Option<f64>,
        adjusted_all_in_count: i64,
    ) -> TournamentRow {
        TournamentRow {
            id: id.to_string(),
            room: None,
            player_name: "Hero".to_string(),
            buy_in_euros: 1.0,
            rake_euros: 0.1,
            prizepool_euros: 3.0,
            multiplier: 3,
            finish_position: 1,
            started_at: started_at.to_string(),
            duration_secs: 600,
            net_eur: result_eur,
            hand_count: 10,
            hero_cev_sum: cev,
            all_in_correction_eur: ev_correction_eur,
            adjusted_all_in_count,
            calculated_all_in_count: adjusted_all_in_count,
            wsd_cev_sum: 0,
            sd_cev_sum: 0,
        }
    }

    #[test]
    fn sums_only_tournaments_inside_the_challenge_and_tracks_ev_correction() {
        let tournaments = vec![
            tournament("start", "2026-01-01T00:00:00Z", 100, 4.0, Some(1.0), 1),
            tournament("inside", "2026-01-15T00:00:00Z", -25, -2.0, None, 0),
            tournament("end", "2026-02-01T00:00:00Z", 500, 50.0, Some(10.0), 1),
            tournament("before", "2025-12-31T23:59:59Z", 200, 20.0, Some(5.0), 1),
        ];
        let started_at = DateTime::parse_from_rfc3339("2026-01-01T00:00:00Z").unwrap();
        let ends_at = DateTime::parse_from_rfc3339("2026-02-01T00:00:00Z").unwrap();

        let metrics = summarize_challenge(&tournaments, started_at, ends_at).unwrap();

        assert_eq!(metrics.cev_cumulative, 75);
        assert_eq!(metrics.result_eur, 2.0);
        assert_eq!(metrics.ev_eur(), Some(3.0));
        assert_eq!(metrics.tournament_count, 2);
        assert_eq!(metrics.adjusted_all_in_count, 1);
    }

    #[test]
    fn euro_ev_is_unavailable_without_an_eligible_all_in_adjustment() {
        let metrics = ChallengeMetrics {
            result_eur: 12.0,
            tournament_count: 2,
            ..ChallengeMetrics::default()
        };

        assert_eq!(metrics.value_for(ChallengeMetric::ResultEur), Some(12.0));
        assert_eq!(metrics.value_for(ChallengeMetric::EvEur), None);
    }

    #[test]
    fn challenge_creation_validates_targets_and_duration_before_writing() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE challenges (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                metric TEXT NOT NULL,
                target REAL NOT NULL,
                duration_days INTEGER NOT NULL,
                started_at TEXT NOT NULL,
                ends_at TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT 'now'
            )",
        )
        .unwrap();

        assert!(create_challenge(&conn, ChallengeMetric::CevCumulative, 0.0, 7).is_err());
        assert!(create_challenge(&conn, ChallengeMetric::CevCumulative, 1.5, 7).is_err());
        assert!(create_challenge(&conn, ChallengeMetric::ResultEur, 10.0, 0).is_err());
        assert!(create_challenge(&conn, ChallengeMetric::ResultEur, 10.0, 3651).is_err());
        assert_eq!(
            create_challenge(&conn, ChallengeMetric::CevCumulative, 1000.0, 30).unwrap(),
            1
        );
    }
}
