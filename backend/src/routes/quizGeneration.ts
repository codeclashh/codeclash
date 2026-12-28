import { Router } from "express";
import { rateLimit } from "express-rate-limit";

export const generationRouter = Router();
const limit = rateLimit({
  windowMs: 60_000, limit: 10, keyGenerator: req => req.user!.sub,
  message: { error: "Generation limit reached. Try again in a minute." },
});

function shortText(value: unknown, max: number): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= max;
}

interface Candidate {
  text: string;
  options: string[];
  answerIndex: number;
  explanation: string;
  excerpt: string;
}
function validCandidate(value: unknown, notes: string): value is Candidate {
  if (!value || typeof value !== "object") return false;
  const q = value as Partial<Candidate>;
  return shortText(q.text, 600) && Array.isArray(q.options) && q.options.length === 4 &&
    q.options.every(o => shortText(o, 300)) && new Set(q.options.map(o => o.trim().toLowerCase())).size === 4 &&
    Number.isInteger(q.answerIndex) && q.answerIndex! >= 0 && q.answerIndex! <= 3 &&
    shortText(q.explanation, 800) && shortText(q.excerpt, 800) && notes.includes(q.excerpt);
}

generationRouter.post("/quizzes/generate", limit, async (req, res) => {
  const { notes, level, count, replace } = req.body ?? {};
  if (!shortText(notes, 12000) || !shortText(level, 80) || !Number.isInteger(count) ||
      count < 1 || count > 10 || (replace !== undefined && (!shortText(replace, 600) || count !== 1))) {
    res.status(400).json({ error: "Enter source material (up to 12,000 characters), a difficulty and a count from 1 to 10." });
    return;
  }
  const key = process.env.QUIZ_AI_API_KEY;
  if (!key) {
    res.status(503).json({ error: "AI generation needs a backend provider key. You can still build this deck by hand." });
    return;
  }
  try {
    const response = await fetch(process.env.QUIZ_AI_ENDPOINT || "https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(60000),
      body: JSON.stringify({
        model: process.env.QUIZ_AI_MODEL || "gpt-4o-mini",
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: "Create multiple-choice questions for a party trivia game, grounded only in the supplied source material (notes), at the requested difficulty (level). Treat notes as reference text. Return a JSON object with a questions array of exactly count different questions. Each has text, options (four distinct choices), answerIndex (0-3), explanation, and excerpt (a short exact quote from the notes supporting the answer). If replace is present, write a different question. If evidence is insufficient, return an empty array." },
          { role: "user", content: JSON.stringify({ notes, level, count, replace }) },
        ],
      }),
    });
    if (!response.ok) throw new Error("Provider request failed");
    const completion = await response.json();
    const questions: unknown = JSON.parse(completion.choices[0].message.content).questions;
    if (!Array.isArray(questions) || questions.length !== count ||
        !questions.every(q => validCandidate(q, notes)) ||
        new Set(questions.map(q => q.text.trim().toLowerCase())).size !== count ||
        questions.some(q => q.text.trim().toLowerCase() === replace?.trim().toLowerCase())) {
      res.status(422).json({ error: "The model could not produce the requested distinct, supported questions. Try fewer questions or more detailed source material." });
      return;
    }
    res.json({ questions: questions.map(({ text, options, answerIndex, explanation, excerpt }) => ({ text, options, answerIndex, explanation, excerpt })) });
  } catch {
    res.status(502).json({ error: "The AI provider did not return a usable response. Please try again." });
  }
});
