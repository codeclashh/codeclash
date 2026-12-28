import { Rocket, Star, Radio, Flag } from "lucide-react";
import type { LiveRoom } from "../api/client";

export function OrbitBoard({ room, host, busy, move }: {
  room: LiveRoom; host: boolean; busy: boolean; move: (value: number | "bank" | "charge") => void;
}) {
  const f = room.flight;
  const done = room.round >= room.total;
  const best = Math.max(1, ...room.players.map(p => p.score));
  return <section className="orbit-board">
    <header><Rocket size={28}/><h2>Orbit Relay</h2></header>
    {room.round < 0 && <p>Answer at your own pace. Bank two stars for a correct answer, or charge your next flight for a four-star bonus if you answer correctly.</p>}
    {done && <h3><Flag/> Mission complete</h3>}
    {room.round === 0 && f && <div className="flight-console">
      {f.pending ? <>
        <h3>Flight cleared. Choose your move.</h3>
        <button disabled={busy} onClick={() => move("bank")}><Star/> Bank 2 stars</button>
        {f.step + 1 < room.total && <button disabled={busy} onClick={() => move("charge")}><Radio/> Charge next answer for 4</button>}
      </> : f.question ? <>
        <p>Waypoint {f.step + 1} / {room.total}{f.boosted && " · Bonus charge active"}</p>
        {f.lastCorrect === false && <p>Missed that waypoint. Your next flight starts here.</p>}
        <h3>{f.question.text}</h3><div className="options-grid">{f.question.options.map((o, i) =>
          <button key={i} disabled={busy} onClick={() => move(i)}>{o}</button>)}</div>
      </> : <h3>Flight complete. Watch the fleet finish.</h3>}
    </div>}
    {(host || done || room.round >= 0) && <div className="fleet"><h3>{done ? "Final standings" : "Fleet positions"}</h3>
      {room.players.map((p, i) => <div key={p.id} className="orbit-lane">
        <strong>{i + 1}. {p.nickname}{p.id === room.playerId && " (you)"}</strong><span>{room.round >= 0 && <small>{p.answered}/{room.total} answered · </small>}{p.score} ★</span>
        <div className="flight-track"><Rocket aria-hidden="true" style={{ left: (p.score / best * 92) + "%" }}/></div>
      </div>)}</div>}
  </section>;
}
