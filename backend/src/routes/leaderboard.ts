import { Router } from "express";
import { readLeaderboard } from "../cache/leaderboard";
import { requireAuth } from "../middleware";

export const leaderboardRouter = Router();

leaderboardRouter.get("/leaderboard", requireAuth, async (req, res) => {
  try {
    res.json(await readLeaderboard(req.user!.sub));
  } catch (err) {
    console.error("Error fetching leaderboard:", err);
    res.status(500).json({ error: "Failed to fetch leaderboard" });
  }
});
