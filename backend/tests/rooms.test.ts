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
  expect(player.answer.points).toBeGreaterThan(0);
  expect(player.players.map((p: { score: number }) => p.score)).toEqual([player.answer.points, 0]);
  const other = await answer(second, cam, 0, 1).expect(200);
  expect(other.body.players).toHaveLength(1);
  expect(other.body.players[0].score).toBe(0);
  vi.spyOn(Date, "now").mockReturnValue(start.body.deadline + 1);
  try { await answer(first, bob, 0, 0).expect(409); }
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
