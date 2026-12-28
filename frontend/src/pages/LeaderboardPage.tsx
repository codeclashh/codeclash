import { Award, RefreshCw, Trophy } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { ApiError, fetchLeaderboard } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import type { LeaderboardEntry } from "../types";

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatUtcTimestamp(date: Date): string {
  return `${date.toISOString().slice(11, 19)} UTC`;
}

export function LeaderboardPage() {
  const { user } = useAuth();
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);

  const loadLeaderboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchLeaderboard();
      setEntries(data);
      setUpdatedAt(new Date());
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to load leaderboard."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLeaderboard();
  }, [loadLeaderboard]);

  return (
    <main className="page-main">
      <div className="page-container">
        <div className="section-header">
          <div>
            <h1 className="page-title">Top Players</h1>
            <p className="page-subtitle">
              {updatedAt
                ? `Last updated: ${formatUtcTimestamp(updatedAt)}`
                : "Fetching rankings…"}
              {" · Solo play and Classic matches"}
            </p>
          </div>

          <button
            type="button"
            className="btn btn-secondary"
            disabled={loading}
            onClick={() => void loadLeaderboard()}
          >
            <RefreshCw size={16} color="var(--accent)" aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>

        {error && (
          <div className="banner banner-error" style={{ marginBottom: 16 }} role="alert">
            <span>{error}</span>
          </div>
        )}

        <div className="table-card">
          <div className="table-scroll">
            <table className="lb-table">
              <thead>
                <tr>
                  <th scope="col" style={{ width: 132 }}>Rank</th>
                  <th scope="col">Player</th>
                  <th scope="col" style={{ textAlign: "right" }}>Score</th>
                </tr>
              </thead>
              <tbody>
                {loading && entries.length === 0 ? (
                  <tr>
                    <td colSpan={3} style={{ textAlign: "center", color: "var(--on-surface-muted)", padding: 40 }}>
                      Loading leaderboard...
                    </td>
                  </tr>
                ) : entries.length === 0 ? (
                  <tr>
                    <td colSpan={3} style={{ textAlign: "center", color: "var(--on-surface-muted)", padding: 40 }}>
                      No scores yet. Play a round to claim #1!
                    </td>
                  </tr>
                ) : (
                  entries.map((entry, idx) => {
                    const rank = idx + 1;
                    const isYou = Boolean(user && entry.name === user.name);
                    const scoreClass = isYou
                      ? "score-you"
                      : rank === 1
                        ? "score-1"
                        : rank === 3
                          ? "score-3"
                          : "";

                    return (
                      <tr
                        key={`${entry.name}-${idx}`}
                        className={isYou ? "is-you" : undefined}
                      >
                        <td>
                          {rank === 1 ? (
                            <span className="rank-pill rank-1">
                              <Trophy size={14} aria-hidden="true" />
                              #1
                            </span>
                          ) : rank === 2 ? (
                            <span className="rank-pill rank-2">
                              <Award size={14} aria-hidden="true" />
                              #2
                            </span>
                          ) : rank === 3 ? (
                            <span className="rank-pill rank-3">
                              <Award size={14} aria-hidden="true" />
                              #3
                            </span>
                          ) : (
                            <span className="rank-plain">#{rank}</span>
                          )}
                        </td>
                        <td>
                          <div className="player-cell">
                            <span
                              className={`avatar${rank > 3 && !isYou ? " avatar-neutral" : ""}`}
                              aria-hidden="true"
                            >
                              {getInitials(entry.name)}
                            </span>
                            <span>{entry.name}</span>
                            {isYou && <span className="chip chip-accent">You</span>}
                          </div>
                        </td>
                        <td className={`score-cell ${scoreClass}`}>
                          {entry.score.toLocaleString()}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </main>
  );
}
