use rusqlite::Connection;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct PlayerStats {
    pub player_name: String,
    pub game_count: i64,
    pub hand_count: i64,
    pub total_chips: i64,
    pub chips_per_game: f64,
    pub heads_up_hands: i64,
    pub three_way_hands: i64,
    pub last_seen: String,
}

pub fn get_player_stats(conn: &Connection) -> Result<Vec<PlayerStats>, rusqlite::Error> {
    let mut stmt = conn.prepare(
        r#"SELECT hp.player_name,
                  COUNT(DISTINCT h.tournament_id) AS game_count,
                  COUNT(DISTINCT h.id) AS hand_count,
                  COALESCE(SUM(hp.realized_cev), 0) AS total_chips,
                  COUNT(DISTINCT CASE WHEN h.player_count = 2 THEN h.id END) AS heads_up_hands,
                  COUNT(DISTINCT CASE WHEN h.player_count = 3 THEN h.id END) AS three_way_hands,
                  MAX(h.timestamp) AS last_seen
           FROM hand_players hp
           JOIN hands h ON h.id = hp.hand_id
           JOIN tournaments t ON t.id = h.tournament_id
           WHERE hp.hero = 0
             AND hp.player_name <> t.player_name
           GROUP BY hp.player_name
           ORDER BY game_count DESC, hand_count DESC, hp.player_name COLLATE NOCASE ASC"#,
    )?;

    let rows = stmt.query_map([], |row| {
        let game_count: i64 = row.get(1)?;
        let total_chips: i64 = row.get(3)?;
        Ok(PlayerStats {
            player_name: row.get(0)?,
            game_count,
            hand_count: row.get(2)?,
            total_chips,
            chips_per_game: if game_count > 0 {
                total_chips as f64 / game_count as f64
            } else {
                0.0
            },
            heads_up_hands: row.get(4)?,
            three_way_hands: row.get(5)?,
            last_seen: row.get(6)?,
        })
    })?;

    rows.collect()
}

#[cfg(test)]
mod tests {
    use super::get_player_stats;
    use rusqlite::{params, Connection};

    fn create_db() -> Connection {
        let conn = Connection::open_in_memory().expect("open database");
        conn.execute_batch(
            r#"
            CREATE TABLE tournaments (id TEXT PRIMARY KEY, player_name TEXT NOT NULL);
            CREATE TABLE hands (
                id TEXT PRIMARY KEY,
                tournament_id TEXT NOT NULL,
                player_count INTEGER NOT NULL,
                timestamp TEXT NOT NULL
            );
            CREATE TABLE hand_players (
                hand_id TEXT NOT NULL,
                player_name TEXT NOT NULL,
                hero INTEGER NOT NULL,
                realized_cev INTEGER NOT NULL
            );
            INSERT INTO tournaments VALUES ('T1', 'Hero'), ('T2', 'Hero');
            INSERT INTO hands VALUES
                ('H1', 'T1', 3, '2026-01-01T10:00:00Z'),
                ('H2', 'T1', 2, '2026-01-01T10:01:00Z'),
                ('H3', 'T2', 2, '2026-01-02T10:00:00Z');
            "#,
        )
        .expect("create schema");
        conn
    }

    #[test]
    fn aggregates_opponents_across_unique_games_and_excludes_hero() {
        let conn = create_db();
        for (hand, name, hero, cev) in [
            ("H1", "Alice", 0, 80),
            ("H1", "Hero", 1, -80),
            ("H2", "Alice", 0, -20),
            ("H2", "Bob", 0, 15),
            ("H3", "Alice", 0, 40),
        ] {
            conn.execute(
                "INSERT INTO hand_players VALUES (?1, ?2, ?3, ?4)",
                params![hand, name, hero, cev],
            )
            .expect("insert player");
        }

        let players = get_player_stats(&conn).expect("query players");
        assert_eq!(players.len(), 2);

        let alice = players
            .iter()
            .find(|player| player.player_name == "Alice")
            .expect("Alice is listed");
        assert_eq!(alice.game_count, 2);
        assert_eq!(alice.hand_count, 3);
        assert_eq!(alice.total_chips, 100);
        assert_eq!(alice.chips_per_game, 50.0);
        assert_eq!(alice.heads_up_hands, 2);
        assert_eq!(alice.three_way_hands, 1);
        assert_eq!(alice.last_seen, "2026-01-02T10:00:00Z");
    }
}
