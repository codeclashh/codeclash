import request from "supertest";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { bearer } from "./helpers";
import { app } from "../src/app";
import { addScore, readLeaderboard } from "../src/cache/leaderboard";
import { LEADERBOARD_KEY, redis } from "../src/cache/redis";
import * as refreshStore from "../src/auth/refreshStore";

const api = request(app);
// Test files share one Redis database, so these keep their rows under their own names.
const mine = ["lb-a", "lb-b", "Legacy Lee"];
const clean = async () => { await redis.zrem(LEADERBOARD_KEY, ...mine); await redis.hdel("leaderboard:names", ...mine); };
beforeEach(clean);
afterEach(async () => { vi.restoreAllMocks(); await clean(); });

it("keeps accounts with the same name apart and moves old name-based scores once", async () => {
  await redis.zadd(LEADERBOARD_KEY, 1_000_000, "Legacy Lee");
  await addScore("lb-a", "Legacy Lee", 100);
  await addScore("lb-b", "Legacy Lee", 50);
  await addScore("lb-b", "Legacy Lee", 2_000_000);
  const rows = (await readLeaderboard("lb-a")).filter(row => row.name === "Legacy Lee").map(({ account: _, ...row }) => row);
  expect(rows).toEqual([
    { rank: 1, name: "Legacy Lee", score: 2_000_050, you: false },
    { rank: 2, name: "Legacy Lee", score: 1_000_100, you: true },
  ]);
});

it("answers with JSON for unknown routes, bad JSON and blocked origins", async () => {
  expect((await api.get("/api/nope").expect(404)).body.error).toBeTypeOf("string");
  const broken = await api.post("/api/answer").set("Content-Type", "application/json").send("{oops").expect(400);
  expect(broken.body).toEqual({ error: "The request could not be read." });
  await api.get("/health").set("Origin", "https://evil.example").expect(403);
  await api.get("/health").expect(200, { status: "ok" });
});

it("survives a session store outage without dropping the session", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(refreshStore, "rotateRefreshToken").mockRejectedValue(new Error("down"));
  vi.spyOn(refreshStore, "revokeRefreshToken").mockRejectedValue(new Error("down"));
  const refresh = await api.post("/auth/refresh").set("Cookie", "refresh_token=abc").expect(503);
  expect(refresh.headers["set-cookie"]).toBeUndefined();
  await api.post("/auth/logout").set("Cookie", "refresh_token=abc").expect(204);
});

it("lets admins list and delete the questions they added", async () => {
  const admin = bearer("admin");
  const question = { text: "Delete me?", options: ["A", "B", "C", "D"], answerIndex: 1 };
  const { id } = (await api.post("/api/admin/questions").set("Authorization", admin).send(question).expect(201)).body;
  await api.get("/api/admin/questions").set("Authorization", bearer("user")).expect(403);
  await api.delete("/api/admin/questions/" + id).set("Authorization", bearer("user")).expect(403);
  const list = async () => (await api.get("/api/admin/questions").set("Authorization", admin).expect(200)).body;
  expect((await list())[0]).toMatchObject({ id, ...question });
  await api.delete("/api/admin/questions/" + id).set("Authorization", admin).expect(204);
  await api.delete("/api/admin/questions/" + id).set("Authorization", admin).expect(404);
  expect(await list()).toEqual([]);
});

it("does not repeat a built-in solo question back to back", async () => {
  const next = async (after?: string) =>
    (await api.get("/api/questions/next").query(after ? { after } : {}).set("Authorization", bearer("user")).expect(200)).body;
  let last = await next();
  expect(last.deadline - last.serverTime).toBe(15_000);
  for (let i = 0; i < 40; i++) {
    const question = await next(last.id);
    expect(question.id).not.toBe(last.id);
    last = question;
  }
});

it("limits deck size, numbers repeated nicknames and dates the match history", async () => {
  const owner = bearer("user");
  const questions = [{ text: "Q", options: ["A", "B", "C", "D"], answerIndex: 0 }];
  const save = (title: string) => api.post("/api/quizzes").set("Authorization", owner).send({ title, questions, status: "published" });
  await save("x".repeat(121)).expect(400);
  const { id } = (await save("Names").expect(201)).body;
  const { code } = (await api.post("/api/rooms").set("Authorization", owner).send({ quizId: id }).expect(201)).body;
  for (const nickname of ["Sam", "sam", "Sam"]) await api.post(`/api/rooms/${code}/join`).send({ nickname }).expect(201);
  const lobby = (await api.get(`/api/rooms/${code}/host`).set("Authorization", owner).expect(200)).body;
  expect(lobby.players.map((p: { nickname: string }) => p.nickname)).toEqual(["Sam", "sam 2", "Sam 3"]);
  for (const round of [-1, 0]) await api.post(`/api/rooms/${code}/advance`).set("Authorization", owner).send({ round }).expect(200);
  const [report] = (await api.get("/api/rooms/reports").set("Authorization", owner).expect(200)).body;
  expect(report).toMatchObject({ code, players: 3, game: "classic" });
  expect(report.createdAt).toBeGreaterThan(Date.now() - 60_000);
});
