import { Router, type Request, type Response } from "express";
import { database } from "../database";
import { ALL_SPARKS, BANNERS, CUSTOM_PRICE, drawFrom, PACKS, PARTS, SELL_PRICE, STARTERS, TITLES, weeklyShop } from "../data/catalogue";
import { transaction } from "../game/engine";
import { requireAuth } from "../middleware";
import { DAILY_TOKENS, wallet } from "../wallet";

export const collectionRouter = Router();
collectionRouter.use("/collection", requireAuth);

const owned = (account: string) => database().prepare("SELECT item, count FROM inventory WHERE account = ? AND count > 0 ORDER BY rowid DESC")
  .all(account) as unknown as { item: string; count: number }[];
const has = (account: string, item: string) => !!database().prepare("SELECT 1 FROM inventory WHERE account = ? AND item = ? AND count > 0").get(account, item);
const give = (account: string, item: string) => database().prepare(
  "INSERT INTO inventory(account, item, count) VALUES (?, ?, 1) ON CONFLICT(account, item) DO UPDATE SET count = count + 1").run(account, item);
const lookOf = (item: string) => item.startsWith("custom:") ? item.slice(7) : ALL_SPARKS.find(s => s.id === item)?.look;

function spend(account: string, price: number) {
  return !!database().prepare("UPDATE wallets SET tokens = tokens - ? WHERE account = ? AND tokens >= ?").run(price, account, price).changes;
}
function send(req: Request, res: Response, extra: object = {}) {
  const account = req.user!.sub;
  res.json({ ...wallet(account), dailyCap: DAILY_TOKENS, owned: owned(account), sparks: ALL_SPARKS, starters: STARTERS,
    packs: PACKS, shop: weeklyShop(), parts: PARTS, customPrice: CUSTOM_PRICE, sellPrice: SELL_PRICE, ...extra });
}
// Every change pays and delivers together or not at all.
function trade(req: Request, res: Response, work: (account: string) => string | object) {
  const account = req.user!.sub;
  wallet(account);
  const result = transaction(() => work(account));
  if (typeof result === "string") res.status(409).json({ error: result });
  else send(req, res, result);
}

collectionRouter.get("/collection", (req, res) => send(req, res));

collectionRouter.post("/collection/packs", (req, res) => {
  const pack = PACKS.find(p => p.id === req.body?.pack);
  if (!pack) { res.status(400).json({ error: "Choose a pack." }); return; }
  trade(req, res, account => {
    if (!spend(account, pack.price)) return "You need " + pack.price + " tokens for this pack.";
    const spark = drawFrom(pack.id);
    const isNew = !has(account, spark.id);
    give(account, spark.id);
    return { drawn: { ...spark, isNew } };
  });
});

collectionRouter.post("/collection/buy", (req, res) => {
  const item = weeklyShop().items.find(i => i.id === req.body?.item);
  if (!item) { res.status(404).json({ error: "That is not in this week’s shop." }); return; }
  trade(req, res, account => {
    if (has(account, item.id)) return "You already own it.";
    if (!spend(account, item.price)) return "You need " + item.price + " tokens for this.";
    give(account, item.id);
    return {};
  });
});

collectionRouter.post("/collection/sell", (req, res) => {
  const spark = ALL_SPARKS.find(s => s.id === req.body?.item);
  const custom = typeof req.body?.item === "string" && req.body.item.startsWith("custom:");
  if (!spark && !custom) { res.status(400).json({ error: "Only characters can be sold." }); return; }
  const item: string = req.body.item;
  trade(req, res, account => {
    const sold = database().prepare("UPDATE inventory SET count = count - 1 WHERE account = ? AND item = ? AND count > 0").run(account, item);
    if (!sold.changes) return "You don’t own that character.";
    database().prepare("UPDATE wallets SET tokens = tokens + ? WHERE account = ?").run(SELL_PRICE[spark?.rarity ?? "rare"], account);
    // Selling the last copy of the character you wear puts the first free one back on.
    if (!has(account, item)) database().prepare("UPDATE wallets SET avatar = NULL WHERE account = ? AND avatar = ?").run(account, lookOf(item)!);
    return {};
  });
});

collectionRouter.post("/collection/custom", (req, res) => {
  const parts = Object.entries(PARTS).map(([name, count]) => {
    const value = req.body?.[name];
    return Number.isInteger(value) && value >= 0 && value < count ? value as number : -1;
  });
  if (parts.includes(-1)) { res.status(400).json({ error: "Choose a shape, colour, eyes and hat." }); return; }
  const item = "custom:" + parts.join("-");
  trade(req, res, account => {
    if (has(account, item)) return "You already made that one.";
    if (!spend(account, CUSTOM_PRICE)) return "You need " + CUSTOM_PRICE + " tokens to make a character.";
    give(account, item);
    database().prepare("UPDATE wallets SET avatar = ? WHERE account = ?").run(parts.join("-"), account);
    return {};
  });
});

collectionRouter.post("/collection/equip", (req, res) => {
  const { look, title, banner } = req.body ?? {};
  trade(req, res, account => {
    const set = (column: "avatar" | "title" | "banner", value: string | null) =>
      database().prepare(`UPDATE wallets SET ${column} = ? WHERE account = ?`).run(value, account);
    if (look !== undefined) {
      if (!STARTERS.includes(look) && !owned(account).some(o => lookOf(o.item) === look)) return "You don’t own that character.";
      set("avatar", look);
    }
    for (const [column, value, prefix, list] of [["title", title, "title:", TITLES], ["banner", banner, "banner:", BANNERS]] as const) {
      if (value === undefined) continue;
      if (value !== "" && !(list.includes(value) && has(account, prefix + value))) return "You don’t own that " + column + ".";
      set(column, value || null);
    }
    return {};
  });
});
