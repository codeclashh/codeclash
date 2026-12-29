import { database } from "./database";
import { STARTERS } from "./data/catalogue";

export const DAILY_TOKENS = 300;
const today = () => new Date().toISOString().slice(0, 10);

export function wallet(account: string) {
  database().prepare("INSERT OR IGNORE INTO wallets(account) VALUES (?)").run(account);
  const row = database().prepare("SELECT * FROM wallets WHERE account = ?").get(account)!;
  return {
    tokens: Number(row.tokens), look: row.avatar ? String(row.avatar) : STARTERS[0],
    title: row.title ? String(row.title) : "", banner: row.banner ? String(row.banner) : "",
    earnedToday: row.day === today() ? Number(row.earned) : 0,
  };
}

// Tokens come only from playing, and only so many a day.
export function earn(account: string, amount: number) {
  const given = Math.max(0, Math.min(Math.round(amount), DAILY_TOKENS - wallet(account).earnedToday));
  if (given) {
    database().prepare("UPDATE wallets SET tokens = tokens + ?, earned = CASE WHEN day = ? THEN earned ELSE 0 END + ?, day = ? WHERE account = ?")
      .run(given, today(), given, today(), account);
  }
  return given;
}

// What other players see next to a name. Guests get one of the free characters.
export function avatarFor(account: string | null, seed: number) {
  if (!account) return { look: STARTERS[seed % STARTERS.length], title: "", banner: "" };
  const { look, title, banner } = wallet(account);
  return { look, title, banner };
}
