import Redis from "ioredis";

export const QUESTIONS_POOL_KEY = "questions:pool";
export const QUESTIONS_POOL_TTL_SECONDS = 60;
export const CACHE_HITS_KEY = "cache:hits";
export const CACHE_MISSES_KEY = "cache:misses";
export const LEADERBOARD_KEY = "leaderboard";
export const ANSWER_DEADLINE_TTL_SECONDS = 30;

export const answerDeadlineKey = (userId: string, questionId: string): string =>
  `ans:${userId}:${questionId}`;

const redisUrl = process.env.REDIS_URL || "redis://localhost:6379";

export const redis = new Redis(redisUrl, {
  lazyConnect: true,
});

redis.on("error", (err) => {
  if (process.env.NODE_ENV !== "test") {
    console.error("Redis error:", err.message);
  }
});
