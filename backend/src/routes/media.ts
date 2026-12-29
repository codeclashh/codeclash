import { randomUUID } from "node:crypto";
import express, { Router } from "express";
import { database } from "../database";
import { requireAuth } from "../middleware";

export const mediaRouter = Router();
const TYPES = ["audio/mpeg", "audio/mp4", "audio/ogg", "audio/webm", "audio/wav", "audio/x-wav", "audio/aac", "audio/x-m4a"];
const MAX_BYTES = 1024 * 1024;
const MAX_CLIPS = 100;

export function ownsMedia(id: string, owner: string) {
  return !!database().prepare("SELECT 1 FROM media WHERE id = ? AND owner = ?").get(id, owner);
}

mediaRouter.post("/media", requireAuth, express.raw({ type: TYPES, limit: MAX_BYTES }), (req, res) => {
  if (!Buffer.isBuffer(req.body) || !req.body.length) {
    res.status(400).json({ error: "Choose an MP3, M4A, OGG, WebM or WAV clip up to 1 MB." }); return;
  }
  const held = database().prepare("SELECT COUNT(*) AS total FROM media WHERE owner = ?").get(req.user!.sub)!;
  if (Number(held.total) >= MAX_CLIPS) { res.status(409).json({ error: "You have reached the limit of " + MAX_CLIPS + " clips." }); return; }
  const id = randomUUID();
  database().prepare("INSERT INTO media(id, owner, type, data, created_at) VALUES (?, ?, ?, ?, ?)")
    .run(id, req.user!.sub, req.get("content-type")!.split(";")[0], req.body, Date.now());
  res.status(201).json({ id });
});

// Players have no account, so a clip is readable by anyone who has its unguessable id.
mediaRouter.get("/media/:id", (req, res) => {
  const clip = database().prepare("SELECT type, data FROM media WHERE id = ?").get(String(req.params.id));
  if (!clip) { res.status(404).json({ error: "Clip not found" }); return; }
  const data = Buffer.from(clip.data as Uint8Array);
  // The game pages may be served from another origin than the API.
  res.set({ "Content-Type": String(clip.type), "Cross-Origin-Resource-Policy": "cross-origin",
    "Cache-Control": "public, max-age=31536000, immutable", "Accept-Ranges": "bytes" });
  // Safari only plays media it can ask for in pieces.
  const range = req.range(data.length);
  if (Array.isArray(range) && range.type === "bytes") {
    const { start, end } = range[0];
    res.status(206).set("Content-Range", `bytes ${start}-${end}/${data.length}`).end(data.subarray(start, end + 1));
    return;
  }
  res.end(data);
});
