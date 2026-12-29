import { database } from "../database";

export interface OrbitQuestion { text: string; options: string[]; answerIndex: number; audio?: string }
export interface OrbitRoom {
  code: string; round: number; questions: OrbitQuestion[];
}
function flightLog(player: string) {
  return database().prepare("SELECT round, choice, maneuver FROM room_answers WHERE player = ? ORDER BY round").all(player);
}

export function flight(room: OrbitRoom, player: string) {
  const log = flightLog(player);
  const last = log.at(-1);
  const lastCorrect = last && room.questions[Number(last.round)].answerIndex === last.choice;
  const pending = !!lastCorrect && last!.maneuver === null;
  const step = pending ? log.length - 1 : log.length;
  const question = room.questions[step];
  return {
    step, pending, lastCorrect: last ? !!lastCorrect : null,
    boosted: last?.maneuver === "charge",
    question: question && !pending ? { text: question.text, options: question.options, audio: question.audio } : null,
  };
}

// Both answering and spending the earned move use the same database lock.
// The client's step makes retried clicks harmless, including across processes.
export function orbitMove(room: OrbitRoom, player: string, step: number, action: number | "bank" | "charge") {
  const db = database();
  db.exec("BEGIN IMMEDIATE");
  try {
    const state = flight(room, player);
    const current = db.prepare("SELECT round FROM rooms WHERE code = ?").get(room.code);
    if (current?.round !== 0 || state.step !== step || !room.questions[step]) return false;
    if (typeof action === "number") {
      if (state.pending) return false;
      const bonus = state.boosted && room.questions[step].answerIndex === action ? 4 : 0;
      db.prepare("INSERT INTO room_answers(player, round, choice, points) VALUES (?, ?, ?, ?)").run(player, step, action, bonus);
    } else {
      if (!state.pending || (action === "charge" && step + 1 === room.questions.length)) return false;
      db.prepare("UPDATE room_answers SET maneuver = ?, points = points + ? WHERE player = ? AND round = ?")
        .run(action, action === "bank" ? 2 : 0, player, step);
    }
    db.exec("COMMIT");
    return true;
  } finally {
    if (db.isTransaction) db.exec("ROLLBACK");
  }
}
