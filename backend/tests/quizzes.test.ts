import { mkdtempSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import request from "supertest";
import { afterAll, expect, it, vi } from "vitest";
import { bearer } from "./helpers";
import { app } from "../src/app";

const directory = mkdtempSync(join(tmpdir(), "quiz-api-"));
process.env.QUIZ_DB_PATH = join(directory, "drafts.sqlite");
const legacy = new DatabaseSync(process.env.QUIZ_DB_PATH);
legacy.exec("CREATE TABLE quizzes (id TEXT PRIMARY KEY, owner TEXT NOT NULL, title TEXT NOT NULL, questions TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1)");
legacy.prepare("INSERT INTO quizzes VALUES (?, ?, ?, ?, ?)").run("legacy", "user-1", "Existing lesson", "[]", 3);
legacy.close();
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
  expect(library.body).toContainEqual({ id: created.body.id, title: draft.title, status: "draft", questionCount: 3, visibility: "private", folder: "", hidden: 0 });
  const legacyDraft = await api.get(path + "/legacy").set("Authorization", user).expect(200);
  expect(legacyDraft.body).toMatchObject({ title: "Existing lesson", revision: 3, status: "draft" });
});

it("generates grounded suggestions, regenerates one question, and publishes reviewed edits", async () => {
  const api = request(app);
  const auth = bearer("user");
  const notes = "Rain falls from clouds. Water freezes at zero degrees Celsius.";
  const input = { notes, level: "Grade 5", count: 1 };
  const question = {
    text: "Where does rain fall from?", options: ["Clouds", "Soil", "Rocks", "Oceans"],
    answerIndex: 0, explanation: "Clouds release rain.", excerpt: "Rain falls from clouds.",
  };
  const generate = (body: object) => api.post("/api/quizzes/generate").set("Authorization", auth).send(body);
  const provider = vi.fn();
  const reply = (questions: object[]) => provider.mockResolvedValueOnce(Response.json({
    choices: [{ message: { content: JSON.stringify({ questions }) } }],
  }));
  vi.stubGlobal("fetch", provider);
  vi.stubEnv("QUIZ_AI_API_KEY", "");
  try {
    await api.post("/api/quizzes/generate").send(input).expect(401);
    await generate(input).expect(503);
    vi.stubEnv("QUIZ_AI_API_KEY", "test-only");
    await generate({ ...input, count: 11 }).expect(400);
    expect(provider).not.toHaveBeenCalled();
    reply([{ ...question, excerpt: "Not in the notes." }]);
    await generate(input).expect(422);
    reply([question]);
    await generate(input).expect(200, { questions: [question] });
    const batch = Array.from({ length: 5 }, (_, i) => ({ ...question, text: "Weather question " + (i + 1) }));
    reply(batch);
    await generate({ ...input, count: 5 }).expect(200, { questions: batch });
    const replacement = { ...question, text: "Which is the source of rainfall?" };
    reply([replacement]);
    await generate({ ...input, replace: question.text }).expect(200, { questions: [replacement] });
    const reviewed = { ...replacement, explanation: "The notes identify clouds as the source." };
    const saved = await api.post("/api/quizzes").set("Authorization", auth)
      .send({ title: "Weather", questions: [reviewed] }).expect(201);
    const url = "/api/quizzes/" + saved.body.id;
    const published = { title: "Weather", status: "published", questions: [reviewed], revision: 1 };
    await api.put(url).set("Authorization", auth).send(published).expect(200);
    const loaded = await api.get(url).set("Authorization", auth).expect(200);
    expect(loaded.body).toMatchObject({ ...published, revision: 2 });
    await api.put(url).set("Authorization", auth).send({ ...published, questions: [], revision: 2 }).expect(400);
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});
