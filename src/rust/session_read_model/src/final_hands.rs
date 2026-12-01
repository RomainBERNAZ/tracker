use super::json;
use rs_poker::core::{Card, CoreRank, Rank, Rankable, Suit, Value};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

/// Final hand category credited to a player at the river.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Category {
    HighCard,
    Pair,
    TwoPair,
    Trips,
    Straight,
    Flush,
    FullHouse,
    Quads,
    StraightFlush,
    /// The board alone makes the hand; the hole cards add at most a kicker.
    BoardOnly,
}

/// How a player's hole cards became known.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Source {
    /// Known whatever the action: Hero's cards, or cards the room lists for every player.
    Dealt,
    /// Known only because the player reached showdown (selection-biased).
    Showdown,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Status {
    Ok,
    /// The hand ended before the river: no final board to evaluate.
    NoRiver,
    /// Seats missing from the history, or board/hole cards malformed or conflicting.
    Incomplete,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct Seat {
    pub hero: bool,
    pub source: Option<Source>,
    pub category: Option<Category>,
}

#[derive(Debug, Serialize)]
pub struct HandRow {
    pub tournament_id: String,
    /// Players dealt in the hand.
    pub players: u32,
    pub status: Status,
    pub seats: Vec<Seat>,
}

#[derive(Deserialize)]
struct Player {
    name: String,
    hero: bool,
}

#[derive(Deserialize)]
struct Known(String, String, String);

fn parse_card(card: &str) -> Option<Card> {
    let mut chars = card.chars();
    let (Some(value), Some(suit), None) = (chars.next(), chars.next(), chars.next()) else {
        return None;
    };
    Some(Card::new(Value::from_char(value)?, Suit::from_char(suit)?))
}

fn pair_values(cards: &[Card]) -> Vec<Value> {
    let mut values: Vec<_> = cards.iter().map(|card| card.value).collect();
    values.sort_unstable_by(|a, b| b.cmp(a));
    values.dedup();
    values.retain(|&value| cards.iter().filter(|card| card.value == value).count() >= 2);
    values.truncate(2);
    values
}

/// Best category of hole cards + board, without crediting what the board makes alone.
pub fn classify(hole: [Card; 2], board: &[Card; 5]) -> Category {
    let mut cards = board.to_vec();
    cards.extend(hole);
    let full: Rank = cards.rank();
    let board_rank: Rank = board.as_slice().rank();
    let category = full.category();
    let improves = match category {
        _ if category > board_rank.category() => true,
        CoreRank::HighCard => true,
        // A second pair or a full house would raise the category: the hole cards are a kicker.
        CoreRank::OnePair | CoreRank::ThreeOfAKind | CoreRank::FourOfAKind => false,
        CoreRank::TwoPair => pair_values(&cards) != pair_values(board),
        CoreRank::Straight | CoreRank::Flush | CoreRank::FullHouse | CoreRank::StraightFlush => {
            full > board_rank
        }
    };
    if !improves {
        return Category::BoardOnly;
    }
    match category {
        CoreRank::HighCard => Category::HighCard,
        CoreRank::OnePair => Category::Pair,
        CoreRank::TwoPair => Category::TwoPair,
        CoreRank::ThreeOfAKind => Category::Trips,
        CoreRank::Straight => Category::Straight,
        CoreRank::Flush => Category::Flush,
        CoreRank::FullHouse => Category::FullHouse,
        CoreRank::FourOfAKind => Category::Quads,
        CoreRank::StraightFlush => Category::StraightFlush,
    }
}

fn evaluate(
    players: &[Player],
    board: Option<&str>,
    dealt: &[Known],
    shown: &[Known],
) -> (Status, Vec<Seat>) {
    let board: Vec<String> = board
        .and_then(|raw| serde_json::from_str(raw).ok())
        .unwrap_or_default();
    if board.len() < 5 {
        return (Status::NoRiver, Vec::new());
    }
    let Some(board) = board
        .iter()
        .map(|card| parse_card(card))
        .collect::<Option<Vec<_>>>()
        .and_then(|cards| <[Card; 5]>::try_from(cards).ok())
    else {
        return (Status::Incomplete, Vec::new());
    };
    let names: HashSet<&str> = players.iter().map(|p| p.name.as_str()).collect();
    if names.len() != players.len()
        || dealt
            .iter()
            .chain(shown)
            .any(|Known(name, ..)| !names.contains(name.as_str()))
    {
        return (Status::Incomplete, Vec::new());
    }

    let mut used: HashSet<Card> = board.iter().copied().collect();
    if used.len() != 5 {
        return (Status::Incomplete, Vec::new());
    }
    let mut seats = Vec::with_capacity(players.len());
    for player in players {
        let find = |rows: &[Known]| {
            let mut matches = rows.iter().filter(|Known(name, ..)| *name == player.name);
            let first = matches
                .next()
                .map(|Known(_, a, b)| (parse_card(a), parse_card(b)));
            (first, matches.next().is_some())
        };
        let (dealt_cards, dealt_twice) = find(dealt);
        let (shown_cards, shown_twice) = find(shown);
        if dealt_twice || shown_twice {
            return (Status::Incomplete, Vec::new());
        }
        let (cards, source) = match (dealt_cards, shown_cards) {
            (Some(d), Some(s)) if d != s && d != (s.1, s.0) => {
                return (Status::Incomplete, Vec::new())
            }
            (Some(d), _) => (Some(d), Source::Dealt),
            (None, Some(s)) => (Some(s), Source::Showdown),
            (None, None) => (None, Source::Dealt),
        };
        let seat = match cards {
            None => Seat {
                hero: player.hero,
                source: None,
                category: None,
            },
            Some((Some(a), Some(b))) if a != b && used.insert(a) && used.insert(b) => Seat {
                hero: player.hero,
                source: Some(source),
                category: Some(classify([a, b], &board)),
            },
            Some(_) => return (Status::Incomplete, Vec::new()),
        };
        seats.push(seat);
    }
    (Status::Ok, seats)
}

/// One row per hand: the river category of every player whose hole cards are known.
pub fn get_hands(conn: &Connection) -> rusqlite::Result<Vec<HandRow>> {
    let mut stmt = conn.prepare(
        "SELECT h.tournament_id, h.player_count, h.board_cards,
           (SELECT json_group_array(json_object(
                'name', p.player_name,
                'hero', json(CASE WHEN p.hero = 1 THEN 'true' ELSE 'false' END)))
            FROM (SELECT player_name, hero FROM hand_players
                  WHERE hand_id = h.id ORDER BY seat_number) p),
           (SELECT json_group_array(json_array(c.player_name, c.card1, c.card2)) FROM
                (SELECT player_name, card1, card2 FROM hole_cards WHERE hand_id = h.id
                 UNION ALL
                 SELECT player_name, card1, card2 FROM dealt_hole_cards WHERE hand_id = h.id) c),
           (SELECT json_group_array(json_array(s.player_name, s.card1, s.card2))
            FROM showdown_hole_cards s WHERE s.hand_id = h.id)
         FROM hands h ORDER BY h.tournament_id, h.timestamp, h.id",
    )?;
    let mut rows = stmt.query([])?;
    let mut result = Vec::new();
    while let Some(row) = rows.next()? {
        let players: Vec<Player> = json(row, 3)?;
        let dealt: Vec<Known> = json(row, 4)?;
        let shown: Vec<Known> = json(row, 5)?;
        let count: u32 = row.get(1)?;
        let (status, seats) =
            if players.len() != count as usize || players.iter().filter(|p| p.hero).count() != 1 {
                (Status::Incomplete, Vec::new())
            } else {
                evaluate(
                    &players,
                    row.get::<_, Option<String>>(2)?.as_deref(),
                    &dealt,
                    &shown,
                )
            };
        result.push(HandRow {
            tournament_id: row.get(0)?,
            players: count,
            status,
            seats,
        });
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cards<const N: usize>(text: &str) -> [Card; N] {
        text.split_whitespace()
            .map(|card| parse_card(card).unwrap())
            .collect::<Vec<_>>()
            .try_into()
            .unwrap()
    }

    #[test]
    fn credits_only_what_the_hole_cards_make() {
        use Category::*;
        for (hole, board, expected) in [
            ("Ah Kd", "2c 5d 9h Js 3c", HighCard),
            ("Ah Kd", "Ac 5d 9h Js 3c", Pair),
            ("Ah Kd", "9c 9d 5h Js 3c", BoardOnly),
            ("Ah 5d", "9c 9d 5h Js 3c", TwoPair),
            ("Kh 2d", "9c 9d 5h 5s 3c", BoardOnly),
            ("Jh Jd", "9c 9d 5h 5s 3c", TwoPair),
            ("Ah Kd", "9c 9d 9h Js 3c", BoardOnly),
            ("Ah Ad", "9c 9d 9h Js 3c", FullHouse),
            ("Ah Kd", "9c 9d 9h 9s 3c", BoardOnly),
            ("Th 2d", "6c 7d 8h 9s 3c", Straight),
            ("2h 3h", "6c 7d 8h 9s Tc", BoardOnly),
            ("Jh 3h", "6c 7d 8h 9s Tc", Straight),
            ("2c 3d", "Ah Kh 9h 7h 4h", BoardOnly),
            ("Qh 3d", "Ah Kh 9h 7h 4h", Flush),
            ("Ah Ad", "Kc Kd Kh 7s 7c", FullHouse),
            ("2h 3d", "Kc Kd Kh 7s 7c", BoardOnly),
            ("Kc 2d", "9c 9d 9h Ks 3c", FullHouse),
            ("9s 2d", "9c 9d 9h Ks 3c", Quads),
            ("5h 4h", "6h 7h 8h Ks 3c", StraightFlush),
        ] {
            assert_eq!(
                classify(cards(hole), &cards(board)),
                expected,
                "{hole} / {board}"
            );
        }
    }

    fn player(name: &str, hero: bool) -> Player {
        Player {
            name: name.into(),
            hero,
        }
    }

    fn known(name: &str, a: &str, b: &str) -> Known {
        Known(name.into(), a.into(), b.into())
    }

    #[test]
    fn keeps_folded_known_cards_and_never_guesses_unknown_ones() {
        let players = [
            player("Hero", true),
            player("Villain", false),
            player("Other", false),
        ];
        let board = Some(r#"["Ac","5d","9h","Js","3c"]"#);
        let (status, seats) = evaluate(
            &players,
            board,
            &[known("Hero", "Ah", "Kd"), known("Villain", "5h", "5s")],
            &[known("Villain", "5s", "5h")],
        );
        assert_eq!(status, Status::Ok);
        assert_eq!(
            seats,
            [
                Seat {
                    hero: true,
                    source: Some(Source::Dealt),
                    category: Some(Category::Pair)
                },
                Seat {
                    hero: false,
                    source: Some(Source::Dealt),
                    category: Some(Category::Trips)
                },
                Seat {
                    hero: false,
                    source: None,
                    category: None
                },
            ]
        );
        let (_, seats) = evaluate(&players, board, &[], &[known("Other", "Jh", "Jd")]);
        assert_eq!(seats[2].source, Some(Source::Showdown));
    }

    #[test]
    fn excludes_hands_without_river_or_with_conflicting_cards() {
        let players = [player("Hero", true), player("Villain", false)];
        let hero = known("Hero", "Ah", "Kd");
        let river = Some(r#"["Ac","5d","9h","Js","3c"]"#);
        for (board, dealt, shown, expected) in [
            (
                Some(r#"["Ac","5d","9h","Js"]"#),
                vec![],
                vec![],
                Status::NoRiver,
            ),
            (None, vec![], vec![], Status::NoRiver),
            (
                Some(r#"["Ac","5d","9h","Js","Jx"]"#),
                vec![],
                vec![],
                Status::Incomplete,
            ),
            (
                Some(r#"["Ac","5d","9h","Js","Js"]"#),
                vec![],
                vec![],
                Status::Incomplete,
            ),
            (
                river,
                vec![known("Villain", "Ac", "2d")],
                vec![],
                Status::Incomplete,
            ),
            (
                river,
                vec![known("Villain", "Ah", "2d")],
                vec![],
                Status::Incomplete,
            ),
            (
                river,
                vec![known("Villain", "Qh", "2d")],
                vec![known("Villain", "Qh", "3d")],
                Status::Incomplete,
            ),
            (
                river,
                vec![known("Stranger", "Qh", "2d")],
                vec![],
                Status::Incomplete,
            ),
        ] {
            let mut dealt = dealt;
            dealt.push(known("Hero", "Ah", "Kd"));
            assert_eq!(
                evaluate(&players, board, &dealt, &shown).0,
                expected,
                "{board:?}"
            );
        }
        assert_eq!(evaluate(&players, river, &[hero], &[]).0, Status::Ok);
    }

    #[test]
    fn reads_imported_hands_with_dealt_cards() {
        let db = hh_ingest::db::open_memory().unwrap();
        let file = std::env::temp_dir().join(format!("final-hands-{}.txt", std::process::id()));
        std::fs::write(&file, include_str!("../../fixtures/betclic_spin.txt")).unwrap();
        hh_ingest::import_history_file_with_conn(
            file.to_str().unwrap(),
            None,
            &db,
            hh_ingest::DEFAULT_HERO,
            None,
        )
        .unwrap();
        std::fs::remove_file(file).unwrap();
        db.execute_batch("PRAGMA query_only = ON;").unwrap();
        let hands = get_hands(&db).unwrap();
        assert_eq!(hands.len(), 3);
        let river: Vec<_> = hands.iter().filter(|h| h.status == Status::Ok).collect();
        assert!(!river.is_empty());
        for hand in river {
            assert_eq!(hand.seats.len(), hand.players as usize);
            assert!(hand
                .seats
                .iter()
                .all(|s| s.source == Some(Source::Dealt) && s.category.is_some()));
        }
        assert!(serde_json::to_value(&hands).unwrap()[0]["status"].is_string());
    }
}
