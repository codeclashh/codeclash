import { randomUUID } from "node:crypto";
import { Router, type Request, type Response } from "express";
import { database } from "../database";
import { floodLimit, MAX_PLAYERS } from "../middleware/joinLimits";
import { requireAuth } from "../middleware";
import { playerOrigin } from "../playerOrigin";
import { playableQuiz } from "../quizAccess";
import { avatarFor } from "../wallet";
import { finishIfDue, seat } from "../game/engine";
import { modeById } from "../game/modes";
import { readRoom } from "./rooms";

export const resultsRouter = Router();
interface Question { text: string; options: string[]; answerIndex: number; audio?: string }
const DAY_MS = 86_400_000;
const MAX_DAYS = 365;

resultsRouter.get("/rooms/reports", requireAuth, (req, res) => {
  const db = database();
  // A timed match nobody is watching any more still needs to be closed.
  for (const row of db.prepare("SELECT code FROM rooms WHERE owner = ? AND mode = 'live' AND round = 0 AND duration > 0 AND deadline <= ?")
    .all(req.user!.sub, Date.now())) finishIfDue(readRoom(String(row.code))!);
  res.json(db.prepare(`SELECT code, title, mode, game, created_at AS createdAt,
    (SELECT COUNT(*) FROM room_players p WHERE p.code = rooms.code) AS players FROM rooms WHERE owner = ?
    AND (mode IN ('practice', 'homework') OR (mode = 'live' AND round >= json_array_length(questions)))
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
    createdAt: room.created_at, due: room.mode === "live" ? 0 : Number(room.deadline), studentOrigin: playerOrigin(),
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

// Homework: a challenge link with a due date. With a game it is a timed run; without, a plain quiz.
resultsRouter.post("/rooms/practice", requireAuth, (req, res) => {
  const quiz = playableQuiz(req.body?.quizId, req.user!.sub);
  if (!quiz) { res.status(404).json({ error: "Choose a published deck." }); return; }
  const days = req.body.days ?? 14;
  const game = req.body.game ?? "quiz";
  const minutes = req.body.minutes ?? 5;
  if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS) {
    res.status(400).json({ error: "Set the deadline between 1 and " + MAX_DAYS + " days." }); return;
  }
  if (game !== "quiz" && (!modeById(game) || !Number.isInteger(minutes) || minutes < 1 || minutes > 60)) {
    res.status(400).json({ error: "Choose a game and a time from 1 to 60 minutes." }); return;
  }
  const code = randomUUID();
  database().prepare(`INSERT INTO rooms(code, quiz_id, owner, title, questions, mode, game, round, deadline, duration, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(code, req.body.quizId, req.user!.sub, quiz.title, quiz.questions,
    game === "quiz" ? "practice" : "homework", game === "quiz" ? "classic" : game, game === "quiz" ? -1 : 0,
    Date.now() + days * DAY_MS, game === "quiz" ? 0 : minutes * 60, Date.now());
  res.status(201).json({ code });
});

function assignment(req: Request, res: Response) {
  const code = String(req.params.code);
  const row = database().prepare("SELECT * FROM rooms WHERE code = ? AND mode IN ('practice', 'homework')").get(code);
  if (!row) { res.status(404).json({ error: "Challenge not found." }); return; }
  const due = Number(row.deadline);
  return { code, title: String(row.title), questions: JSON.parse(String(row.questions)) as Question[],
    due, closed: due > 0 && Date.now() > due, game: row.mode === "homework" ? modeById(String(row.game)) : undefined,
    duration: Number(row.duration) };
}
type Assignment = NonNullable<ReturnType<typeof assignment>>;
function progress(task: Assignment, player: string) {
  const result = database().prepare("SELECT COUNT(*) AS round, COALESCE(SUM(points),0) AS correct FROM room_answers WHERE player = ?").get(player)!;
  const round = Number(result.round);
  const q = task.questions[round];
  return { title: task.title, total: task.questions.length, round, correct: Number(result.correct), due: task.due,
    question: q && !task.closed ? { text: q.text, options: q.options, audio: q.audio } : null, closed: task.closed };
}

resultsRouter.post("/rooms/practice/:code/start", floodLimit, (req, res) => {
  const task = assignment(req, res);
  if (!task) return;
  if (task.closed) { res.status(409).json({ error: "The deadline for this assignment has passed." }); return; }
  const name = req.body?.nickname;
  if (typeof name !== "string" || !name.trim() || name.trim().length > 32) {
    res.status(400).json({ error: "Enter a nickname of 1–32 characters." }); return;
  }
  const seated = database().prepare("SELECT COUNT(*) AS total FROM room_players WHERE code = ?").get(task.code)!;
  if (Number(seated.total) >= MAX_PLAYERS) { res.status(409).json({ error: "This assignment is full." }); return; }
  const token = randomUUID();
  const id = randomUUID();
  database().prepare("INSERT INTO room_players(id, code, nickname, token, avatar) VALUES (?, ?, ?, ?, ?)")
    .run(id, task.code, name.trim(), token, JSON.stringify(avatarFor(null, Number(seated.total))));
  if (task.game) {
    const ends = Date.now() + task.duration * 1000;
    seat(readRoom(task.code)!, id, 0, task.due ? Math.min(ends, task.due) : ends);
  }
  res.status(201).json({ token, game: !!task.game });
});

resultsRouter.get("/rooms/practice/:code", (req, res) => {
  const task = assignment(req, res);
  if (!task) return;
  const token = req.header("X-Player-Token");
  const info = { title: task.title, total: task.questions.length, due: task.due, closed: task.closed,
    game: task.game ? { name: task.game.name, about: task.game.about, minutes: task.duration / 60 } : null };
  if (!token) { res.json(info); return; }
  const player = database().prepare("SELECT id FROM room_players WHERE code = ? AND token = ?").get(task.code, token);
  if (!player) { res.status(403).json({ error: "Challenge session not found." }); return; }
  res.json(task.game ? info : progress(task, String(player.id)));
});

resultsRouter.post("/rooms/practice/:code/answer", (req, res) => {
  const task = assignment(req, res);
  if (!task) return;
  const player = database().prepare("SELECT id FROM room_players WHERE code = ? AND token = ?")
    .get(task.code, req.header("X-Player-Token") || "");
  if (!player || task.game) { res.status(403).json({ error: "Start this challenge first." }); return; }
  if (task.closed) { res.status(409).json({ error: "The deadline for this assignment has passed." }); return; }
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
