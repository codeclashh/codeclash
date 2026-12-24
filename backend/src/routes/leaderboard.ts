import { Request, Response, Router } from "express";
import { LEADERBOARD_KEY, redis } from "../cache/redis";
import { requireAuth } from "../middleware";

export const leaderboardRouter = Router();

leaderboardRouter.get("/leaderboard", requireAuth, async (_req: Request, res: Response) => {
  try {
    const raw = await redis.zrevrange(LEADERBOARD_KEY, 0, 9, "WITHSCORES");
    const entries: Array<{ name: string; score: number }> = [];
    for (let i = 0; i < raw.length; i += 2) {
      entries.push({
        name: raw[i],
        score: Number(raw[i + 1]),
      });
    }
    res.json(entries);
  } catch (err) {
    console.error("Error fetching leaderboard:", err);
    res.status(500).json({ error: "Failed to fetch leaderboard" });
  }
});
