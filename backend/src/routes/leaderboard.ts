import { Router } from "express";
import { readLeaderboard } from "../cache/leaderboard";
import { requireAuth } from "../middleware";
import { database } from "../database";

export const leaderboardRouter = Router();

leaderboardRouter.get("/leaderboard", requireAuth, async (req, res) => {
  try {
    const rows = await readLeaderboard(req.user!.sub);
    const worn = database().prepare("SELECT avatar, title, banner FROM wallets WHERE account = ?");
    res.json(rows.map(({ account, ...row }) => {
      const w = worn.get(account);
      return { ...row, avatar: w ? { look: w.avatar ?? "0-0-0-0", title: w.title ?? "", banner: w.banner ?? "" } : null };
    }));
  } catch (err) {
    console.error("Error fetching leaderboard:", err);
    res.status(500).json({ error: "Failed to fetch leaderboard" });
  }
});
