import { flight, orbitMove } from "./orbit";
import { networkInterfaces } from "node:os";
import { randomInt, randomUUID } from "node:crypto";
import { Router, type Request, type Response } from "express";
import { database } from "../database";
import { requireAuth } from "../middleware";
import { computeScore, QUESTION_WINDOW_MS } from "./answer";

export const roomsRouter = Router();

interface RoundQuestion { text: string; options: string[]; answerIndex: number }
function readRoom(code: string) {
  const row = database().prepare("SELECT * FROM rooms WHERE code = ? AND mode = 'live'").get(code);
  if (!row) return undefined;
  return {
    code, game: String(row.game), owner: String(row.owner), title: String(row.title), round: Number(row.round),
    deadline: Number(row.deadline), questions: JSON.parse(String(row.questions)) as RoundQuestion[],
  };
}
type Room = NonNullable<ReturnType<typeof readRoom>>;

// A question closes when its timer ends or everyone has answered. Only then is the answer sent.
function revealRound(room: Room, q: RoundQuestion, now: number) {
  const db = database();
  const picks = db.prepare(`SELECT a.choice FROM room_answers a JOIN room_players p ON p.id = a.player
    WHERE p.code = ? AND a.round = ?`).all(room.code, room.round);
  const joined = Number(db.prepare("SELECT COUNT(*) AS total FROM room_players WHERE code = ?").get(room.code)!.total);
  if (now < room.deadline && (!joined || picks.length < joined)) return null;
  return { answerIndex: q.answerIndex, counts: q.options.map((_, i) => picks.filter(p => p.choice === i).length) };
}

function view(room: Room, player?: string) {
  const q = room.game === "classic" ? room.questions[room.round] : undefined;
  const now = Date.now();
  const reveal = q ? revealRound(room, q, now) : null;
  // While a question is open its points stay secret, or the scoreboard gives the answer away.
  const hidden = q && !reveal ? room.round : -1;
  const players = database().prepare(`SELECT p.id, p.nickname, COUNT(a.round) AS answered,
    COALESCE(SUM(CASE WHEN a.round = ? THEN 0 ELSE a.points END), 0) AS score
    FROM room_players p LEFT JOIN room_answers a ON a.player = p.id
    WHERE p.code = ? GROUP BY p.id ORDER BY score DESC, p.rowid`).all(hidden, room.code);
  const answer = player && database().prepare("SELECT choice, points FROM room_answers WHERE player = ? AND round = ?")
    .get(player, room.round);
  return {
    game: room.game,
    flight: room.game === "orbit" && player && room.round === 0 ? flight(room, player) : null,
    code: room.code, title: room.title, round: room.round, total: room.questions.length,
    deadline: room.deadline, serverTime: now, players, playerId: player, reveal,
    answer: answer ? (hidden < 0 ? answer : { choice: answer.choice }) : null,
    question: q ? { text: q.text, options: q.options } : null,
  };
}

roomsRouter.post("/rooms", requireAuth, (req, res) => {
  if (typeof req.body?.quizId !== "string") { res.status(400).json({ error: "Choose a quiz." }); return; }
  const quiz = database().prepare("SELECT title, questions FROM quizzes WHERE id = ? AND owner = ? AND status = 'published'")
    .get(req.body.quizId, req.user!.sub);
  if (!quiz) { res.status(404).json({ error: "Choose one of your published quizzes." }); return; }
  const game = req.body.game ?? "classic";
  const all: RoundQuestion[] = JSON.parse(String(quiz.questions));
  const length = req.body.length ?? all.length;
  if (!["classic", "orbit"].includes(game) || !Number.isInteger(length) || length < 1 || length > all.length) {
    res.status(400).json({ error: "Choose a valid game and mission length." }); return;
  }
  const insert = database().prepare("INSERT INTO rooms(code, owner, title, questions, quiz_id, game) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(code) DO NOTHING");
  for (let attempt = 0; attempt < 10; attempt++) {
    const code = String(randomInt(100000, 1000000));
    if (insert.run(code, req.user!.sub, quiz.title, JSON.stringify(all.slice(0, length)), req.body.quizId, game).changes) {
      res.status(201).json({ code });
      return;
    }
  }
  res.status(503).json({ error: "Could not allocate a room. Try again." });
});

roomsRouter.post("/rooms/:code/join", (req, res) => {
  const nickname = req.body?.nickname;
  if (typeof nickname !== "string" || !nickname.trim() || nickname.trim().length > 32) {
    res.status(400).json({ error: "Enter a nickname of 1–32 characters." }); return;
  }
  const code = String(req.params.code);
  const token = randomUUID();
  const result = database().prepare(`INSERT INTO room_players (id, code, nickname, token)
    SELECT ?, code, ?, ? FROM rooms WHERE code = ? AND round = -1 AND mode = 'live'`).run(randomUUID(), nickname.trim(), token, code);
  if (!result.changes) {
    const room = readRoom(code);
    res.status(404).json({ error: room ? "This lobby has closed. Ask your teacher for a new room code." : "Room not found. Check the six digits on your teacher’s screen." });
    return;
  }
  res.status(201).json({ token });
});

function hostRoom(req: Request, res: Response) {
  const room = readRoom(String(req.params.code));
  if (room?.owner === req.user!.sub) return room;
  res.status(404).json({ error: "Hosted room not found." });
}
roomsRouter.get("/rooms/:code/host", requireAuth, (req, res) => {
  const room = hostRoom(req, res);
  if (!room) return;
  const lan = Object.values(networkInterfaces()).flat().find(n => n && !n.internal && n.family === "IPv4" &&
    /^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(n.address));
  const studentOrigin = process.env.STUDENT_ORIGIN || (process.env.NODE_ENV !== "production" && lan
    ? "http://" + lan.address + ":" + (process.env.PORT || 4000) : undefined);
  res.json({ ...view(room), studentOrigin });
});
roomsRouter.post("/rooms/:code/advance", requireAuth, (req, res) => {
  const room = hostRoom(req, res);
  if (!room) return;
  if (req.body?.round !== room.round || room.round >= room.questions.length) {
    res.status(409).json({ error: "The room has already advanced." }); return;
  }
  const round = room.game === "orbit" && room.round === 0 ? room.questions.length : room.round + 1;
  const deadline = room.game === "classic" && round < room.questions.length ? Date.now() + QUESTION_WINDOW_MS : 0;
  const update = database().prepare("UPDATE rooms SET round = ?, deadline = ? WHERE code = ? AND round = ?")
    .run(round, deadline, room.code, room.round);
  if (!update.changes) { res.status(409).json({ error: "The room has already advanced." }); return; }
  res.json(view({ ...room, round, deadline }));
});

function participant(req: Request, res: Response) {
  const code = String(req.params.code);
  const player = database().prepare("SELECT id FROM room_players WHERE code = ? AND token = ?")
    .get(code, req.header("X-Player-Token") || "");
  const room = readRoom(code);
  if (!room || !player) { res.status(403).json({ error: "Join this room to play." }); return; }
  return { room, player: String(player.id) };
}
roomsRouter.get("/rooms/:code/player", (req, res) => {
  const session = participant(req, res);
  if (session) res.json(view(session.room, session.player));
});
roomsRouter.post("/rooms/:code/answer", (req, res) => {
  const session = participant(req, res);
  if (!session) return;
  const { room, player } = session;
  const { round, choice } = req.body ?? {};
  if (!Number.isInteger(choice) || choice < 0 || choice > 3) {
    res.status(400).json({ error: "Choose one of the four answers." }); return;
  }
  if (room.game === "orbit") {
    if (!orbitMove(room, player, round, choice)) { res.status(409).json({ error: "Your mission has advanced. Check the current move." }); return; }
    res.json(view(room, player)); return;
  }
  const q = room.questions[room.round];
  const now = Date.now();
  if (!q || round !== room.round || now >= room.deadline) {
    res.status(409).json({ error: "This question has closed." }); return;
  }
  const points = computeScore(choice === q.answerIndex, QUESTION_WINDOW_MS - (room.deadline - now));
  const saved = database().prepare(`INSERT INTO room_answers(player, round, choice, points)
    SELECT ?, round, ?, ? FROM rooms WHERE code = ? AND round = ? AND deadline > ?
    ON CONFLICT(player, round) DO NOTHING`).run(player, choice, points, room.code, round, Date.now());
  if (!saved.changes) { res.status(409).json({ error: "Answer already recorded or question closed." }); return; }
  res.json(view(room, player));
});

roomsRouter.post("/rooms/:code/maneuver", (req, res) => {
  const session = participant(req, res);
  if (!session) return;
  const { round, maneuver } = req.body ?? {};
  if (session.room.game !== "orbit" || !["bank", "charge"].includes(maneuver) ||
      !orbitMove(session.room, session.player, round, maneuver)) {
    res.status(409).json({ error: "This move is unavailable." }); return;
  }
  res.json(view(session.room, session.player));
});
