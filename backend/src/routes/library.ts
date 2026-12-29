import { randomUUID } from "node:crypto";
import { Router } from "express";
import { database } from "../database";
import { requireAuth, requireRole } from "../middleware";

export const libraryRouter = Router();
const PUBLIC = "status = 'published' AND visibility = 'public' AND hidden = 0";

libraryRouter.get("/library", requireAuth, (req, res) => {
  const search = typeof req.query.q === "string" ? req.query.q.slice(0, 80).replace(/[\\%_]/g, "\\$&") : "";
  const favorites = req.query.favorites === "1";
  const rows = database().prepare(`SELECT id, title, author, json_array_length(questions) AS questionCount,
      owner = ? AS own, owner = 'system' AS starter,
      EXISTS(SELECT 1 FROM favorites f WHERE f.owner = ? AND f.quiz_id = quizzes.id) AS favorite
    FROM quizzes WHERE ${PUBLIC} AND (title LIKE ? ESCAPE '\\' OR EXISTS(
      SELECT 1 FROM json_each(quizzes.questions) q WHERE json_extract(q.value, '$.text') LIKE ? ESCAPE '\\'))
      ${favorites ? "AND favorite" : ""}
    ORDER BY favorite DESC, starter DESC, rowid DESC LIMIT 60`)
    .all(req.user!.sub, req.user!.sub, `%${search}%`, `%${search}%`);
  res.json(rows.map(r => ({ ...r, own: !!r.own, starter: !!r.starter, favorite: !!r.favorite })));
});

libraryRouter.get("/library/:id", requireAuth, (req, res) => {
  const row = database().prepare(`SELECT id, title, author, questions, owner FROM quizzes WHERE id = ? AND ${PUBLIC}`)
    .get(String(req.params.id));
  if (!row) { res.status(404).json({ error: "This deck is not public." }); return; }
  const favorite = !!database().prepare("SELECT 1 FROM favorites WHERE owner = ? AND quiz_id = ?").get(req.user!.sub, row.id);
  res.json({ id: row.id, title: row.title, author: row.author, own: row.owner === req.user!.sub, favorite,
    questions: JSON.parse(String(row.questions)) });
});

libraryRouter.post("/library/:id/favorite", requireAuth, (req, res) => {
  const id = String(req.params.id);
  if (req.body?.favorite === false) {
    database().prepare("DELETE FROM favorites WHERE owner = ? AND quiz_id = ?").run(req.user!.sub, id);
  } else if (database().prepare(`SELECT 1 FROM quizzes WHERE id = ? AND ${PUBLIC}`).get(id)) {
    database().prepare("INSERT OR IGNORE INTO favorites(owner, quiz_id) VALUES (?, ?)").run(req.user!.sub, id);
  } else { res.status(404).json({ error: "This deck is not public." }); return; }
  res.status(204).end();
});

libraryRouter.post("/library/:id/report", requireAuth, (req, res) => {
  const reason = req.body?.reason;
  const id = String(req.params.id);
  if (typeof reason !== "string" || !reason.trim() || reason.length > 500) {
    res.status(400).json({ error: "Say what is wrong, in up to 500 characters." }); return;
  }
  if (!database().prepare(`SELECT 1 FROM quizzes WHERE id = ? AND ${PUBLIC}`).get(id)) {
    res.status(404).json({ error: "This deck is not public." }); return;
  }
  database().prepare(`INSERT INTO content_reports(id, quiz_id, reporter, reason, created_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(quiz_id, reporter) DO UPDATE SET reason = excluded.reason`).run(randomUUID(), id, req.user!.sub, reason.trim(), Date.now());
  res.status(204).end();
});

libraryRouter.get("/admin/reports", requireAuth, requireRole("admin"), (_req, res) => {
  const rows = database().prepare(`SELECT q.id, q.title, q.author, q.hidden, q.questions,
      COUNT(r.id) AS count, group_concat(r.reason, char(10)) AS reasons
    FROM content_reports r JOIN quizzes q ON q.id = r.quiz_id GROUP BY q.id ORDER BY MAX(r.created_at) DESC`).all();
  res.json(rows.map(r => ({ id: r.id, title: r.title, author: r.author, hidden: !!r.hidden, count: r.count,
    reasons: String(r.reasons).split("\n"), questions: JSON.parse(String(r.questions)) })));
});

libraryRouter.post("/admin/reports/:id", requireAuth, requireRole("admin"), (req, res) => {
  const { action } = req.body ?? {};
  const id = String(req.params.id);
  if (!["hide", "restore", "dismiss"].includes(action)) { res.status(400).json({ error: "Choose hide, restore or dismiss." }); return; }
  if (action === "dismiss") database().prepare("DELETE FROM content_reports WHERE quiz_id = ?").run(id);
  else database().prepare("UPDATE quizzes SET hidden = ? WHERE id = ?").run(action === "hide" ? 1 : 0, id);
  res.status(204).end();
});
