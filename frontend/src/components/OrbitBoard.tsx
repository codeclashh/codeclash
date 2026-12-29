import { Rocket, Star, Zap } from "lucide-react";
import type { LiveRoom } from "../api/client";
import { QuestionText } from "./QuestionText";
import { AnswerTiles } from "./ui";

export function OrbitBoard({ room, busy, move }: {
  room: LiveRoom; busy: boolean; move: (value: number | "bank" | "charge") => void;
}) {
  const f = room.flight;
  const best = Math.max(1, ...room.players.map(p => p.score));
  return <section className="card quiz-stack">
    <h2 className="card-title with-icon"><Rocket size={24} color="var(--accent)" aria-hidden="true" />Orbit Relay</h2>
    {room.round < 0 && <p>Answer at your own pace. Bank two stars for a correct answer, or charge your next flight for a four-star bonus if you answer correctly.</p>}
    {room.round === 0 && f && (f.pending ? <>
      <p className="banner banner-success" role="status">Correct! Choose your move.</p>
      <div className="orbit-moves">
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => move("bank")}><Star size={20} aria-hidden="true" />Bank 2 stars</button>
        {f.step + 1 < room.total && <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => move("charge")}>
          <Zap size={20} aria-hidden="true" />Risk it: next answer for 4</button>}
      </div>
    </> : f.question ? <>
      {f.lastCorrect === false && <p className="banner banner-error" role="status">Missed that one. Your next flight starts here.</p>}
      <div className="quiz-bar"><strong>Question {f.step + 1} of {room.total}</strong>
        {f.boosted && <span className="chip chip-accent"><Zap size={16} aria-hidden="true" />Worth 4 bonus stars</span>}</div>
      <QuestionText text={f.question.text} options={f.question.options} audio={f.question.audio} />
      <AnswerTiles key={f.step} options={f.question.options} disabled={busy} onPick={move} />
    </> : <p className="banner banner-success" role="status">Flight complete. Watch the fleet finish.</p>)}
    {room.round >= 0 && <div className="fleet"><h3>Fleet positions</h3>
      {room.players.map((p, i) => <div key={p.id} className={"orbit-lane" + (p.id === room.playerId ? " is-you" : "")}>
        <strong>{i + 1}. {p.nickname}{p.id === room.playerId && " (you)"}</strong>
        <span><small>{p.answered}/{room.total} answered</small> <b className="with-icon">{p.score}<Star size={16} fill="currentColor" aria-label="stars" /></b></span>
        <div className="flight-track"><Rocket aria-hidden="true" style={{ left: (p.score / best * 92) + "%" }} /></div>
      </div>)}</div>}
  </section>;
}
