import { redis, LEADERBOARD_KEY } from "./redis";

const NAMES_KEY = "leaderboard:names";
const TOP = 10;

export interface LeaderboardRow { rank: number; account: string; name: string; score: number; you: boolean }

// Scores belong to accounts, so two players with the same display name never share a row.
export async function addScore(account: string, name: string, points: number): Promise<void> {
  await redis.zincrby(LEADERBOARD_KEY, points, account);
  const firstScore = await redis.hset(NAMES_KEY, account, name);
  if (!firstScore || await redis.hexists(NAMES_KEY, name)) return;
  // Older versions stored scores under the display name. Move that row to the first account to claim it.
  const old = await redis.zscore(LEADERBOARD_KEY, name);
  if (old !== null && await redis.zrem(LEADERBOARD_KEY, name)) {
    await redis.zincrby(LEADERBOARD_KEY, Number(old), account);
  }
}

// The top ten, followed by the player's own row when they rank lower.
export async function readLeaderboard(account: string): Promise<LeaderboardRow[]> {
  const raw = await redis.zrevrange(LEADERBOARD_KEY, 0, TOP - 1, "WITHSCORES");
  const rows = [];
  for (let i = 0; i < raw.length; i += 2) rows.push({ rank: i / 2 + 1, member: raw[i], score: Number(raw[i + 1]) });
  if (!rows.some(row => row.member === account)) {
    const [rank, score] = await Promise.all([redis.zrevrank(LEADERBOARD_KEY, account), redis.zscore(LEADERBOARD_KEY, account)]);
    if (rank !== null && score !== null) rows.push({ rank: rank + 1, member: account, score: Number(score) });
  }
  if (!rows.length) return [];
  const names = await redis.hmget(NAMES_KEY, ...rows.map(row => row.member));
  return rows.map(({ rank, member, score }, i) => ({ rank, account: member, name: names[i] ?? member, score, you: member === account }));
}
