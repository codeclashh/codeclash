import request from "supertest";
import { expect, it } from "vitest";
import { bearer } from "./helpers";
import { app } from "../src/app";
import { database } from "../src/database";
import { drawFrom, PACKS, weeklyShop } from "../src/data/catalogue";
import { DAILY_TOKENS, earn, wallet } from "../src/wallet";

const api = request(app);
const me = bearer("user");
const get = () => api.get("/api/collection").set("Authorization", me).expect(200);
const post = (path: string, body: object) => api.post("/api/collection/" + path).set("Authorization", me).send(body);

it("caps what a day of play can earn", () => {
  expect(earn("cap-test", DAILY_TOKENS - 5)).toBe(DAILY_TOKENS - 5);
  expect(earn("cap-test", 50)).toBe(5);
  expect(earn("cap-test", 50)).toBe(0);
  expect(wallet("cap-test").tokens).toBe(DAILY_TOKENS);
});

it("draws every pack at every roll and keeps a weekly shop", () => {
  for (const pack of PACKS) for (const roll of [0, 0.5, 0.8, 0.95, 0.999]) expect(drawFrom(pack.id, () => roll).pack).toBe(pack.id);
  expect(weeklyShop(0).items).toHaveLength(7);
  const monday = Date.UTC(2027, 0, 4);
  expect(weeklyShop(monday).endsAt).toBe(monday + 7 * 86_400_000);
  expect(weeklyShop(monday - 1).endsAt).toBe(monday);
});

it("opens packs, sells, buys, builds and wears only what you own", async () => {
  await get();
  await post("packs", { pack: "meadow" }).expect(409);
  database().prepare("UPDATE wallets SET tokens = 1000 WHERE account = 'user-1'").run();
  const opened = (await post("packs", { pack: "meadow" }).expect(200)).body;
  expect(opened.tokens).toBe(980);
  expect(opened.drawn.isNew).toBe(true);
  await post("equip", { look: opened.drawn.look }).expect(200);
  const sold = (await post("sell", { item: opened.drawn.id }).expect(200)).body;
  expect(sold.look).toBe("0-0-0-0");
  await post("sell", { item: opened.drawn.id }).expect(409);
  await post("equip", { look: "5-5-4-6" }).expect(409);
  await post("equip", { title: "Grand Sage" }).expect(409);
  const title = sold.shop.items.find((i: { kind: string }) => i.kind === "title");
  await post("buy", { item: title.id }).expect(200);
  await post("buy", { item: title.id }).expect(409);
  expect((await post("equip", { title: title.name }).expect(200)).body.title).toBe(title.name);
  await post("custom", { shape: 9, color: 0, eyes: 0, hat: 0 }).expect(400);
  expect((await post("custom", { shape: 5, color: 5, eyes: 4, hat: 6 }).expect(200)).body.look).toBe("5-5-4-6");
});
