import initialQuestions from "../data/questions.json";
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
}

export interface NewQuestionInput {
  category?: string;
  text: string;
  options: string[];
  answerIndex: number;
}

// Keep a runtime copy so admin additions during tests do not mutate questions.json on disk.
const questionBank: Question[] = initialQuestions.map((q) => ({
  ...q,
  options: [...q.options],
}));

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

  await redis.set(
    QUESTIONS_POOL_KEY,
    JSON.stringify(questionBank),
    "EX",
    QUESTIONS_POOL_TTL_SECONDS
  );
  await redis.incr(CACHE_MISSES_KEY);

  return {
    pool: questionBank,
    cacheStatus: "MISS",
  };
}

export function findQuestionById(id: string): Question | undefined {
  return questionBank.find((q) => q.id === id);
}

export async function addQuestionToPool(input: NewQuestionInput): Promise<Question> {
  const created: Question = {
    id: `q${questionBank.length + 1}`,
    category: input.category?.trim() || "General",
    text: input.text.trim(),
    options: input.options.map((opt) => opt.trim()),
    answerIndex: input.answerIndex,
  };

  questionBank.push(created);
  await redis.del(QUESTIONS_POOL_KEY);
  return created;
}

export async function getCacheStats(): Promise<{ hits: number; misses: number }> {
  const [hits, misses] = await redis.mget(CACHE_HITS_KEY, CACHE_MISSES_KEY);
  return {
    hits: Number(hits ?? 0),
    misses: Number(misses ?? 0),
  };
}
