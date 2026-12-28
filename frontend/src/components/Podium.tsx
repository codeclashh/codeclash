import { Trophy } from "lucide-react";
import type { LiveRoom } from "../api/client";
import { plural } from "./ui";

export function Podium({ room }: { room: LiveRoom }) {
  const unit = room.game === "orbit" ? "star" : "point";
  // Tied players share a rank.
  const ranked = room.players.map(p => ({ ...p, rank: 1 + room.players.filter(o => o.score > p.score).length }));
  const rest = ranked.slice(3);
  const you = (id: string) => id === room.playerId && " (you)";
  return <section className="card quiz-stack">
    <h2 className="card-title">Final standings</h2>
    <ol className="podium">{ranked.slice(0, 3).map(p => <li key={p.id} className={"podium-step place-" + p.rank}>
      {p.rank === 1 && <Trophy size={28} aria-hidden="true" />}
      <strong>{p.nickname}{you(p.id)}</strong>
      <span>{plural(p.score, unit)}</span>
      <b>{p.rank}</b>
    </li>)}</ol>
    {rest.length > 0 && <ul className="podium-rest">{rest.map(p => <li key={p.id}>
      <span>{p.rank}. {p.nickname}{you(p.id)}</span><span>{plural(p.score, unit)}</span>
    </li>)}</ul>}
  </section>;
}
