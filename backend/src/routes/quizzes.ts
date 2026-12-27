import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { generationRouter } from "./quizGeneration";
import { Router } from "express";
import { requireAuth } from "../middleware";

let connection: DatabaseSync | undefined;
function database() {
  if (connection) return connection;
  const path = process.env.QUIZ_DB_PATH || "storage/quizzes.sqlite";
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`CREATE TABLE IF NOT EXISTS quizzes (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL, title TEXT NOT NULL,
    questions TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1
  ); CREATE INDEX IF NOT EXISTS quizzes_owner ON quizzes(owner)`);
  if (!db.prepare("PRAGMA table_info(quizzes)").all().some(column => column.name === "status")) {
    db.exec("ALTER TABLE quizzes ADD COLUMN status TEXT NOT NULL DEFAULT 'draft'");
  }
  connection = db;
  return db;
}

function nonempty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

export const quizzesRouter = Router();
quizzesRouter.use("/quizzes", requireAuth);
quizzesRouter.use(generationRouter);

quizzesRouter.get("/quizzes", (req, res) => {
  const rows = database().prepare(`SELECT id, title, status,
    json_array_length(questions) AS questionCount FROM quizzes
    WHERE owner = ? ORDER BY rowid DESC`).all(req.user!.sub);
  res.json(rows);
});

quizzesRouter.get("/quizzes/:id", (req, res) => {
  const row = database().prepare("SELECT id, title, status, questions, revision FROM quizzes WHERE id = ? AND owner = ?")
    .get(String(req.params.id), req.user!.sub);
  if (!row) {
    res.status(404).json({ error: "Quiz not found" });
    return;
  }
  res.json({ ...row, questions: JSON.parse(String(row.questions)) });
});

function validQuestion(q: { text?: unknown; options?: unknown; answerIndex?: unknown; explanation?: unknown; excerpt?: unknown } | null) {
  return q && [q.explanation, q.excerpt].every(v => v === undefined || typeof v === "string") && nonempty(q.text) && Array.isArray(q.options) && q.options.length === 4 &&
    q.options.every(nonempty) && typeof q.answerIndex === "number" &&
    Number.isInteger(q.answerIndex) && q.answerIndex >= 0 && q.answerIndex < 4;
}

import type { Request, Response } from "express";
function save(req: Request, res: Response) {
  const { title, questions, revision, status = "draft" } = req.body ?? {};
  if ((status !== "draft" && status !== "published") || (status === "published" && !questions?.length)) {
    res.status(400).json({ error: "A published quiz needs at least one question." });
    return;
  }
  if (!nonempty(title) || !Array.isArray(questions) || !questions.every(validQuestion)) {
    res.status(400).json({ error: "Enter a title and complete all four choices for each question." });
    return;
  }
  const data = JSON.stringify(questions.map(({ text, options, answerIndex, explanation, excerpt }) => ({ text, options, answerIndex, explanation, excerpt })));
  const owner = req.user!.sub;
  if (req.method === "POST") {
    const id = randomUUID();
    database().prepare("INSERT INTO quizzes (id, owner, title, questions, status) VALUES (?, ?, ?, ?, ?)").run(id, owner, title.trim(), data, status);
    res.status(201).json({ id, revision: 1 });
    return;
  }
  const id = String(req.params.id);
  if (!Number.isSafeInteger(revision)) {
    res.status(400).json({ error: "Missing quiz revision" });
    return;
  }
  const update = database().prepare(`UPDATE quizzes SET title = ?, questions = ?, status = ?, revision = revision + 1
    WHERE id = ? AND owner = ? AND revision = ?`).run(title.trim(), data, status, id, owner, revision);
  if (update.changes) {
    res.json({ id, revision: revision + 1 });
    return;
  }
  const exists = database().prepare("SELECT id FROM quizzes WHERE id = ? AND owner = ?").get(id, owner);
  res.status(exists ? 409 : 404).json({ error: exists ? "This draft changed in another tab. Reopen it before saving." : "Quiz not found" });
}
quizzesRouter.post("/quizzes", save);
quizzesRouter.put("/quizzes/:id", save);
