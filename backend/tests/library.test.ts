import request from "supertest";
import { expect, it } from "vitest";
import { bearer } from "./helpers";
import { app } from "../src/app";

const api = request(app);
const owner = bearer("user");
const other = bearer("admin");
const question = (text: string) => ({ text, options: ["A", "B", "C", "D"], answerIndex: 0 });
const save = (auth: string, body: object) => api.post("/api/quizzes").set("Authorization", auth).send(body);
const get = (auth: string, path: string) => api.get(path).set("Authorization", auth);
const post = (auth: string, path: string, body: object = {}) => api.post(path).set("Authorization", auth).send(body);

it("shares public decks: search, favorite, copy, report and hide", async () => {
  const starters = (await get(owner, "/api/library").expect(200)).body;
  expect(starters.filter((d: { starter: boolean }) => d.starter)).toHaveLength(6);
  const { id } = (await save(owner, { title: "Volcano facts", status: "published", questions: [question("Lava?")] }).expect(201)).body;
  const found = async (q: string, auth = other) => (await get(auth, "/api/library?q=" + encodeURIComponent(q)).expect(200)).body;
  expect(await found("volcano")).toEqual([]);
  await get(other, "/api/library/" + id).expect(404);
  await api.put("/api/quizzes/" + id).set("Authorization", owner)
    .send({ title: "Volcano facts", status: "published", visibility: "public", questions: [question("Lava?")], revision: 1 }).expect(200);
  expect(await found("volcano")).toMatchObject([{ id, author: "tester", own: false, favorite: false }]);
  expect(await found("100%")).toEqual([]);
  expect(await found("answerIndex")).toEqual([]);
  expect(await found("lava")).toHaveLength(1);
  await post(other, `/api/library/${id}/favorite`, { favorite: true }).expect(204);
  expect((await get(other, "/api/library?favorites=1").expect(200)).body).toMatchObject([{ id, favorite: true }]);
  await post(other, "/api/rooms", { quizId: id }).expect(201);
  const copy = (await post(other, `/api/quizzes/${id}/copy`).expect(201)).body.id;
  expect((await get(other, "/api/quizzes/" + copy).expect(200)).body).toMatchObject({ visibility: "private", title: "Volcano facts" });
  await post(other, `/api/library/${id}/report`, { reason: "Wrong answer" }).expect(204);
  await get(owner, "/api/admin/reports").expect(403);
  expect((await get(other, "/api/admin/reports").expect(200)).body).toMatchObject([{ id, count: 1, reasons: ["Wrong answer"] }]);
  await post(other, "/api/admin/reports/" + id, { action: "hide" }).expect(204);
  expect(await found("volcano")).toEqual([]);
  await post(other, "/api/rooms", { quizId: id }).expect(404);
});

it("files decks into folders and merges them", async () => {
  const make = async (title: string) => (await save(owner, { title, folder: "Term 1", questions: [question(title)] }).expect(201)).body.id;
  const ids = [await make("One"), await make("Two")];
  await post(owner, `/api/quizzes/${ids[0]}/folder`, { folder: "Term 2" }).expect(204);
  await post(other, `/api/quizzes/${ids[0]}/folder`, { folder: "Mine" }).expect(404);
  await post(other, "/api/quizzes/merge", { ids, title: "Both" }).expect(404);
  const merged = (await post(owner, "/api/quizzes/merge", { ids, title: "Both" }).expect(201)).body.id;
  expect((await get(owner, "/api/quizzes/" + merged).expect(200)).body.questions.map((q: { text: string }) => q.text)).toEqual(["One", "Two"]);
  const list = (await get(owner, "/api/quizzes").expect(200)).body;
  expect(list.find((d: { id: string }) => d.id === ids[0]).folder).toBe("Term 2");
});

it("stores audio clips and only lets their owner attach them", async () => {
  const clip = Buffer.from("ID3 not really audio, but enough bytes to slice");
  const { id } = (await api.post("/api/media").set("Authorization", owner).set("Content-Type", "audio/mpeg").send(clip).expect(201)).body;
  await api.post("/api/media").set("Authorization", owner).set("Content-Type", "text/html").send("<p>").expect(400);
  await api.post("/api/media").set("Authorization", owner).set("Content-Type", "audio/mpeg").send(Buffer.alloc(1_100_000)).expect(413);
  const whole = await api.get("/api/media/" + id).expect(200);
  expect(whole.headers["cross-origin-resource-policy"]).toBe("cross-origin");
  const part = await api.get("/api/media/" + id).set("Range", "bytes=0-2").expect(206);
  expect(part.headers["content-range"]).toBe(`bytes 0-2/${clip.length}`);
  const withAudio = { title: "Listen", questions: [{ ...question("Name the sound"), audio: id }] };
  await save(other, withAudio).expect(400);
  await save(owner, withAudio).expect(201);
});
