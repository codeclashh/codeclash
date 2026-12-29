import { Trophy } from "lucide-react";
import type { LiveRoom } from "../api/client";
import { Spark } from "./Spark";
import { plural } from "./ui";

export function Podium({ room }: { room: LiveRoom }) {
  const unit = room.arcade?.unit ?? (room.game === "orbit" ? "star" : "point");
  // Tied players share a rank. In a big timed match a player only has the leaders, so their rank comes from the server.
  const ranked = room.players.map(p => ({ ...p, rank: p.id === room.playerId && room.arcade?.rank && room.arcade.rank > 10
    ? room.arcade.rank : 1 + room.players.filter(o => o.score > p.score).length }));
  const teams = room.arcade?.teams;
  const winner = teams && teams[0].score !== teams[1].score ? teams[teams[0].score > teams[1].score ? 0 : 1].name : null;
  const rest = ranked.slice(3);
  const you = (id: string) => id === room.playerId && " (you)";
  return <section className="card quiz-stack">
    <h2 className="card-title">Final standings</h2>
    {teams && <p className="banner banner-success">{winner ? "Team " + winner + " wins!" : "The teams tied."} {teams.map(t => t.name + " " + t.score.toLocaleString()).join(" · ")}</p>}
    <ol className="podium">{ranked.slice(0, 3).map(p => <li key={p.id} className={"podium-step place-" + p.rank}>
      {p.rank === 1 && <Trophy size={28} aria-hidden="true" />}
      <Spark look={p.avatar?.look} size={48} />
      <strong>{p.nickname}{you(p.id)}</strong>
      <span>{plural(p.score, unit)}</span>
      <b>{p.rank}</b>
    </li>)}</ol>
    {rest.length > 0 && <ul className="podium-rest">{rest.map(p => <li key={p.id}>
      <span>{p.rank}. {p.nickname}{you(p.id)}</span><span>{plural(p.score, unit)}</span>
    </li>)}</ul>}
  </section>;
}
