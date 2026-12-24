import { Request, Response, Router } from "express";
import { findQuestionById } from "../cache/questionPool";
import { answerDeadlineKey, LEADERBOARD_KEY, redis } from "../cache/redis";
import { requireAuth } from "../middleware";

export const QUESTION_WINDOW_MS = 15_000;
const BASE_POINTS = 100;
const MAX_TIME_BONUS = 50;

export function computeScore(correct: boolean, timeTakenMs: number): number {
  if (!correct) return 0;
  const remainingMs = Math.max(0, Math.min(QUESTION_WINDOW_MS, QUESTION_WINDOW_MS - timeTakenMs));
  const bonus = Math.round((remainingMs / QUESTION_WINDOW_MS) * MAX_TIME_BONUS);
  return BASE_POINTS + bonus;
}

export const answerRouter = Router();

answerRouter.post("/answer", requireAuth, async (req: Request, res: Response) => {
  const { questionId, choice } = req.body ?? {};

  if (typeof questionId !== "string" || questionId.trim().length === 0) {
    res.status(400).json({ error: "questionId must be a non-empty string" });
    return;
  }

  if (typeof choice !== "number" || !Number.isInteger(choice) || choice < 0 || choice > 3) {
    res.status(400).json({ error: "choice must be an integer between 0 and 3" });
    return;
  }

  const question = findQuestionById(questionId);
  if (!question) {
    res.status(404).json({ error: "Question not found" });
    return;
  }

  try {
    const key = answerDeadlineKey(req.user!.sub, questionId);
    const storedDeadline = await redis.get(key);
    if (!storedDeadline) {
      res.status(400).json({ error: "Question expired or already answered" });
      return;
    }

    // Delete immediately so the same question cannot be answered twice.
    await redis.del(key);

    const now = Date.now();
    const deadline = Number(storedDeadline);
    if (Number.isNaN(deadline) || now > deadline) {
      res.status(400).json({ error: "Answer submitted too late" });
      return;
    }

    const correct = question.answerIndex === choice;
    const timeTakenMs = Math.max(0, QUESTION_WINDOW_MS - (deadline - now));
    const points = computeScore(correct, timeTakenMs);

    await redis.zincrby(LEADERBOARD_KEY, points, req.user!.name);

    res.json({ correct, points });
  } catch (err) {
    console.error("Error submitting answer:", err);
    res.status(500).json({ error: "Failed to process answer" });
  }
});
