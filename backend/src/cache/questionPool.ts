import { randomUUID } from "node:crypto";
import initialQuestions from "../data/questions.json";
import { database } from "../database";
import {
  CACHE_HITS_KEY,
  CACHE_MISSES_KEY,
  QUESTIONS_POOL_KEY,
  QUESTIONS_POOL_TTL_SECONDS,
  redis,
} from "./redis";

export interface Question {
  id: string;
  category: string;
  text: string;
  options: string[];
  answerIndex: number;
  audio?: string;
}

export interface NewQuestionInput {
  category?: string;
  text: string;
  options: string[];
  answerIndex: number;
}

// Built-in questions come from questions.json; admin additions are stored in the database.
export function addedQuestions(): Question[] {
  return database().prepare("SELECT id, category, text, options, answerIndex FROM solo_questions ORDER BY rowid").all()
    .map((row) => ({
      id: String(row.id), category: String(row.category), text: String(row.text),
      options: JSON.parse(String(row.options)) as string[], answerIndex: Number(row.answerIndex),
    }));
}
const questionBank = (): Question[] => [...initialQuestions, ...addedQuestions()];

export async function getCachedQuestionPool(): Promise<{
  pool: Question[];
  cacheStatus: "HIT" | "MISS";
}> {
  const cached = await redis.get(QUESTIONS_POOL_KEY);
  if (cached) {
    await redis.incr(CACHE_HITS_KEY);
    return {
      pool: JSON.parse(cached) as Question[],
      cacheStatus: "HIT",
    };
  }

  const pool = questionBank();
  await redis.set(
    QUESTIONS_POOL_KEY,
    JSON.stringify(pool),
    "EX",
    QUESTIONS_POOL_TTL_SECONDS
  );
  await redis.incr(CACHE_MISSES_KEY);

  return {
    pool,
    cacheStatus: "MISS",
  };
}

export function findQuestionById(id: string): Question | undefined {
  return questionBank().find((q) => q.id === id);
}

export async function addQuestionToPool(input: NewQuestionInput): Promise<Question> {
  const created: Question = {
    id: `added-${randomUUID()}`,
    category: input.category?.trim() || "General",
    text: input.text.trim(),
    options: input.options.map((opt) => opt.trim()),
    answerIndex: input.answerIndex,
  };

  database().prepare("INSERT INTO solo_questions(id, category, text, options, answerIndex) VALUES (?, ?, ?, ?, ?)")
    .run(created.id, created.category, created.text, JSON.stringify(created.options), created.answerIndex);
  await redis.del(QUESTIONS_POOL_KEY);
  return created;
}

export async function removeAddedQuestion(id: string): Promise<boolean> {
  const { changes } = database().prepare("DELETE FROM solo_questions WHERE id = ?").run(id);
  if (changes) await redis.del(QUESTIONS_POOL_KEY);
  return changes > 0;
}

export async function getCacheStats(): Promise<{ hits: number; misses: number }> {
  const [hits, misses] = await redis.mget(CACHE_HITS_KEY, CACHE_MISSES_KEY);
  return {
    hits: Number(hits ?? 0),
    misses: Number(misses ?? 0),
  };
}
