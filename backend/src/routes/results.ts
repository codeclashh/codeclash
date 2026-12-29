import { randomUUID } from "node:crypto";
import { Router, type Request, type Response } from "express";
import { database } from "../database";
import { floodLimit } from "../middleware/joinLimits";
import { requireAuth } from "../middleware";
import { playerOrigin } from "../playerOrigin";
import { finishIfDue } from "../game/engine";
import { modeById } from "../game/modes";
import { readRoom } from "./rooms";

export const resultsRouter = Router();
interface Question { text: string; options: string[]; answerIndex: number; audio?: string }

resultsRouter.get("/rooms/reports", requireAuth, (req, res) => {
  const db = database();
  // A timed match nobody is watching any more still needs to be closed.
  for (const row of db.prepare("SELECT code FROM rooms WHERE owner = ? AND mode = 'live' AND round = 0 AND duration > 0 AND deadline <= ?")
    .all(req.user!.sub, Date.now())) finishIfDue(readRoom(String(row.code))!);
  res.json(db.prepare(`SELECT code, title, mode, game, created_at AS createdAt,
    (SELECT COUNT(*) FROM room_players p WHERE p.code = rooms.code) AS players FROM rooms WHERE owner = ?
    AND (mode = 'practice' OR (mode = 'live' AND round >= json_array_length(questions)))
    ORDER BY rowid DESC`).all(req.user!.sub));
});

resultsRouter.get("/rooms/:code/report", requireAuth, (req, res) => {
  const code = String(req.params.code);
  const db = database();
  const room = db.prepare("SELECT * FROM rooms WHERE code = ? AND owner = ? AND mode != 'solo'").get(code, req.user!.sub);
  if (!room) { res.status(404).json({ error: "Match recap not found." }); return; }
  const questions: Question[] = JSON.parse(String(room.questions));
  if (room.mode === "live" && Number(room.round) < questions.length) {
    res.status(409).json({ error: "Finish the match to view its recap." }); return;
  }
  const players = db.prepare("SELECT id, nickname, score, state FROM room_players WHERE code = ? ORDER BY rowid").all(code);
  // Timed matches record which question each attempt was for; the rest use the round number. -1 is a timeout.
  const answers = db.prepare(`SELECT a.player, COALESCE(a.question, a.round) AS question, a.choice, a.points
    FROM room_answers a JOIN room_players p ON p.id = a.player WHERE p.code = ? ORDER BY a.round`).all(code);
  const timed = !!modeById(String(room.game));
  const counts = questions.map(q => q.options.map(() => 0));
  const attempts = questions.map(() => 0);
  const byPlayer = new Map(players.map(p => [p.id, [] as { question: number; choice: number | null }[]]));
  let right = 0;
  for (const a of answers) {
    const i = Number(a.question);
    const choice = Number(a.choice);
    attempts[i]++;
    if (choice >= 0) counts[i][choice]++;
    if (choice === questions[i].answerIndex) right++;
    byPlayer.get(a.player)!.push({ question: i, choice: choice >= 0 ? choice : null });
  }
  const chances = timed ? answers.length : players.length * questions.length;
  const owned = db.prepare("SELECT 1 FROM quizzes WHERE id = ? AND owner = ?").get(room.quiz_id, req.user!.sub);
  res.json({
    title: room.title, mode: room.mode, game: room.game, timed, quizId: owned ? room.quiz_id : null,
    createdAt: room.created_at, studentOrigin: playerOrigin(),
    accuracy: chances ? Math.round(right / chances * 100) : null,
    questions: questions.map((q, i) => {
      const picked = counts[i].reduce((sum, n) => sum + n, 0);
      return { text: q.text, options: q.options, answerIndex: q.answerIndex, counts: counts[i],
        attempts: timed ? attempts[i] : players.length, unanswered: (timed ? attempts[i] : players.length) - picked };
    }),
    players: players.map(p => {
      const mine = byPlayer.get(p.id)!;
      const correct = mine.filter(a => a.choice === questions[a.question].answerIndex).length;
      const score = timed || p.state ? Number(p.score)
        : answers.filter(a => a.player === p.id).reduce((sum, a) => sum + Number(a.points), 0);
      return { id: p.id, nickname: p.nickname, score, correct,
        answered: mine.filter(a => a.choice !== null).length,
        attempts: timed ? mine.length : questions.length,
        // Every question has a row for classic and practice, answered or not.
        answers: timed ? mine : questions.map((_, i) => mine.find(a => a.question === i) || { question: i, choice: null }) };
    }),
  });
});

resultsRouter.post("/rooms/practice", requireAuth, (req, res) => {
  if (typeof req.body?.quizId !== "string") { res.status(400).json({ error: "Choose a deck." }); return; }
  const code = randomUUID();
  const result = database().prepare(`INSERT INTO rooms(code, quiz_id, owner, title, questions, mode, created_at)
    SELECT ?, id, owner, title, questions, 'practice', ? FROM quizzes WHERE id = ? AND owner = ? AND status = 'published'`)
    .run(code, Date.now(), req.body.quizId, req.user!.sub);
  if (!result.changes) { res.status(404).json({ error: "Choose one of your published decks." }); return; }
  res.status(201).json({ code });
});

function assignment(req: Request, res: Response) {
  const code = String(req.params.code);
  const row = database().prepare("SELECT title, questions FROM rooms WHERE code = ? AND mode = 'practice'").get(code);
  if (!row) { res.status(404).json({ error: "Challenge not found." }); return; }
  return { code, title: String(row.title), questions: JSON.parse(String(row.questions)) as Question[] };
}
type Assignment = NonNullable<ReturnType<typeof assignment>>;
function progress(task: Assignment, player: string) {
  const result = database().prepare("SELECT COUNT(*) AS round, COALESCE(SUM(points),0) AS correct FROM room_answers WHERE player = ?").get(player)!;
  const round = Number(result.round);
  const q = task.questions[round];
  return { title: task.title, total: task.questions.length, round, correct: Number(result.correct),
    question: q ? { text: q.text, options: q.options, audio: q.audio } : null };
}

resultsRouter.post("/rooms/practice/:code/start", floodLimit, (req, res) => {
  const task = assignment(req, res);
  if (!task) return;
  const name = req.body?.nickname;
  if (typeof name !== "string" || !name.trim() || name.trim().length > 32) {
    res.status(400).json({ error: "Enter a nickname of 1–32 characters." }); return;
  }
  const token = randomUUID();
  database().prepare("INSERT INTO room_players(id, code, nickname, token) VALUES (?, ?, ?, ?)")
    .run(randomUUID(), task.code, name.trim(), token);
  res.status(201).json({ token });
});

resultsRouter.get("/rooms/practice/:code", (req, res) => {
  const task = assignment(req, res);
  if (!task) return;
  const token = req.header("X-Player-Token");
  if (!token) { res.json({ title: task.title, total: task.questions.length }); return; }
  const player = database().prepare("SELECT id FROM room_players WHERE code = ? AND token = ?").get(task.code, token);
  if (!player) { res.status(403).json({ error: "Challenge session not found." }); return; }
  res.json(progress(task, String(player.id)));
});

resultsRouter.post("/rooms/practice/:code/answer", (req, res) => {
  const task = assignment(req, res);
  if (!task) return;
  const player = database().prepare("SELECT id FROM room_players WHERE code = ? AND token = ?")
    .get(task.code, req.header("X-Player-Token") || "");
  if (!player) { res.status(403).json({ error: "Start this challenge first." }); return; }
  const { round, choice } = req.body ?? {};
  if (!Number.isInteger(round) || round < 0 || round >= task.questions.length ||
      !Number.isInteger(choice) || choice < 0 || choice > 3) {
    res.status(400).json({ error: "Invalid question or answer." }); return;
  }
  const correct = task.questions[round].answerIndex === choice;
  const saved = database().prepare(`INSERT INTO room_answers(player, round, choice, points)
    SELECT ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM room_answers WHERE player = ?) = ?
    ON CONFLICT(player, round) DO NOTHING`).run(player.id, round, choice, Number(correct), player.id, round);
  if (!saved.changes) { res.status(409).json({ error: "This attempt has advanced. Refresh to resume." }); return; }
  res.json({ ...progress(task, String(player.id)), answerIndex: task.questions[round].answerIndex });
});
