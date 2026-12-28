import { flight, orbitMove } from "./orbit";
import { randomInt, randomUUID } from "node:crypto";
import { Router, type Request, type Response } from "express";
import { floodLimit, guessLimit, MAX_PLAYERS } from "../middleware/joinLimits";
import { database } from "../database";
import { verifyAccessToken } from "../auth/jwt";
import { requireAuth } from "../middleware";
import { playerOrigin } from "../playerOrigin";
import { computeScore, QUESTION_WINDOW_MS } from "./answer";
import { recordMatchScores, streaks } from "./compete";

export const roomsRouter = Router();

interface RoundQuestion { text: string; options: string[]; answerIndex: number }
function readRoom(code: string) {
  const row = database().prepare("SELECT * FROM rooms WHERE code = ? AND mode = 'live'").get(code);
  if (!row) return undefined;
  return {
    code, game: String(row.game), owner: String(row.owner), title: String(row.title), round: Number(row.round),
    nextCode: row.next_code ? String(row.next_code) : null,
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

// Everyone in a lobby gets a distinct name, so the second Sam becomes "Sam 2".
function freeNickname(code: string, wanted: string) {
  const taken = new Set(database().prepare("SELECT nickname FROM room_players WHERE code = ?").all(code)
    .map(p => String(p.nickname).toLowerCase()));
  let name = wanted;
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = wanted.slice(0, 28) + " " + n;
  return name;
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
  const lastClosed = room.game !== "classic" ? -1 : hidden < 0 ? Math.min(room.round, room.questions.length - 1) : room.round - 1;
  const streak = streaks(room.code, lastClosed);
  const answer = player && database().prepare("SELECT choice, points FROM room_answers WHERE player = ? AND round = ?")
    .get(player, room.round);
  return {
    game: room.game,
    flight: room.game === "orbit" && player && room.round === 0 ? flight(room, player) : null,
    code: room.code, title: room.title, round: room.round, total: room.questions.length,
    deadline: room.deadline, serverTime: now, playerId: player, reveal, nextCode: room.nextCode,
    players: players.map(p => ({ ...p, streak: streak(String(p.id)) })),
    answer: answer ? (hidden < 0 ? answer : { choice: answer.choice }) : null,
    question: q ? { text: q.text, options: q.options } : null,
  };
}

// Runs insert with random six-digit codes until one is free.
function openLobby(insert: (code: string) => number | bigint) {
  for (let attempt = 0; attempt < 10; attempt++) {
    const code = String(randomInt(100000, 1000000));
    if (insert(code)) return code;
  }
}

roomsRouter.post("/rooms", requireAuth, (req, res) => {
  if (typeof req.body?.quizId !== "string") { res.status(400).json({ error: "Choose a deck." }); return; }
  const quiz = database().prepare("SELECT title, questions FROM quizzes WHERE id = ? AND owner = ? AND status = 'published'")
    .get(req.body.quizId, req.user!.sub);
  if (!quiz) { res.status(404).json({ error: "Choose one of your published decks." }); return; }
  const game = req.body.game ?? "classic";
  const all: RoundQuestion[] = JSON.parse(String(quiz.questions));
  const length = req.body.length ?? all.length;
  if (!["classic", "orbit"].includes(game) || !Number.isInteger(length) || length < 1 || length > all.length) {
    res.status(400).json({ error: "Choose a valid game and mission length." }); return;
  }
  const insert = database().prepare("INSERT INTO rooms(code, owner, title, questions, quiz_id, game, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(code) DO NOTHING");
  const code = openLobby(code => insert.run(code, req.user!.sub, quiz.title,
    JSON.stringify(all.slice(0, length)), req.body.quizId, game, Date.now()).changes);
  if (!code) { res.status(503).json({ error: "Could not open a lobby. Try again." }); return; }
  res.status(201).json({ code });
});

roomsRouter.post("/rooms/:code/join", floodLimit, guessLimit, (req, res) => {
  const nickname = req.body?.nickname;
  if (typeof nickname !== "string" || !nickname.trim() || nickname.trim().length > 32) {
    res.status(400).json({ error: "Enter a nickname of 1–32 characters." }); return;
  }
  const bearer = req.header("Authorization");
  let account;
  if (bearer) {
    // A 401 makes the client refresh an expired token and retry, so the points are not lost.
    try { account = verifyAccessToken(bearer.replace("Bearer ", "")); }
    catch { res.status(401).json({ error: "Your sign-in expired. Try again." }); return; }
  }
  const code = String(req.params.code);
  const token = randomUUID();
  const seated = database().prepare("SELECT COUNT(*) AS total FROM room_players WHERE code = ?").get(code)!;
  if (Number(seated.total) >= MAX_PLAYERS) { res.status(409).json({ error: "This lobby is full." }); return; }
  const result = database().prepare(`INSERT INTO room_players (id, code, nickname, token, account, account_name)
    SELECT ?, code, ?, ?, ?, ? FROM rooms WHERE code = ? AND round = -1 AND mode = 'live'`)
    .run(randomUUID(), freeNickname(code, nickname.trim()), token, account?.sub ?? null, account?.name ?? null, code);
  if (!result.changes) {
    const room = readRoom(code);
    res.status(404).json({ error: room ? "This lobby has closed. Ask the host for a new game code." : "Match not found. Check the six digits on the host’s screen." });
    return;
  }
  res.status(201).json({ token });
});

function hostRoom(req: Request, res: Response) {
  const room = readRoom(String(req.params.code));
  if (room?.owner === req.user!.sub) return room;
  res.status(404).json({ error: "Hosted match not found." });
}
roomsRouter.get("/rooms/:code/host", requireAuth, (req, res) => {
  const room = hostRoom(req, res);
  if (!room) return;
  res.json({ ...view(room), studentOrigin: playerOrigin() });
});
roomsRouter.post("/rooms/:code/advance", requireAuth, (req, res) => {
  const room = hostRoom(req, res);
  if (!room) return;
  if (req.body?.round !== room.round || room.round >= room.questions.length) {
    res.status(409).json({ error: "The match has already moved on." }); return;
  }
  const round = room.game === "orbit" && room.round === 0 ? room.questions.length : room.round + 1;
  const deadline = room.game === "classic" && round < room.questions.length ? Date.now() + QUESTION_WINDOW_MS : 0;
  const update = database().prepare("UPDATE rooms SET round = ?, deadline = ? WHERE code = ? AND round = ?")
    .run(round, deadline, room.code, room.round);
  if (!update.changes) { res.status(409).json({ error: "The match has already moved on." }); return; }
  // The guarded update above succeeds once, so a match is recorded once.
  if (room.game === "classic" && round >= room.questions.length) recordMatchScores(room.code, room.owner);
  res.json(view({ ...room, round, deadline }));
});

roomsRouter.post("/rooms/:code/rematch", requireAuth, (req, res) => {
  const room = hostRoom(req, res);
  if (!room) return;
  if (room.round < room.questions.length) { res.status(409).json({ error: "Finish the match first." }); return; }
  if (room.nextCode) { res.json({ code: room.nextCode }); return; }
  const db = database();
  const copy = db.prepare(`INSERT INTO rooms(code, owner, title, questions, quiz_id, game, created_at)
    SELECT ?, owner, title, questions, quiz_id, game, ? FROM rooms WHERE code = ? ON CONFLICT(code) DO NOTHING`);
  const code = openLobby(code => copy.run(code, Date.now(), room.code).changes);
  if (!code) { res.status(503).json({ error: "Could not open a lobby. Try again." }); return; }
  db.prepare("UPDATE rooms SET next_code = ? WHERE code = ?").run(code, room.code);
  res.status(201).json({ code });
});

roomsRouter.post("/rooms/:code/kick", requireAuth, (req, res) => {
  const room = hostRoom(req, res);
  if (!room) return;
  if (room.round !== -1) { res.status(409).json({ error: "Players can only be removed in the lobby." }); return; }
  const removed = database().prepare("DELETE FROM room_players WHERE id = ? AND code = ?")
    .run(String(req.body?.playerId), room.code);
  if (!removed.changes) { res.status(404).json({ error: "That player is not in this lobby." }); return; }
  res.json(view(room));
});

function participant(req: Request, res: Response) {
  const code = String(req.params.code);
  const player = database().prepare("SELECT id FROM room_players WHERE code = ? AND token = ?")
    .get(code, req.header("X-Player-Token") || "");
  const room = readRoom(code);
  if (!room || !player) { res.status(403).json({ error: "Join this match to play." }); return; }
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

// Moves a player from a finished match into its rematch lobby. Repeating it returns the same seat.
roomsRouter.post("/rooms/:code/rematch/join", (req, res) => {
  const session = participant(req, res);
  if (!session) return;
  const { nextCode } = session.room;
  if (!nextCode) { res.status(409).json({ error: "The host has not started a rematch." }); return; }
  const db = database();
  const seat = () => db.prepare("SELECT token FROM room_players WHERE code = ? AND previous = ?").get(nextCode, session.player);
  db.prepare(`INSERT INTO room_players (id, code, nickname, token, account, account_name, previous)
    SELECT ?, r.code, p.nickname, ?, p.account, p.account_name, p.id FROM room_players p JOIN rooms r ON r.code = ?
    WHERE p.id = ? AND r.round = -1 ON CONFLICT(code, previous) DO NOTHING`)
    .run(randomUUID(), randomUUID(), nextCode, session.player);
  const found = seat();
  if (!found) { res.status(409).json({ error: "The rematch has already started." }); return; }
  res.json({ code: nextCode, token: String(found.token) });
});
