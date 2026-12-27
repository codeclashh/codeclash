import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import request from "supertest";
import { afterAll, expect, it } from "vitest";
import { bearer } from "./helpers";
import { app } from "../src/app";

const directory = mkdtempSync(join(tmpdir(), "quiz-api-"));
process.env.QUIZ_DB_PATH = join(directory, "drafts.sqlite");
afterAll(() => rmSync(directory, { recursive: true, force: true }));

it("saves ordered drafts privately, validates edits, and rejects stale updates", async () => {
  const user = bearer("user");
  const other = bearer("admin");
  const api = request(app);
  const path = "/api/quizzes";
  const questions = ["First", "Second", "Third"].map(text => ({
    text, options: ["A", "B", "C", "D"], answerIndex: 1,
  }));
  const draft = { title: "Lesson", questions };
  await api.get(path).expect(401);
  const created = await api.post(path).set("Authorization", user).send(draft).expect(201);
  const url = path + "/" + created.body.id;
  const edits = { ...draft, revision: 1, questions: [questions[2], { ...questions[1], text: "Edited" }, questions[0]] };
  await api.put(url).set("Authorization", other).send(edits).expect(404);
  await api.get(url).set("Authorization", other).expect(404);
  await api.get(path).set("Authorization", other).expect(200, []);
  await api.put(url).set("Authorization", user).send({ ...edits, questions: [null] }).expect(400);
  await api.put(url).set("Authorization", user).send(edits).expect(200);
  await api.put(url).set("Authorization", user).send(edits).expect(409);
  const loaded = await api.get(url).set("Authorization", user).expect(200);
  expect(loaded.body).toMatchObject({ ...edits, status: "draft", revision: 2 });
  const library = await api.get(path).set("Authorization", user).expect(200);
  expect(library.body).toEqual([{ id: created.body.id, title: draft.title, status: "draft", questionCount: 3 }]);
});
