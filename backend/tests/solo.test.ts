import request from "supertest";
import { afterEach, expect, it, vi } from "vitest";
import { bearer } from "./helpers";
import { app } from "../src/app";
import { LEADERBOARD_KEY, redis } from "../src/cache/redis";

afterEach(() => { vi.restoreAllMocks(); });

it("shows the answer once the question is used up, without scoring a give-up", async () => {
  const api = request(app);
  const auth = bearer("user");
  const record = vi.spyOn(redis, "zincrby").mockResolvedValue("0");
  const ask = async () => (await api.get("/api/questions/next").set("Authorization", auth).expect(200)).body;
  const reply = (questionId: string, choice: number | null) =>
    api.post("/api/answer").set("Authorization", auth).send({ questionId, choice });
  const first = await ask();
  const right = (await reply(first.id, 0).expect(200)).body.answerIndex;
  expect([0, 1, 2, 3]).toContain(right);
  await reply(first.id, right).expect(400);
  expect(record).toHaveBeenCalledTimes(1);
  expect(record.mock.calls[0][0]).toBe(LEADERBOARD_KEY);
  const second = await ask();
  vi.spyOn(Date, "now").mockReturnValue(second.deadline + 1);
  const gaveUp = (await reply(second.id, null).expect(200)).body;
  expect(gaveUp).toMatchObject({ correct: false, points: 0 });
  expect(gaveUp.answerIndex).toBeTypeOf("number");
  expect(record).toHaveBeenCalledTimes(1);
});

it("serves a player's own deck without repeats and keeps it off the leaderboard", async () => {
  const api = request(app);
  const auth = bearer("user");
  const record = vi.spyOn(redis, "zincrby").mockResolvedValue("0");
  const questions = ["One?", "Two?"].map(text => ({ text, options: ["A", "B", "C", "D"], answerIndex: 2 }));
  const deck = (await api.post("/api/quizzes").set("Authorization", auth).send({ title: "Mine", questions, status: "published" })).body.id;
  const ask = (query: object, who = auth) => api.get("/api/questions/next").query(query).set("Authorization", who);
  await ask({ deck }, bearer("admin")).expect(404);
  const first = (await ask({ deck }).expect(200)).body;
  expect(first.category).toBe("Mine");
  expect(first).not.toHaveProperty("answerIndex");
  for (let i = 0; i < 5; i++) {
    expect((await ask({ deck, after: first.id }).expect(200)).body.text).not.toBe(first.text);
  }
  const result = await api.post("/api/answer").set("Authorization", auth).send({ questionId: first.id, choice: 2 }).expect(200);
  expect(result.body).toMatchObject({ correct: true, answerIndex: 2 });
  expect(record).not.toHaveBeenCalled();
});
