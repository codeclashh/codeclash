import { RefreshCw, Trophy } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { fetchLeaderboard } from "../api/client";
import { getInitials, usePageTitle } from "../components/ui";
import { Spark } from "../components/Spark";
import type { LeaderboardEntry } from "../types";

export function LeaderboardPage() {
  usePageTitle("Leaderboard");
  const [entries, setEntries] = useState<LeaderboardEntry[]>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [updatedAt, setUpdatedAt] = useState<Date>();

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setEntries(await fetchLeaderboard());
      setUpdatedAt(new Date());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load the leaderboard.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  return <main className="page-main"><div className="page-container quiz-stack">
    <header className="quiz-bar">
      <div>
        <h1 className="page-title">Top players</h1>
        <p className="page-subtitle">Points from solo play, Classic matches and first tries in timed games.
          {updatedAt && " Updated at " + updatedAt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) + "."}</p>
      </div>
      <button type="button" className="btn btn-secondary" disabled={loading} onClick={() => void load()}>
        <RefreshCw size={16} aria-hidden="true" />{loading ? "Loading…" : "Refresh"}</button>
    </header>
    {error && <p className="banner banner-error" role="alert">{error}</p>}
    {!entries && loading && <p className="muted" role="status">Loading the leaderboard…</p>}
    {entries?.length === 0 && <section className="card empty">
      <Trophy size={40} aria-hidden="true" /><h2 className="card-title">No scores yet</h2>
      <p>Play a round to claim first place.</p><Link className="btn btn-primary" to="/play">Play solo</Link>
    </section>}
    {!!entries?.length && <div className="table-card"><table className="lb-table">
      <thead><tr><th scope="col">Rank</th><th scope="col">Player</th><th scope="col" className="score-cell">Score</th></tr></thead>
      <tbody>{entries.map(({ rank, name, score, you, avatar }, i) =>
        <tr key={rank + name + i} className={(you ? "is-you" : "") + (rank > 10 ? " is-below" : "")}>
          <td><span className={"rank-badge" + (rank <= 3 ? " rank-" + rank : "")}>{rank}</span></td>
          <td><div className="player-cell">
            {avatar ? <Spark look={avatar.look} size={32} /> : <span className="avatar" aria-hidden="true">{getInitials(name)}</span>}
            <span className="player-name">{name}{avatar?.title && <small className="player-title">{avatar.title}</small>}</span>{you && <span className="chip chip-accent">You</span>}
          </div></td>
          <td className="score-cell mono">{score.toLocaleString()}</td>
        </tr>)}</tbody>
    </table></div>}
  </div></main>;
}
