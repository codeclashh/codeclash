import { addScore } from "../cache/leaderboard";
import { database } from "../database";
import { earn } from "../wallet";

// Correct answers in a row, counting back from the last closed classic question.
export function streaks(code: string, lastClosed: number) {
  const rows = database().prepare(`SELECT a.player, a.round FROM room_answers a
    JOIN room_players p ON p.id = a.player WHERE p.code = ? AND a.points > 0`).all(code);
  const correct = new Set(rows.map(r => r.player + ":" + r.round));
  return (player: string) => {
    let count = 0;
    while (correct.has(player + ":" + (lastClosed - count))) count++;
    return count;
  };
}

// Only signed-in players reach the global leaderboard: anyone can type any nickname.
// The host is left out because they know the answers, and an account counts once per match.
export function recordMatchScores(code: string, owner: string) {
  // Timed matches keep their first-lap points in the player's state; classic sums its answers.
  const rows = database().prepare(`SELECT account, account_name AS name, MAX(score) AS score FROM (
      SELECT p.account, p.account_name,
        CASE WHEN p.state IS NULL THEN COALESCE(SUM(a.points), 0) ELSE json_extract(p.state, '$.board') END AS score
      FROM room_players p LEFT JOIN room_answers a ON a.player = p.id
      WHERE p.code = ? AND p.account IS NOT NULL AND p.account != ? GROUP BY p.id
    ) GROUP BY account`).all(code, owner);
  for (const row of rows) {
    if (!Number(row.score)) continue;
    // Ten for finishing, and more for first-time correct answers.
    earn(String(row.account), 10 + Math.min(40, Math.floor(Number(row.score) / 60)));
    void addScore(String(row.account), String(row.name), Number(row.score))
      .catch(err => console.error("Could not record a match score:", err));
  }
}
