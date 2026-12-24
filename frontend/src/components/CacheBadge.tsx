import { useCache } from "./CacheContext";

export function CacheBadge() {
  const { lastStatus, stats } = useCache();
  const variantClass =
    lastStatus === "HIT" ? "hit" : lastStatus === "MISS" ? "miss" : "";

  return (
    <span
      className={`cache-badge ${variantClass}`}
      title="Redis cache status from last /api/questions/next request and cumulative counters"
    >
      <span>Cache: {lastStatus ?? "—"}</span>
      <span className="cache-counts">
        H:{stats.hits} M:{stats.misses}
      </span>
    </span>
  );
}
