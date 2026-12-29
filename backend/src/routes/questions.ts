import { Request, Response, Router } from "express";
import { nextDeckQuestion } from "../cache/deckQuestions";
import { addedQuestions, addQuestionToPool, getCachedQuestionPool, removeAddedQuestion, type Question } from "../cache/questionPool";
import {
  ANSWER_DEADLINE_TTL_SECONDS,
  answerDeadlineKey,
  redis,
} from "../cache/redis";
import { requireAuth, requireRole } from "../middleware";
import { QUESTION_WINDOW_MS } from "./answer";

export const questionsRouter = Router();

questionsRouter.get("/questions/next", requireAuth, async (req: Request, res: Response) => {
  try {
    const { deck, after } = req.query;
    let question: Question;
    if (typeof deck === "string") {
      const own = nextDeckQuestion(deck, req.user!.sub, typeof after === "string" ? after : undefined);
      if (!own) {
        res.status(404).json({ error: "Choose one of your published decks." });
        return;
      }
      question = own;
    } else {
      const { pool, cacheStatus } = await getCachedQuestionPool();
      res.setHeader("X-Cache", cacheStatus);

      if (pool.length === 0) {
        res.status(404).json({ error: "No questions available" });
        return;
      }
      // Never the question they just had, if there is another.
      const choices = pool.length > 1 ? pool.filter(q => q.id !== after) : pool;
      question = choices[Math.floor(Math.random() * choices.length)];
    }

    const serverTime = Date.now();
    const deadline = serverTime + QUESTION_WINDOW_MS;

    await redis.set(
      answerDeadlineKey(req.user!.sub, question.id),
      String(deadline),
      "EX",
      ANSWER_DEADLINE_TTL_SECONDS
    );

    res.json({
      id: question.id,
      category: question.category,
      text: question.text,
      options: question.options,
      audio: question.audio,
      deadline,
      serverTime,
    });
  } catch (err) {
    console.error("Error fetching next question:", err);
    res.status(500).json({ error: "Failed to fetch question" });
  }
});

questionsRouter.get("/admin/questions", requireAuth, requireRole("admin"), (_req, res) => {
  res.json(addedQuestions().reverse());
});

questionsRouter.delete("/admin/questions/:id", requireAuth, requireRole("admin"), async (req, res) => {
  try {
    if (await removeAddedQuestion(String(req.params.id))) res.status(204).end();
    else res.status(404).json({ error: "Question not found" });
  } catch (err) {
    console.error("Error deleting question:", err);
    res.status(500).json({ error: "Failed to delete question" });
  }
});

questionsRouter.post(
  "/admin/questions",
  requireAuth,
  requireRole("admin"),
  async (req: Request, res: Response) => {
    const { category, text, options, answerIndex } = req.body ?? {};

    if (typeof text !== "string" || text.trim().length === 0) {
      res.status(400).json({ error: "text must be a non-empty string" });
      return;
    }

    if (
      !Array.isArray(options) ||
      options.length !== 4 ||
      options.some((opt) => typeof opt !== "string" || opt.trim().length === 0)
    ) {
      res.status(400).json({ error: "options must be an array of 4 non-empty strings" });
      return;
    }

    if (
      typeof answerIndex !== "number" ||
      !Number.isInteger(answerIndex) ||
      answerIndex < 0 ||
      answerIndex > 3
    ) {
      res.status(400).json({ error: "answerIndex must be an integer between 0 and 3" });
      return;
    }

    if (category !== undefined && typeof category !== "string") {
      res.status(400).json({ error: "category must be a string" });
      return;
    }

    try {
      const created = await addQuestionToPool({
        category,
        text,
        options,
        answerIndex,
      });
      res.status(201).json(created);
    } catch (err) {
      console.error("Error adding question:", err);
      res.status(500).json({ error: "Failed to create question" });
    }
  }
);
