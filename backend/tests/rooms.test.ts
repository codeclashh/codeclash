import request from "supertest";
import { expect, it, vi } from "vitest";
import { bearer } from "./helpers";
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
