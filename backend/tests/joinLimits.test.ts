import request from "supertest";
import { expect, it } from "vitest";
import { bearer } from "./helpers";
import { app } from "../src/app";
import { database } from "../src/database";

// One test, in order: the limits count every request this file makes.
it("lets a crowd join, caps the lobby and slows down code guessing", async () => {
  const api = request(app);
  const owner = bearer("user");
  const questions = [{ text: "Q", options: ["A", "B", "C", "D"], answerIndex: 0 }];
  const quiz = await api.post("/api/quizzes").set("Authorization", owner).send({ title: "Crowd", questions, status: "published" });
  const { code } = (await api.post("/api/rooms").set("Authorization", owner).send({ quizId: quiz.body.id }).expect(201)).body;
  const join = (room: string) => api.post("/api/rooms/" + room + "/join").send({ nickname: "Sam" });
  for (let i = 0; i < 30; i++) await join(code).expect(201);
  const seat = database().prepare("INSERT INTO room_players(id, code, nickname, token) VALUES (?, ?, 'x', ?)");
  for (let i = 30; i < 100; i++) seat.run("p" + i, code, "t" + i);
  await join(code).expect(409);
  for (let i = 0; i < 19; i++) await join("000000").expect(404);
  await join("000000").expect(429);
});
