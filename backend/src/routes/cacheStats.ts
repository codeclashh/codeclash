import { Request, Response, Router } from "express";
import { getCacheStats } from "../cache/questionPool";
import { requireAuth } from "../middleware";

export const cacheStatsRouter = Router();

cacheStatsRouter.get("/cache-stats", requireAuth, async (_req: Request, res: Response) => {
  try {
    const stats = await getCacheStats();
    res.json(stats);
  } catch (err) {
    console.error("Error fetching cache stats:", err);
    res.status(500).json({ error: "Failed to fetch cache stats" });
  }
});
