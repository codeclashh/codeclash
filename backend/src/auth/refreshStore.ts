import crypto from "node:crypto";
import { redis } from "../cache/redis";
import type { TokenPayload } from "./jwt";

const REFRESH_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days
const REFRESH_TTL_MS = REFRESH_TTL_SECONDS * 1000;
const refreshKey = (tokenId: string) => `refresh:${tokenId}`;
const familyKey = (familyId: string) => `refresh:family:${familyId}`;

interface RefreshRecord {
  user: TokenPayload;
  familyId: string;
  used: boolean;
  expiresAt: number;
}

// Fallback store used only in unit tests when Redis is not running locally.
const memStore = new Map<string, RefreshRecord>();

async function isRedisAvailable(): Promise<boolean> {
  if (redis.status === "ready") return true;
  try {
    if (redis.status === "wait") {
      await redis.connect();
    }
    return (redis.status as string) === "ready";
  } catch {
    if (process.env.NODE_ENV !== "test") {
      throw new Error("Redis unavailable for refresh token store");
    }
    return false;
  }
}

async function deleteFamilyRedis(familyId: string): Promise<void> {
  const fKey = familyKey(familyId);
  const members = await redis.smembers(fKey);
  if (members.length > 0) {
    await redis.del(...members.map(refreshKey));
  }
  await redis.del(fKey);
}

function deleteFamilyMemory(familyId: string): void {
  for (const [key, rec] of memStore.entries()) {
    if (rec.familyId === familyId) {
      memStore.delete(key);
    }
  }
}

export async function issueRefreshToken(
  user: TokenPayload,
  familyId: string = crypto.randomUUID()
): Promise<string> {
  const tokenId = crypto.randomBytes(32).toString("base64url");
  const record: RefreshRecord = {
    user,
    familyId,
    used: false,
    expiresAt: Date.now() + REFRESH_TTL_MS,
  };

  if (await isRedisAvailable()) {
    await redis.set(refreshKey(tokenId), JSON.stringify(record), "EX", REFRESH_TTL_SECONDS);
    await redis.sadd(familyKey(familyId), tokenId);
    await redis.expire(familyKey(familyId), REFRESH_TTL_SECONDS);
    return tokenId;
  }

  memStore.set(tokenId, record);
  return tokenId;
}

export async function rotateRefreshToken(
  tokenId: string
): Promise<{ token: string; user: TokenPayload } | null> {
  if (await isRedisAvailable()) {
    const raw = await redis.get(refreshKey(tokenId));
    if (!raw) return null;

    const record = JSON.parse(raw) as RefreshRecord;
    if (record.used) {
      // Reuse of an already-rotated token: revoke the entire session family.
      await deleteFamilyRedis(record.familyId);
      return null;
    }

    // Mark old token as used (keeping TTL for reuse detection) and issue a new one in the same family.
    const usedRecord: RefreshRecord = { ...record, used: true };
    await redis.set(refreshKey(tokenId), JSON.stringify(usedRecord), "KEEPTTL");
    const nextToken = await issueRefreshToken(record.user, record.familyId);
    return { token: nextToken, user: record.user };
  }

  const record = memStore.get(tokenId);
  if (!record) return null;
  if (record.expiresAt <= Date.now()) {
    memStore.delete(tokenId);
    return null;
  }
  if (record.used) {
    deleteFamilyMemory(record.familyId);
    return null;
  }

  record.used = true;
  const nextToken = await issueRefreshToken(record.user, record.familyId);
  return { token: nextToken, user: record.user };
}

export async function revokeRefreshToken(tokenId: string): Promise<void> {
  if (await isRedisAvailable()) {
    const raw = await redis.get(refreshKey(tokenId));
    if (raw) {
      const record = JSON.parse(raw) as RefreshRecord;
      await deleteFamilyRedis(record.familyId);
    }
    return;
  }

  const record = memStore.get(tokenId);
  if (record) {
    deleteFamilyMemory(record.familyId);
  }
}

export function clearRefreshStore(): void {
  memStore.clear();
}
