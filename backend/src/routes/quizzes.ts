import { randomUUID } from "node:crypto";
import { database } from "../database";
import { generationRouter } from "./quizGeneration";
import { Router } from "express";
import { requireAuth } from "../middleware";
import { ownsMedia } from "./media";

function nonempty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

export const quizzesRouter = Router();
quizzesRouter.use("/quizzes", requireAuth);
quizzesRouter.use(generationRouter);

quizzesRouter.get("/quizzes", (req, res) => {
  const rows = database().prepare(`SELECT id, title, status, visibility, folder, hidden,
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
  const row = database().prepare("SELECT id, title, status, visibility, folder, hidden, questions, revision FROM quizzes WHERE id = ? AND owner = ?")
    .get(String(req.params.id), req.user!.sub);
  if (!row) {
    res.status(404).json({ error: "Deck not found" });
    return;
  }
  res.json({ ...row, questions: JSON.parse(String(row.questions)) });
});

function validQuestion(q: { text?: unknown; options?: unknown; answerIndex?: unknown; explanation?: unknown; excerpt?: unknown; audio?: unknown } | null) {
  return q && [q.explanation, q.excerpt, q.audio].every(v => v === undefined || typeof v === "string") && nonempty(q.text) && Array.isArray(q.options) && q.options.length === 4 &&
    q.options.every(nonempty) && typeof q.answerIndex === "number" &&
    Number.isInteger(q.answerIndex) && q.answerIndex >= 0 && q.answerIndex < 4;
}

import type { Request, Response } from "express";
function save(req: Request, res: Response) {
  const { title, questions, revision, status = "draft", visibility, folder } = req.body ?? {};
  if (![undefined, "private", "public"].includes(visibility) || (folder !== undefined && (typeof folder !== "string" || folder.length > 60))) {
    res.status(400).json({ error: "Choose private or public, and keep folder names under 60 characters." });
    return;
  }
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
  const data = JSON.stringify(questions.map(({ text, options, answerIndex, explanation, excerpt, audio }) =>
    ({ text, options, answerIndex, explanation, excerpt, audio: audio || undefined })));
  const owner = req.user!.sub;
  // Audio must be a clip this player uploaded, or one already in this deck (copies keep their clips).
  const before = req.params.id ? database().prepare("SELECT questions FROM quizzes WHERE id = ? AND owner = ?").get(String(req.params.id), owner) : undefined;
  const kept = new Set((before ? JSON.parse(String(before.questions)) as { audio?: string }[] : []).map(q => q.audio));
  if (questions.some(q => q.audio && !kept.has(q.audio) && !ownsMedia(q.audio, owner))) {
    res.status(400).json({ error: "Upload the audio clip again." });
    return;
  }
  // Only the first name is shown next to a public deck.
  const author = req.user!.name.trim().split(/\s+/)[0].slice(0, 30);
  if (req.method === "POST") {
    const id = randomUUID();
    database().prepare("INSERT INTO quizzes (id, owner, title, questions, status, visibility, folder, author) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run(id, owner, title.trim(), data, status, visibility ?? "private", folder?.trim() ?? "", author);
    res.status(201).json({ id, revision: 1 });
    return;
  }
  const id = String(req.params.id);
  if (!Number.isSafeInteger(revision)) {
    res.status(400).json({ error: "Missing deck revision" });
    return;
  }
  const update = database().prepare(`UPDATE quizzes SET title = ?, questions = ?, status = ?, revision = revision + 1,
    visibility = COALESCE(?, visibility), folder = COALESCE(?, folder), author = ? WHERE id = ? AND owner = ? AND revision = ?`)
    .run(title.trim(), data, status, visibility ?? null, folder?.trim() ?? null, author, id, owner, revision);
  if (update.changes) {
    res.json({ id, revision: revision + 1 });
    return;
  }
  const exists = database().prepare("SELECT id FROM quizzes WHERE id = ? AND owner = ?").get(id, owner);
  res.status(exists ? 409 : 404).json({ error: exists ? "This draft changed in another tab. Reopen it before saving." : "Deck not found" });
}
quizzesRouter.post("/quizzes", save);
quizzesRouter.put("/quizzes/:id", save);

quizzesRouter.post("/quizzes/:id/folder", (req, res) => {
  const { folder } = req.body ?? {};
  if (typeof folder !== "string" || folder.length > 60) { res.status(400).json({ error: "Keep folder names under 60 characters." }); return; }
  const moved = database().prepare("UPDATE quizzes SET folder = ? WHERE id = ? AND owner = ?")
    .run(folder.trim(), String(req.params.id), req.user!.sub);
  if (!moved.changes) { res.status(404).json({ error: "Deck not found" }); return; }
  res.status(204).end();
});

// Decks you may read: your own, and published public ones.
function readable(id: string, user: string) {
  return database().prepare(`SELECT title, questions, status, owner FROM quizzes WHERE id = ?
    AND (owner = ? OR (visibility = 'public' AND status = 'published' AND hidden = 0))`).get(id, user);
}
function createCopy(user: { sub: string; name: string }, title: string, questions: unknown[], status: string) {
  const id = randomUUID();
  database().prepare("INSERT INTO quizzes (id, owner, title, questions, status, author) VALUES (?, ?, ?, ?, ?, ?)")
    .run(id, user.sub, title.slice(0, 120), JSON.stringify(questions), status, user.name.trim().split(/\s+/)[0].slice(0, 30));
  return id;
}

quizzesRouter.post("/quizzes/:id/copy", (req, res) => {
  const source = readable(String(req.params.id), req.user!.sub);
  if (!source) { res.status(404).json({ error: "Deck not found" }); return; }
  const title = source.owner === req.user!.sub ? source.title + " (copy)" : String(source.title);
  res.status(201).json({ id: createCopy(req.user!, title, JSON.parse(String(source.questions)), String(source.status)) });
});

quizzesRouter.post("/quizzes/merge", (req, res) => {
  const { ids, title } = req.body ?? {};
  if (!Array.isArray(ids) || ids.length < 2 || ids.length > 20 || !nonempty(title) || title.length > 120) {
    res.status(400).json({ error: "Choose at least two decks and name the new one." }); return;
  }
  const sources = [...new Set(ids)].map(id => readable(String(id), req.user!.sub));
  if (sources.some(s => !s)) { res.status(404).json({ error: "Deck not found" }); return; }
  const questions = sources.flatMap(s => JSON.parse(String(s!.questions)) as unknown[]);
  if (questions.length > 100) { res.status(400).json({ error: "That makes " + questions.length + " questions. A deck holds up to 100." }); return; }
  res.status(201).json({ id: createCopy(req.user!, title.trim(), questions, "draft") });
});
