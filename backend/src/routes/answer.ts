import { Request, Response, Router } from "express";
import { findDeckQuestion } from "../cache/deckQuestions";
import { findQuestionById } from "../cache/questionPool";
import { addScore } from "../cache/leaderboard";
import { answerDeadlineKey, redis } from "../cache/redis";
import { requireAuth } from "../middleware";
import { earn } from "../wallet";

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

  // A null choice gives up, e.g. when the timer ran out: it scores nothing and shows the answer.
  const gaveUp = choice === null;
  if (!gaveUp && (typeof choice !== "number" || !Number.isInteger(choice) || choice < 0 || choice > 3)) {
    res.status(400).json({ error: "choice must be an integer between 0 and 3" });
    return;
  }

  try {
    const ownDeck = questionId.startsWith("deck:");
    const question = ownDeck ? findDeckQuestion(questionId, req.user!.sub) : findQuestionById(questionId);
    if (!question) {
      res.status(404).json({ error: "Question not found" });
      return;
    }

    const key = answerDeadlineKey(req.user!.sub, questionId);
    // Reading and deleting in one step means the same question cannot be answered twice.
    const storedDeadline = await redis.getdel(key);
    if (!storedDeadline) {
      res.status(400).json({ error: "Question expired or already answered" });
      return;
    }

    const now = Date.now();
    const deadline = Number(storedDeadline);
    if (!gaveUp && (Number.isNaN(deadline) || now > deadline)) {
      res.status(400).json({ error: "Answer submitted too late" });
      return;
    }

    const correct = !gaveUp && question.answerIndex === choice;
    const timeTakenMs = Math.max(0, QUESTION_WINDOW_MS - (deadline - now));
    const points = computeScore(correct, timeTakenMs);

    // Players know the answers to their own decks, so those stay off the leaderboard.
    if (!gaveUp && !ownDeck) {
      await addScore(req.user!.sub, req.user!.name, points);
      if (correct) earn(req.user!.sub, 1);
    }

    // The deadline key is already gone, so showing the answer cannot earn points.
    res.json({ correct, points, answerIndex: question.answerIndex });
  } catch (err) {
    console.error("Error submitting answer:", err);
    res.status(500).json({ error: "Failed to process answer" });
  }
});
