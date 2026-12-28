import request from "supertest";
import { expect, it, vi } from "vitest";
import { bearer } from "./helpers";
import { LEADERBOARD_KEY, redis } from "../src/cache/redis";
import { app } from "../src/app";

process.env.QUIZ_DB_PATH = ":memory:";

it("isolates rooms and players, snapshots questions, and scores each round once before its deadline", async () => {
  const api = request(app);
  const owner = bearer("user");
  const quiz = { title: "Fractions", status: "published", questions: ["First?", "Second?"].map(text =>
    ({ text, options: ["A", "B", "C", "D"], answerIndex: 0 })) };
  const saved = await api.post("/api/quizzes").set("Authorization", owner).send(quiz).expect(201);
  const input = { quizId: saved.body.id };
  const create = (auth: string) => api.post("/api/rooms").set("Authorization", auth).send(input);
  await create(bearer("admin")).expect(404);
  const first = (await create(owner).expect(201)).body.code;
  const second = (await create(owner).expect(201)).body.code;
  expect(first).not.toEqual(second);
  await api.put("/api/quizzes/" + input.quizId).set("Authorization", owner)
    .send({ title: "Changed", questions: [], status: "draft", revision: 1 }).expect(200);
  await create(owner).expect(404);
  const base = "/api/rooms/";
  const join = (code: string) => api.post(base + code + "/join").send({ nickname: "Sam" });
  const advance = (code: string, round: number) => api.post(base + code + "/advance")
    .set("Authorization", owner).send({ round });
  const alice = (await join(first).expect(201)).body.token;
  const bob = (await join(first).expect(201)).body.token;
  const cam = (await join(second).expect(201)).body.token;
  await api.get(base + first + "/host").set("Authorization", bearer("admin")).expect(404);
  await api.get(base + first + "/player").set("X-Player-Token", cam).expect(403);
  await advance(second, -1).expect(200);
  const start = await advance(first, -1).expect(200);
  expect(start.body.title).toBe("Fractions");
  expect(start.body.question).toEqual({ text: "First?", options: quiz.questions[0].options });
  await advance(first, -1).expect(409);
  await join(first).expect(404);
  const answer = (code: string, token: string, round: number, choice: number) => api.post(base + code + "/answer")
    .set("X-Player-Token", token).send({ round, choice });
  const pair = await Promise.all([answer(first, alice, 0, 0), answer(first, alice, 0, 0)]);
  expect(pair.map(r => r.status).sort()).toEqual([200, 409]);
  const player = (await api.get(base + first + "/player").set("X-Player-Token", alice).expect(200)).body;
  // Bob has not answered yet, so Alice learns nothing about whether she was right.
  expect(player.reveal).toBeNull();
  expect(player.answer).toEqual({ choice: 0 });
  expect(player.players.map((p: { score: number }) => p.score)).toEqual([0, 0]);
  const other = await answer(second, cam, 0, 1).expect(200);
  expect(other.body.players).toHaveLength(1);
  expect(other.body.players[0].score).toBe(0);
  vi.spyOn(Date, "now").mockReturnValue(start.body.deadline + 1);
  try {
    await answer(first, bob, 0, 0).expect(409);
    const closed = (await api.get(base + first + "/player").set("X-Player-Token", alice).expect(200)).body;
    expect(closed.reveal).toEqual({ answerIndex: 0, counts: [1, 0, 0, 0] });
    expect(closed.answer.points).toBeGreaterThan(0);
    expect(closed.players.map((p: { score: number }) => p.score)).toEqual([closed.answer.points, 0]);
  }
  finally { vi.restoreAllMocks(); }
  await advance(first, 0).expect(200);
  await answer(first, bob, 0, 0).expect(409);
  await answer(first, alice, 1, 0).expect(200);
  const finished = await advance(first, 1).expect(200);
  expect(finished.body.question).toBeNull();
  expect(finished.body.round).toBe(2);
  await answer(first, bob, 2, 0).expect(409);
  await advance(first, 2).expect(409);
  const report = await api.get(base + first + "/report").set("Authorization", owner).expect(200);
  expect(report.body.questions[0]).toMatchObject({ counts: [1, 0, 0, 0], unanswered: 1 });
  expect(report.body.players).toHaveLength(2);
  expect(report.body.quizId).toBe(saved.body.id);
  await api.get(base + second + "/report").set("Authorization", owner).expect(409);
});

it("lets pilots progress independently and spend each earned move once", async () => {
  const api = request(app);
  const owner = bearer("user");
  const questions = ["North?", "South?", "East?"].map(text => ({ text, options: ["A","B","C","D"], answerIndex: 0 }));
  const quiz = await api.post("/api/quizzes").set("Authorization", owner).send({ title: "Directions", questions, status: "published" });
  const room = await api.post("/api/rooms").set("Authorization", owner).send({ quizId: quiz.body.id, game: "orbit", length: 2 }).expect(201);
  const path = "/api/rooms/" + room.body.code;
  const join = async (nickname: string) => (await api.post(path + "/join").send({ nickname }).expect(201)).body.token;
  const pilot = await join("North");
  const observer = await join("East");
  const advance = (round: number) => api.post(path + "/advance").set("Authorization", owner).send({ round });
  const act = (route: string, body: object) => api.post(path + route).set("X-Player-Token", pilot).send(body);
  await advance(-1).expect(200);
  await act("/answer", { round: 0, choice: 0 }).expect(200);
  await act("/answer", { round: 0, choice: 1 }).expect(409);
  await act("/maneuver", { round: 0, maneuver: "charge" }).expect(200);
  await act("/maneuver", { round: 0, maneuver: "bank" }).expect(409);
  const answer = await act("/answer", { round: 1, choice: 1 }).expect(200);
  expect(answer.body.players.find((p: {score: number}) => p.score > 0)).toBeUndefined();
  expect(answer.body.flight.step).toBe(2);
  const other = await api.get(path + "/player").set("X-Player-Token", observer).expect(200);
  expect(other.body.flight.step).toBe(0);
  await advance(0).expect(200);
  const report = await api.get(path + "/report").set("Authorization", owner).expect(200);
  expect(report.body.questions.map((q: {counts: number[]}) => q.counts)).toEqual([[1,0,0,0],[0,1,0,0]]);
});

it("reveals as soon as everyone has answered and keeps earlier points while the next question is open", async () => {
  const api = request(app);
  const owner = bearer("user");
  const questions = ["One?", "Two?"].map(text => ({ text, options: ["A", "B", "C", "D"], answerIndex: 2 }));
  const quiz = await api.post("/api/quizzes").set("Authorization", owner).send({ title: "Quick", questions, status: "published" });
  const room = await api.post("/api/rooms").set("Authorization", owner).send({ quizId: quiz.body.id }).expect(201);
  const path = "/api/rooms/" + room.body.code;
  const join = async (nickname: string) => (await api.post(path + "/join").send({ nickname }).expect(201)).body.token;
  const [ana, ben] = [await join("Ana"), await join("Ben")];
  const advance = (round: number) => api.post(path + "/advance").set("Authorization", owner).send({ round });
  const answer = (token: string, round: number, choice: number) =>
    api.post(path + "/answer").set("X-Player-Token", token).send({ round, choice });
  const host = () => api.get(path + "/host").set("Authorization", owner).expect(200);
  await advance(-1).expect(200);
  await answer(ana, 0, 2).expect(200);
  expect((await host()).body.reveal).toBeNull();
  const last = (await answer(ben, 0, 1).expect(200)).body;
  expect(last.reveal).toEqual({ answerIndex: 2, counts: [0, 1, 1, 0] });
  expect(last.answer.points).toBe(0);
  const scores = (body: { players: { score: number }[] }) => body.players.map(p => p.score);
  const afterFirst = scores(last);
  expect(afterFirst[0]).toBeGreaterThan(0);
  await advance(0).expect(200);
  await answer(ana, 1, 2).expect(200);
  const open = (await host()).body;
  expect(open.reveal).toBeNull();
  expect(scores(open)).toEqual(afterFirst);
});

// Publishes a deck whose answers are all A, opens a classic lobby and returns helpers to play it.
async function classicMatch(questionCount: number) {
  const api = request(app);
  const owner = bearer("user");
  const questions = Array.from({ length: questionCount }, (_, i) => ({ text: "Q" + i, options: ["A", "B", "C", "D"], answerIndex: 0 }));
  const quiz = await api.post("/api/quizzes").set("Authorization", owner).send({ title: "Race", questions, status: "published" });
  const room = await api.post("/api/rooms").set("Authorization", owner).send({ quizId: quiz.body.id }).expect(201);
  const code: string = room.body.code;
  const path = "/api/rooms/" + code;
  return {
    api, owner, code, path,
    join: (nickname: string, auth?: string) => {
      const request = api.post(path + "/join");
      return (auth ? request.set("Authorization", auth) : request).send({ nickname });
    },
    advance: (round: number) => api.post(path + "/advance").set("Authorization", owner).send({ round }).expect(200),
    answer: (token: string, round: number, choice: number) =>
      api.post(path + "/answer").set("X-Player-Token", token).send({ round, choice }).expect(200),
    view: async (token: string) => (await api.get(path + "/player").set("X-Player-Token", token).expect(200)).body,
  };
}

it("counts a streak of closed questions without giving away the open one", async () => {
  const match = await classicMatch(3);
  const ana = (await match.join("Ana").expect(201)).body.token;
  const ben = (await match.join("Ben").expect(201)).body.token;
  const streakOf = (body: { players: { nickname: string; streak: number }[] }) =>
    Object.fromEntries(body.players.map(p => [p.nickname, p.streak]));
  await match.advance(-1);
  await match.answer(ana, 0, 0);
  expect(streakOf(await match.view(ana))).toEqual({ Ana: 0, Ben: 0 });
  await match.answer(ben, 0, 0);
  expect(streakOf(await match.view(ana))).toEqual({ Ana: 1, Ben: 1 });
  await match.advance(0);
  await match.answer(ana, 1, 0);
  expect(streakOf(await match.view(ana))).toEqual({ Ana: 1, Ben: 1 });
  await match.answer(ben, 1, 3);
  expect(streakOf(await match.view(ana))).toEqual({ Ana: 2, Ben: 0 });
});

it("moves players into one rematch lobby, once each, until it starts", async () => {
  const match = await classicMatch(1);
  const ana = (await match.join("Ana").expect(201)).body.token;
  const ben = (await match.join("Ben").expect(201)).body.token;
  const rematch = (auth = match.owner) => match.api.post(match.path + "/rematch").set("Authorization", auth).send({});
  const follow = (token: string) => match.api.post(match.path + "/rematch/join").set("X-Player-Token", token).send({});
  await match.advance(-1);
  await rematch().expect(409);
  await follow(ana).expect(409);
  await match.advance(0);
  await rematch(bearer("admin")).expect(404);
  const { code } = (await rematch().expect(201)).body;
  expect(code).not.toBe(match.code);
  expect((await rematch().expect(200)).body.code).toBe(code);
  expect((await match.view(ana)).nextCode).toBe(code);
  const seat = (await follow(ana).expect(200)).body;
  expect(seat.code).toBe(code);
  expect((await follow(ana).expect(200)).body.token).toBe(seat.token);
  const lobby = (await match.api.get("/api/rooms/" + code + "/player").set("X-Player-Token", seat.token).expect(200)).body;
  expect(lobby).toMatchObject({ round: -1, total: 1, title: "Race" });
  expect(lobby.players.map((p: { nickname: string }) => p.nickname)).toEqual(["Ana"]);
  await match.api.post("/api/rooms/" + code + "/advance").set("Authorization", match.owner).send({ round: -1 }).expect(200);
  await follow(ben).expect(409);
});

it("adds a finished match to the leaderboard for signed-in players only, never the host", async () => {
  const record = vi.spyOn(redis, "zincrby").mockResolvedValue("0");
  try {
    const match = await classicMatch(1);
    await match.join("Mallory", "Bearer not-a-token").expect(401);
    const host = (await match.join("Host", match.owner).expect(201)).body.token;
    const signedIn = (await match.join("Speedy", bearer("admin")).expect(201)).body.token;
    const guest = (await match.join("Guest").expect(201)).body.token;
    await match.advance(-1);
    for (const token of [host, signedIn, guest]) await match.answer(token, 0, 0);
    expect(record).not.toHaveBeenCalled();
    const points = (await match.view(signedIn)).answer.points;
    await match.advance(0);
    expect(record.mock.calls).toEqual([[LEADERBOARD_KEY, points, "admin-1"]]);
  } finally { vi.restoreAllMocks(); }
});

it("deletes a deck for its owner only, keeping finished recaps", async () => {
  const match = await classicMatch(1);
  await match.join("Ana").expect(201);
  await match.advance(-1);
  await match.advance(0);
  const report = () => match.api.get(match.path + "/report").set("Authorization", match.owner).expect(200);
  const quizId = (await report()).body.quizId;
  const remove = (auth: string) => match.api.delete("/api/quizzes/" + quizId).set("Authorization", auth);
  await remove(bearer("admin")).expect(404);
  await remove(match.owner).expect(204);
  await remove(match.owner).expect(404);
  const after = (await report()).body;
  expect(after.quizId).toBeNull();
  expect(after.questions).toHaveLength(1);
});

it("lets only the host remove a player, and only in the lobby", async () => {
  const match = await classicMatch(1);
  const ana = (await match.join("Ana").expect(201)).body.token;
  const rude = (await match.join("Rude").expect(201)).body.token;
  const id = (await match.view(rude)).playerId;
  const kick = (auth: string, playerId: string) =>
    match.api.post(match.path + "/kick").set("Authorization", auth).send({ playerId });
  await kick(bearer("admin"), id).expect(404);
  const lobby = (await kick(match.owner, id).expect(200)).body;
  expect(lobby.players.map((p: { nickname: string }) => p.nickname)).toEqual(["Ana"]);
  await match.api.get(match.path + "/player").set("X-Player-Token", rude).expect(403);
  await kick(match.owner, id).expect(404);
  const anaId = (await match.view(ana)).playerId;
  await match.advance(-1);
  await kick(match.owner, anaId).expect(409);
});
