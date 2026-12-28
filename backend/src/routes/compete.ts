import { addScore } from "../cache/leaderboard";
import { database } from "../database";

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
  const rows = database().prepare(`SELECT account, account_name AS name, MAX(score) AS score FROM (
      SELECT p.account, p.account_name, SUM(a.points) AS score FROM room_players p
      JOIN room_answers a ON a.player = p.id
      WHERE p.code = ? AND p.account IS NOT NULL AND p.account != ? GROUP BY p.id
    ) GROUP BY account`).all(code, owner);
  for (const row of rows) {
    if (!Number(row.score)) continue;
    void addScore(String(row.account), String(row.name), Number(row.score))
      .catch(err => console.error("Could not record a match score:", err));
  }
}
