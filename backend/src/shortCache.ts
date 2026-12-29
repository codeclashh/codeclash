// A full house asks for the same scoreboard many times a second, so it is worked out twice a second.
const entries = new Map<string, { at: number; value: unknown }>();
const TTL_MS = 500;

export function shortCache<T>(key: string, make: () => T): T {
  const hit = entries.get(key);
  if (hit && Math.abs(Date.now() - hit.at) < TTL_MS) return hit.value as T;
  const value = make();
  if (entries.size > 500) entries.clear();
  entries.set(key, { at: Date.now(), value });
  return value;
}
