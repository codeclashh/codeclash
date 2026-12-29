import request from "supertest";
import { expect, it } from "vitest";
import { bearer } from "./helpers";
import { app } from "../src/app";

process.env.QUIZ_DB_PATH = ":memory:";

it("keeps independent practice attempts and reports scoped to their quiz snapshot and owner", async () => {
  const api = request(app);
  const owner = bearer("user");
  const other = bearer("admin");
  const quiz = { title: "Lesson", status: "published", questions: ["First?", "Second?"].map(text =>
    ({ text, options: ["A", "B", "C", "D"], answerIndex: 0 })) };
  const saved = await api.post("/api/quizzes").set("Authorization", owner).send(quiz).expect(201);
  const input = { quizId: saved.body.id };
  const assign = (auth: string) => api.post("/api/rooms/practice").set("Authorization", auth).send(input);
  await assign(other).expect(404);
  const { code } = (await assign(owner).expect(201)).body;
  const path = "/api/rooms/practice/" + code;
  const report = "/api/rooms/" + code + "/report";
  expect((await api.get(path).expect(200)).body).toMatchObject({ title: "Lesson", total: 2, closed: false, game: null });
  await api.get(report).expect(401);
  await api.get(report).set("Authorization", other).expect(404);
  await api.post("/api/rooms/" + code + "/join").send({ nickname: "Sam" }).expect(404);
  const start = () => api.post(path + "/start").send({ nickname: "Sam" });
  const first = (await start().expect(201)).body.token;
  const second = (await start().expect(201)).body.token;
  const answer = (token: string, round: number, choice: number) => api.post(path + "/answer")
    .set("X-Player-Token", token).send({ round, choice });
  await answer(first, 1, 0).expect(409);
  expect((await answer(first, 0, 2).expect(200)).body.answerIndex).toBe(0);
  await answer(first, 0, 0).expect(409);
  const next = await api.get(path).set("X-Player-Token", first).expect(200);
  expect(next.body.question).toEqual({ text: "Second?", options: quiz.questions[1].options });
  expect((await answer(first, 1, 0).expect(200)).body.correct).toBe(1);
  await answer(second, 0, 0).expect(200);
  const revised = { ...quiz, title: "Revised", revision: 1, questions: [quiz.questions[1]] };
  await api.put("/api/quizzes/" + input.quizId).set("Authorization", owner).send(revised).expect(200);
  const again = await assign(owner).expect(201);
  expect((await api.get("/api/rooms/practice/" + again.body.code).expect(200)).body).toMatchObject({ title: "Revised", total: 1 });
  const result = (await api.get(report).set("Authorization", owner).expect(200)).body;
  expect(result.title).toBe("Lesson");
  expect(result.questions[0]).toMatchObject({ counts: [1, 0, 1, 0], unanswered: 0 });
  expect(result.questions[1]).toMatchObject({ counts: [1, 0, 0, 0], unanswered: 1 });
  expect(result.players.map((p: { answers: { choice: number | null }[] }) => p.answers.map(a => a.choice))).toEqual([[2, 0], [0, null]]);
  expect(result.accuracy).toBe(50);
  await api.get("/api/rooms/reports").set("Authorization", other).expect(200, []);
});
