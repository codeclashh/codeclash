// Timed matches: everyone moves at their own pace while the questions loop until the clock stops.
import { createHash } from "node:crypto";
import { database } from "../database";
import { recordMatchScores } from "../routes/compete";
import { computeScore } from "../routes/answer";
import { shortCache } from "../shortCache";
import { modeById } from "./modes";
import type { Actor, Ctx, Mode, PlayerState } from "./types";

export const QUESTION_MS = 15_000;
export const REVEAL_MS = 2_000;
const FREEZE_S = 7;
const SHOWN_RIVALS = 10;
const TEAMS = ["Sun", "Moon"];

export interface Question { text: string; options: string[]; answerIndex: number; audio?: string }
export interface GameRoom {
  code: string; game: string; kind: string; owner: string; title: string; round: number; deadline: number;
  duration: number; nextCode: string | null; questions: Question[];
  settings: { powerups?: boolean; teams?: boolean };
}
export class GameError extends Error {}

// The same player and lap always give the same order, so a reload shows the same question.
function shuffled(length: number, seed: string) {
  const order = Array.from({ length }, (_, i) => i);
  for (let i = length - 1; i > 0; i--) {
    const j = createHash("sha256").update(seed + ":" + i).digest().readUInt32BE(0) % (i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}
// The first lap is the deck as written. Later laps shuffle both the questions and the choices.
export function deal(player: string, n: number, questions: Question[]) {
  const total = questions.length;
  const lap = Math.floor(n / total);
  const lapOrder = (l: number) => {
    if (!l) return Array.from({ length: total }, (_, i) => i);
    const order = shuffled(total, player + ":lap" + l);
    const before = l === 1 ? total - 1 : shuffled(total, player + ":lap" + (l - 1))[total - 1];
    if (total > 1 && order[0] === before) [order[0], order[1]] = [order[1], order[0]];
    return order;
  };
  const index = lapOrder(lap)[n % total];
  const choices = lap ? shuffled(4, player + ":pick" + n) : [0, 1, 2, 3];
  const q = questions[index];
  return { index, lap, choices, text: q.text, audio: q.audio, options: choices.map(i => q.options[i]),
    answerIndex: choices.indexOf(q.answerIndex) };
}

const fresh = (now: number, endsAt: number): PlayerState => ({
  n: 0, at: now, endsAt, streak: 0, correct: 0, board: 0, lastTick: now,
  frozenUntil: 0, fogUntil: 0, shrinkUntil: 0, shields: 0, message: "", feed: [], data: {},
});

function actor(row: Record<string, unknown>): Actor {
  return { id: String(row.id), name: String(row.nickname), score: Number(row.score),
    state: row.state ? JSON.parse(String(row.state)) as PlayerState : fresh(Date.now(), 0) };
}
const readPlayers = (code: string) => database()
  .prepare("SELECT id, nickname, score, state FROM room_players WHERE code = ? ORDER BY rowid").all(code).map(actor);
const readPlayer = (id: string) => actor(database().prepare("SELECT id, nickname, score, state FROM room_players WHERE id = ?").get(id)!);

function save(...actors: Actor[]) {
  const update = database().prepare("UPDATE room_players SET score = ?, state = ? WHERE id = ?");
  for (const a of actors) update.run(Math.max(0, Math.round(a.score)), JSON.stringify(a.state), a.id);
}

export function transaction<T>(work: () => T): T {
  const db = database();
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } finally {
    if (db.isTransaction) db.exec("ROLLBACK");
  }
}

const gameOf = (room: GameRoom): Mode => modeById(room.game)!;
const usesTeams = (room: GameRoom) => gameOf(room).teams === "always" || (gameOf(room).teams === "optional" && !!room.settings.teams);
const endOf = (room: GameRoom, state: PlayerState) => room.kind === "live" ? room.deadline : state.endsAt;

// Builds the hooks a game uses, and remembers which other players it touched.
function context(room: GameRoom, me: Actor, now: number) {
  let others: Actor[] | undefined;
  const everyone = () => others ??= room.kind === "live" ? readPlayers(room.code).filter(p => p.id !== me.id) : [];
  const teamed = usesTeams(room);
  const ctx: Ctx = {
    me, now, data: me.state.data, powerups: room.settings.powerups !== false,
    get rivals() { return everyone().filter(p => !teamed || p.state.data.team !== me.state.data.team); },
    get mates() { return teamed ? everyone().filter(p => p.state.data.team === me.state.data.team) : []; },
    random: Math.random,
    int: (min, max) => min + Math.floor(Math.random() * (max - min + 1)),
    one: items => items[Math.floor(Math.random() * items.length)],
    gain: points => { me.score = Math.max(0, me.score + points); },
    say: message => { me.state.message = message; },
    offer: pick => { me.state.pick = pick; },
    tell: (target, message) => { target.state.feed = [message, ...target.state.feed].slice(0, 3); target.changed = true; },
    attack(target) {
      target.changed = true;
      if (!target.state.shields) return true;
      target.state.shields--;
      ctx.tell(target, "Your shield blocked " + me.name + ".");
      return false;
    },
    steal(target, points) {
      if (!ctx.attack(target)) return 0;
      const taken = Math.max(0, Math.min(points, target.score));
      target.score -= taken;
      me.score += taken;
      if (taken) ctx.tell(target, me.name + " took " + taken + " from you.");
      return taken;
    },
    freeze(target, seconds = FREEZE_S) {
      if (!ctx.attack(target)) return false;
      target.state.frozenUntil = now + seconds * 1000;
      target.state.at = Math.max(target.state.at, target.state.frozenUntil);
      ctx.tell(target, me.name + " froze you!");
      return true;
    },
    distract(target, kind, seconds = 8) {
      if (!ctx.attack(target)) return false;
      if (kind === "fog") target.state.fogUntil = now + seconds * 1000;
      else target.state.shrinkUntil = now + seconds * 1000;
      ctx.tell(target, me.name + (kind === "fog" ? " fogged your screen." : " shrank your text."));
      return true;
    },
  };
  const touched = () => (others || []).filter(p => p.changed);
  return { ctx, touched };
}

// Sets up one player's clock, team and game.
export function seat(room: GameRoom, playerId: string, team: number, endsAt: number, now = Date.now()) {
  const me = readPlayer(playerId);
  me.state = fresh(now, endsAt);
  if (usesTeams(room)) me.state.data.team = team;
  me.score = 0;
  gameOf(room).init?.(context(room, me, now).ctx);
  save(me);
}

export function startMatch(room: GameRoom) {
  const now = Date.now();
  const deadline = now + room.duration * 1000;
  return transaction(() => {
    const begun = database().prepare("UPDATE rooms SET round = 0, deadline = ? WHERE code = ? AND round = -1").run(deadline, room.code);
    if (!begun.changes) return false;
    readPlayers(room.code).forEach((p, i) => seat({ ...room, round: 0, deadline }, p.id, i % 2, deadline, now));
    return true;
  });
}

// Passive income and timed-out questions happen when the player is next looked at.
function settle(room: GameRoom, me: Actor, now: number) {
  const state = me.state;
  const game = gameOf(room);
  const { ctx } = context(room, me, now);
  const until = Math.min(now, endOf(room, state));
  if (game.tick && until > state.lastTick) {
    game.tick(ctx, (until - state.lastTick) / 1000);
    state.lastTick = until;
  }
  if (!game.untimed && !state.pick && until >= state.at + QUESTION_MS) {
    const q = deal(me.id, state.n, room.questions);
    record(me.id, state.n, q.index, -1, 0);
    state.last = { text: q.text, options: q.options, picked: null, answerIndex: q.answerIndex, correct: false, points: 0 };
    state.n++; state.streak = 0; state.at = now + REVEAL_MS;
    state.message = "Out of time.";
  }
}

function record(player: string, n: number, question: number, choice: number, points: number) {
  database().prepare("INSERT OR IGNORE INTO room_answers(player, round, question, choice, points) VALUES (?, ?, ?, ?, ?)")
    .run(player, n, question, choice, points);
}

function ready(room: GameRoom, playerId: string, round: unknown, now: number) {
  if (room.round !== 0) throw new GameError("The match is not running.");
  const me = readPlayer(playerId);
  settle(room, me, now);
  if (now >= endOf(room, me.state)) throw new GameError("Time is up.");
  if (now < me.state.frozenUntil) throw new GameError("You’re frozen for a moment.");
  if (round !== me.state.n) throw new GameError("You’ve moved on. Check the current question.");
  return me;
}

export function answerQuestion(room: GameRoom, playerId: string, round: unknown, choice: number) {
  transaction(() => {
    const now = Date.now();
    const me = ready(room, playerId, round, now);
    const state = me.state;
    if (state.pick) throw new GameError("Make your move first.");
    if (now < state.at) throw new GameError("The next question is not open yet.");
    const game = gameOf(room);
    const q = deal(me.id, state.n, room.questions);
    const correct = choice === q.answerIndex;
    const taken = now - state.at;
    const points = computeScore(correct, taken);
    record(me.id, state.n, q.index, q.choices[choice], points);
    // Only the first lap reaches the global leaderboard, because repeats are easier.
    if (!q.lap) state.board += points;
    state.last = { text: q.text, options: q.options, picked: choice, answerIndex: q.answerIndex, correct, points };
    state.n++;
    state.at = now + REVEAL_MS;
    state.message = "";
    const { ctx, touched } = context(room, me, now);
    if (correct) {
      state.streak++; state.correct++;
      game.correct(ctx, game.untimed ? 0 : Math.max(0, 1 - taken / QUESTION_MS));
    } else {
      state.streak = 0;
      game.wrong?.(ctx);
    }
    save(me, ...touched());
  });
}

export function chooseMove(room: GameRoom, playerId: string, round: unknown, optionId: unknown, targetId: unknown) {
  transaction(() => {
    const now = Date.now();
    const me = ready(room, playerId, round, now);
    const option = me.state.pick?.options.find(o => o.id === optionId);
    if (!option || option.disabled) throw new GameError("That move is not available.");
    const { ctx, touched } = context(room, me, now);
    const target = option.target ? ctx.rivals.find(r => r.id === targetId) : undefined;
    if (option.target && !target) throw new GameError("Choose a rival.");
    delete me.state.pick;
    gameOf(room).choose!(ctx, option.id, target);
    me.state.at = Math.max(me.state.at, now + 800);
    save(me, ...touched());
  });
}

interface Standing { id: string; nickname: string; score: number; answered: number; streak: number; team: number | null; avatar: object | null }
function standings(code: string): Standing[] {
  const rows = database().prepare(`SELECT id, nickname, score, avatar, COALESCE(json_extract(state, '$.n'), 0) AS answered,
    COALESCE(json_extract(state, '$.streak'), 0) AS streak, json_extract(state, '$.data.team') AS team
    FROM room_players WHERE code = ? ORDER BY score DESC, rowid`).all(code);
  return rows.map(r => ({ ...r, avatar: r.avatar ? JSON.parse(String(r.avatar)) : null })) as unknown as Standing[];
}

// The match as the host (no player) or one player sees it.
export function gameView(room: GameRoom, playerId?: string) {
  const now = Date.now();
  const game = gameOf(room);
  let me: Actor | undefined;
  if (playerId && room.round === 0) {
    me = transaction(() => {
      const current = readPlayer(playerId);
      const before = current.score + "/" + current.state.n;
      settle(room, current, now);
      // Most polls change nothing, and writing anyway would cost a disk write per player per second.
      if (current.score + "/" + current.state.n !== before) save(current);
      return current;
    });
  }
  // Players can share a slightly old scoreboard, apart from their own line.
  let all = playerId && room.round === 0 ? shortCache("game:" + room.code, () => standings(room.code)) : standings(room.code);
  if (me) {
    const mine = { score: Math.round(me.score), answered: me.state.n, streak: me.state.streak };
    all = all.map(p => p.id === me!.id ? { ...p, ...mine } : p).sort((a, b) => b.score - a.score);
  }
  const rank = all.findIndex(p => p.id === playerId);
  // A full house is too much to send every second, so players get the leaders and themselves.
  const players = playerId ? all.filter((p, i) => i < SHOWN_RIVALS || i === rank) : all;
  const state = me?.state;
  const endsAt = state ? endOf(room, state) : room.deadline;
  const over = room.round > 0 || (!!state && now >= endsAt);
  const total = room.questions.length;
  const teams = usesTeams(room) && room.round >= 0
    ? TEAMS.map((name, i) => ({ name, score: all.filter(p => p.team === i).reduce((sum, p) => sum + p.score, 0) })) : null;

  let turn = null;
  if (me && state && !over) {
    const q = deal(me.id, state.n, room.questions);
    const frozen = Math.max(0, state.frozenUntil - now);
    const showing = !!state.last && (now < state.at || !!state.pick);
    const teamed = usesTeams(room);
    const needsTarget = state.pick?.options.some(o => o.target);
    turn = {
      n: state.n,
      opensIn: Math.max(0, state.at - now),
      closesIn: game.untimed ? null : Math.max(0, state.at + QUESTION_MS - now),
      question: !showing && !frozen && now >= state.at ? { text: q.text, options: q.options, audio: q.audio } : null,
      reveal: showing ? state.last! : null,
      pick: frozen ? null : state.pick ?? null,
      rivals: needsTarget ? all.filter(p => p.id !== me!.id && (!teamed || p.team !== state.data.team)).slice(0, SHOWN_RIVALS)
        .map(p => ({ id: p.id, nickname: p.nickname, score: p.score })) : [],
      stats: [...(game.stats?.(state.data, me) || []), ...(state.shields ? [{ label: "Shields", value: state.shields }] : []),
        ...(teamed ? [{ label: "Team", value: TEAMS[state.data.team] }] : [])],
      board: game.view?.(state.data) ?? null,
      frozenMs: frozen,
      fogMs: Math.max(0, state.fogUntil - now),
      shrinkMs: Math.max(0, state.shrinkUntil - now),
      message: state.message, feed: state.feed, streak: state.streak, correct: state.correct,
    };
  }
  return {
    game: room.game, code: room.code, title: room.title, total,
    // The shared pages treat round >= total as finished.
    round: over ? total : room.round, deadline: endsAt, serverTime: now, playerId, nextCode: room.nextCode,
    players, playerCount: all.length, reveal: null, answer: null, question: null, flight: null,
    arcade: {
      id: game.id, name: game.name, unit: game.unit, about: game.about, kind: room.kind, duration: room.duration,
      powerups: room.settings.powerups !== false, teams, rank: rank < 0 ? null : rank + 1, turn,
    },
  };
}

// Ends a live match whose clock has run out. True only for the call that ended it.
export function finishIfDue(room: GameRoom) {
  if (room.kind !== "live" || room.round !== 0 || Date.now() < room.deadline) return false;
  const ended = transaction(() => {
    const ended = database().prepare("UPDATE rooms SET round = ? WHERE code = ? AND round = 0").run(room.questions.length, room.code);
    if (!ended.changes) return false;
    // Pay out passive income right up to the final bell.
    for (const p of readPlayers(room.code)) { settle(room, p, room.deadline); save(p); }
    return true;
  });
  if (ended) recordMatchScores(room.code, room.owner);
  return ended;
}
