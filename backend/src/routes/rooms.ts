import { flight, orbitMove } from "./orbit";
import { randomInt, randomUUID } from "node:crypto";
import { Router, type Request, type Response } from "express";
import { floodLimit, guessLimit, MAX_PLAYERS } from "../middleware/joinLimits";
import { database } from "../database";
import { verifyAccessToken } from "../auth/jwt";
import { requireAuth } from "../middleware";
import { playerOrigin } from "../playerOrigin";
import { playableQuiz } from "../quizAccess";
import { shortCache } from "../shortCache";
import { avatarFor, earn } from "../wallet";
import { computeScore, QUESTION_WINDOW_MS } from "./answer";
import { recordMatchScores, streaks } from "./compete";
import { answerQuestion, chooseMove, finishIfDue, GameError, gameView, seat, startMatch, type GameRoom } from "../game/engine";
import { modeById, MODES } from "../game/modes";

export const roomsRouter = Router();

interface RoundQuestion { text: string; options: string[]; answerIndex: number; audio?: string }
export function readRoom(code: string) {
  const row = database().prepare("SELECT * FROM rooms WHERE code = ? AND mode IN ('live', 'homework', 'solo')").get(code);
  if (!row) return undefined;
  return {
    code, game: String(row.game), kind: String(row.mode), owner: String(row.owner), title: String(row.title),
    round: Number(row.round), nextCode: row.next_code ? String(row.next_code) : null, duration: Number(row.duration),
    settings: JSON.parse(String(row.settings)) as GameRoom["settings"],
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
  if (modeById(room.game)) return gameView(finishIfDue(room) ? readRoom(room.code)! : room, player);
  const q = room.game === "classic" ? room.questions[room.round] : undefined;
  const now = Date.now();
  const reveal = q ? revealRound(room, q, now) : null;
  // While a question is open its points stay secret, or the scoreboard gives the answer away.
  const hidden = q && !reveal ? room.round : -1;
  const scoreboard = () => {
    const rows = database().prepare(`SELECT p.id, p.nickname, p.avatar, COUNT(a.round) AS answered,
      COALESCE(SUM(CASE WHEN a.round = ? THEN 0 ELSE a.points END), 0) AS score
      FROM room_players p LEFT JOIN room_answers a ON a.player = p.id
      WHERE p.code = ? GROUP BY p.id ORDER BY score DESC, p.rowid`).all(hidden, room.code);
    const lastClosed = room.game !== "classic" ? -1 : hidden < 0 ? Math.min(room.round, room.questions.length - 1) : room.round - 1;
    const streak = streaks(room.code, lastClosed);
    return rows.map(p => ({ ...p, avatar: p.avatar ? JSON.parse(String(p.avatar)) : null, streak: streak(String(p.id)) }));
  };
  // The host sees every change at once. Players share a scoreboard that is at most half a second old.
  const players = player ? shortCache(`room:${room.code}:${room.round}:${hidden}`, scoreboard) : scoreboard();
  const answer = player && database().prepare("SELECT choice, points FROM room_answers WHERE player = ? AND round = ?")
    .get(player, room.round);
  return {
    game: room.game,
    flight: room.game === "orbit" && player && room.round === 0 ? flight(room, player) : null,
    arcade: null, playerCount: players.length,
    code: room.code, title: room.title, round: room.round, total: room.questions.length,
    deadline: room.deadline, serverTime: now, playerId: player, reveal, nextCode: room.nextCode,
    players,
    answer: answer ? (hidden < 0 ? answer : { choice: answer.choice }) : null,
    question: q ? { text: q.text, options: q.options, audio: q.audio } : null,
  };
}

// Runs insert with random six-digit codes until one is free.
export function openLobby(insert: (code: string) => number | bigint) {
  for (let attempt = 0; attempt < 10; attempt++) {
    const code = String(randomInt(100000, 1000000));
    if (insert(code)) return code;
  }
}

roomsRouter.get("/games", requireAuth, (_req, res) => {
  res.json(MODES.map(({ id, name, about, unit, group, teams }) => ({ id, name, about, unit, group, teams })));
});

roomsRouter.post("/rooms", requireAuth, (req, res) => {
  if (typeof req.body?.quizId !== "string") { res.status(400).json({ error: "Choose a deck." }); return; }
  const quiz = playableQuiz(req.body.quizId, req.user!.sub);
  if (!quiz) { res.status(404).json({ error: "Choose a published deck." }); return; }
  const game = req.body.game ?? "classic";
  const all: RoundQuestion[] = JSON.parse(String(quiz.questions));
  const length = req.body.length ?? all.length;
  if (!(["classic", "orbit"].includes(game) || modeById(game)) || !Number.isInteger(length) || length < 1 || length > all.length) {
    res.status(400).json({ error: "Choose a valid game and number of questions." }); return;
  }
  const minutes = req.body.minutes ?? 5;
  if (modeById(game) && (!Number.isInteger(minutes) || minutes < 1 || minutes > 60)) {
    res.status(400).json({ error: "Choose a match time from 1 to 60 minutes." }); return;
  }
  const settings = JSON.stringify({ powerups: req.body.powerups !== false, teams: req.body.teams === true });
  const insert = database().prepare(`INSERT INTO rooms(code, owner, title, questions, quiz_id, game, created_at, duration, settings)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(code) DO NOTHING`);
  const code = openLobby(code => insert.run(code, req.user!.sub, quiz.title, JSON.stringify(all.slice(0, length)),
    req.body.quizId, game, Date.now(), modeById(game) ? minutes * 60 : 0, settings).changes);
  if (!code) { res.status(503).json({ error: "Could not open a lobby. Try again." }); return; }
  res.status(201).json({ code });
});

// Any game can be played alone: a private match that starts at once.
roomsRouter.post("/rooms/solo", requireAuth, (req, res) => {
  const quiz = playableQuiz(req.body?.quizId, req.user!.sub);
  if (!quiz) { res.status(404).json({ error: "Choose a published deck." }); return; }
  const { game, minutes = 5 } = req.body;
  if (!modeById(game) || !Number.isInteger(minutes) || minutes < 1 || minutes > 60) {
    res.status(400).json({ error: "Choose a game and a time from 1 to 60 minutes." }); return;
  }
  const db = database();
  // Only the latest solo run is kept.
  const old = "SELECT code FROM rooms WHERE owner = ? AND mode = 'solo'";
  db.prepare(`DELETE FROM room_answers WHERE player IN (SELECT id FROM room_players WHERE code IN (${old}))`).run(req.user!.sub);
  db.prepare(`DELETE FROM room_players WHERE code IN (${old})`).run(req.user!.sub);
  db.prepare("DELETE FROM rooms WHERE owner = ? AND mode = 'solo'").run(req.user!.sub);
  const code = randomUUID();
  const token = randomUUID();
  const player = randomUUID();
  const ends = Date.now() + minutes * 60_000;
  db.prepare(`INSERT INTO rooms(code, quiz_id, owner, title, questions, mode, game, round, duration, created_at)
    VALUES (?, ?, ?, ?, ?, 'solo', ?, 0, ?, ?)`).run(code, req.body.quizId, req.user!.sub, quiz.title, quiz.questions,
    game, minutes * 60, Date.now());
  db.prepare("INSERT INTO room_players(id, code, nickname, token, avatar) VALUES (?, ?, ?, ?, ?)")
    .run(player, code, req.user!.name.slice(0, 32), token, JSON.stringify(avatarFor(req.user!.sub, 0)));
  seat(readRoom(code)!, player, 0, ends);
  res.status(201).json({ code, token });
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
  const avatar = JSON.stringify(avatarFor(account?.sub ?? null, Number(seated.total)));
  const result = database().prepare(`INSERT INTO room_players (id, code, nickname, token, account, account_name, avatar)
    SELECT ?, code, ?, ?, ?, ?, ? FROM rooms WHERE code = ? AND round = -1 AND mode = 'live'`)
    .run(randomUUID(), freeNickname(code, nickname.trim()), token, account?.sub ?? null, account?.name ?? null, avatar, code);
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
  if (modeById(room.game)) {
    // A timed match only needs a start button and an early finish.
    if (room.round < 0 ? !startMatch(room) : !database().prepare("UPDATE rooms SET deadline = ? WHERE code = ? AND round = 0")
      .run(Date.now(), room.code).changes) { res.status(409).json({ error: "The match has already moved on." }); return; }
    res.json(view(readRoom(room.code)!)); return;
  }
  const round = room.game === "orbit" && room.round === 0 ? room.questions.length : room.round + 1;
  const deadline = room.game === "classic" && round < room.questions.length ? Date.now() + QUESTION_WINDOW_MS : 0;
  const update = database().prepare("UPDATE rooms SET round = ?, deadline = ? WHERE code = ? AND round = ?")
    .run(round, deadline, room.code, room.round);
  if (!update.changes) { res.status(409).json({ error: "The match has already moved on." }); return; }
  // The guarded update above succeeds once, so a match is recorded once.
  if (room.game === "classic" && round >= room.questions.length) recordMatchScores(room.code, room.owner);
  // Stars are not leaderboard points, but finishing a mission still earns tokens.
  if (room.game === "orbit" && round >= room.questions.length) {
    for (const p of database().prepare("SELECT DISTINCT account FROM room_players WHERE code = ? AND account IS NOT NULL AND account != ?")
      .all(room.code, room.owner)) earn(String(p.account), 10);
  }
  res.json(view({ ...room, round, deadline }));
});

roomsRouter.post("/rooms/:code/rematch", requireAuth, (req, res) => {
  const room = hostRoom(req, res);
  if (!room) return;
  if (room.round < room.questions.length) { res.status(409).json({ error: "Finish the match first." }); return; }
  if (room.nextCode) { res.json({ code: room.nextCode }); return; }
  const db = database();
  const copy = db.prepare(`INSERT INTO rooms(code, owner, title, questions, quiz_id, game, created_at, duration, settings)
    SELECT ?, owner, title, questions, quiz_id, game, ?, duration, settings FROM rooms WHERE code = ? ON CONFLICT(code) DO NOTHING`);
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
// Game rule refusals are the player's to read; anything else is a real failure.
function play(res: Response, move: () => void) {
  try { move(); return true; }
  catch (e) {
    if (!(e instanceof GameError)) throw e;
    res.status(409).json({ error: e.message });
    return false;
  }
}

roomsRouter.post("/rooms/:code/pick", (req, res) => {
  const session = participant(req, res);
  if (!session) return;
  const { room, player } = session;
  if (!modeById(room.game)) { res.status(409).json({ error: "This move is unavailable." }); return; }
  const { round, option, target } = req.body ?? {};
  if (play(res, () => chooseMove(room, player, round, option, target))) res.json(view(readRoom(room.code)!, player));
});

roomsRouter.post("/rooms/:code/answer", (req, res) => {
  const session = participant(req, res);
  if (!session) return;
  const { room, player } = session;
  const { round, choice } = req.body ?? {};
  if (!Number.isInteger(choice) || choice < 0 || choice > 3) {
    res.status(400).json({ error: "Choose one of the four answers." }); return;
  }
  if (modeById(room.game)) {
    if (play(res, () => answerQuestion(room, player, round, choice))) res.json(view(readRoom(room.code)!, player));
    return;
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
  db.prepare(`INSERT INTO room_players (id, code, nickname, token, account, account_name, previous, avatar)
    SELECT ?, r.code, p.nickname, ?, p.account, p.account_name, p.id, p.avatar FROM room_players p JOIN rooms r ON r.code = ?
    WHERE p.id = ? AND r.round = -1 ON CONFLICT(code, previous) DO NOTHING`)
    .run(randomUUID(), randomUUID(), nextCode, session.player);
  const found = seat();
  if (!found) { res.status(409).json({ error: "The rematch has already started." }); return; }
  res.json({ code: nextCode, token: String(found.token) });
});
