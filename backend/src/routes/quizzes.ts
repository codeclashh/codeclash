import { randomUUID } from "node:crypto";
import { database } from "../database";
import { generationRouter } from "./quizGeneration";
import { Router } from "express";
import { requireAuth } from "../middleware";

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

quizzesRouter.delete("/quizzes/:id", (req, res) => {
  const db = database();
  const id = String(req.params.id);
  if (!db.prepare("DELETE FROM quizzes WHERE id = ? AND owner = ?").run(id, req.user!.sub).changes) {
    res.status(404).json({ error: "Deck not found" });
    return;
  }
  // Matches and challenges keep their own copy of the questions; only drop the link to the deck.
  db.prepare("UPDATE rooms SET quiz_id = NULL WHERE quiz_id = ?").run(id);
  res.status(204).end();
});

quizzesRouter.get("/quizzes/:id", (req, res) => {
  const row = database().prepare("SELECT id, title, status, questions, revision FROM quizzes WHERE id = ? AND owner = ?")
    .get(String(req.params.id), req.user!.sub);
  if (!row) {
    res.status(404).json({ error: "Deck not found" });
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
    res.status(400).json({ error: "A published deck needs at least one question." });
    return;
  }
  if (!nonempty(title) || !Array.isArray(questions) || !questions.every(validQuestion)) {
    res.status(400).json({ error: "Enter a deck name and complete all four choices for each question." });
    return;
  }
  if (title.trim().length > 120 || questions.length > 100 ||
      questions.some(q => q.text.length > 600 || q.options.some((o: string) => o.length > 300))) {
    res.status(400).json({ error: "Keep the deck name under 120 characters, questions under 600, choices under 300, and the deck to 100 questions." });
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
    res.status(400).json({ error: "Missing deck revision" });
    return;
  }
  const update = database().prepare(`UPDATE quizzes SET title = ?, questions = ?, status = ?, revision = revision + 1
    WHERE id = ? AND owner = ? AND revision = ?`).run(title.trim(), data, status, id, owner, revision);
  if (update.changes) {
    res.json({ id, revision: revision + 1 });
    return;
  }
  const exists = database().prepare("SELECT id FROM quizzes WHERE id = ? AND owner = ?").get(id, owner);
  res.status(exists ? 409 : 404).json({ error: exists ? "This draft changed in another tab. Reopen it before saving." : "Deck not found" });
}
quizzesRouter.post("/quizzes", save);
quizzesRouter.put("/quizzes/:id", save);
