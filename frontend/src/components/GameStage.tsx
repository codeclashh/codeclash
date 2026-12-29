// The screen for every timed game: the server says what to show, and this draws it.
import { Snowflake, Timer } from "lucide-react";
import { useEffect, useState } from "react";
import type { LiveRoom, MoveOption } from "../api/client";
import { QuestionText } from "./QuestionText";
import { PlayerName } from "./Spark";
import { AnswerTiles, LETTERS, plural } from "./ui";

const QUESTION_MS = 15_000;
export const clock = (ms: number) => {
  const seconds = Math.ceil(Math.max(0, ms) / 1000);
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
};
const amount = (score: number, unit: string) => plural(score, unit, /(s|dust|candy|ore|honey)$/.test(unit) ? unit : unit + "s");

export function Standings({ room }: { room: LiveRoom }) {
  const arcade = room.arcade!;
  const best = Math.max(1, ...room.players.map(p => p.score));
  const hidden = room.playerCount - room.players.length;
  return <section className="card quiz-stack">
    <h2 className="card-title">Standings</h2>
    {arcade.teams && <div className="team-scores">{arcade.teams.map(team =>
      <div key={team.name}><span>Team {team.name}</span><b className="mono">{team.score.toLocaleString()}</b></div>)}</div>}
    <ol className="race-list">{room.players.map((p, i) => <li key={p.id} className={p.id === room.playerId ? "is-you" : undefined}>
      <span className="race-rank mono">{p.id === room.playerId && arcade.rank ? arcade.rank : i + 1}</span>
      <PlayerName name={p.id === room.playerId ? p.nickname + " (you)" : p.nickname} avatar={p.avatar} />
      <b className="mono">{p.score.toLocaleString()}</b>
      <span className="race-bar" aria-hidden="true"><span style={{ width: p.score / best * 100 + "%" }} /></span>
    </li>)}</ol>
    {hidden > 0 && <p className="muted">And {plural(hidden, "more player")}.</p>}
  </section>;
}

export function GameStage({ room, elapsed, remaining, busy, answer, pick }: {
  room: LiveRoom; elapsed: number; remaining: number; busy: boolean;
  answer: (choice: number) => void; pick: (option: string, target?: string) => void;
}) {
  const arcade = room.arcade!;
  const turn = arcade.turn;
  const [aiming, setAiming] = useState<MoveOption>();
  useEffect(() => setAiming(undefined), [turn?.n, turn?.pick?.prompt]);
  if (!turn) return <p className="muted" role="status">Getting your game ready…</p>;

  const frozen = turn.frozenMs - elapsed;
  const me = room.players.find(p => p.id === room.playerId);
  const choose = (option: MoveOption) => option.target ? setAiming(option) : pick(option.id);
  const onBoard = turn.pick?.options.filter(o => o.cell !== undefined) ?? [];
  const buttons = turn.pick?.options.filter(o => o.cell === undefined) ?? [];
  const questionLeft = turn.closesIn === null ? null : Math.max(0, turn.closesIn - elapsed);
  const { reveal } = turn;

  return <div className={"quiz-stack game-stage" + (turn.fogMs > elapsed ? " is-foggy" : "") + (turn.shrinkMs > elapsed ? " is-shrunk" : "")}>
    <div className="game-bar">
      <strong>{arcade.name}</strong>
      <span className="chip mono" role="timer" aria-label="Time left in the match"><Timer size={16} aria-hidden="true" />{clock(remaining)}</span>
      <span className="chip chip-accent">{amount(me?.score ?? 0, arcade.unit)}</span>
      {arcade.kind === "live" && arcade.rank && <span className="chip">Rank {arcade.rank} of {room.playerCount}</span>}
      {turn.streak > 1 && <span className="chip">{turn.streak} in a row</span>}
    </div>
    {turn.stats.length > 0 && <dl className="game-stats">{turn.stats.map(s => <div key={s.label}><dt>{s.label}</dt><dd>{s.value}</dd></div>)}</dl>}
    {turn.feed[0] && <p className="feed" role="status">{turn.feed[0]}</p>}

    {frozen > 0 ? <section className="card frozen" role="status"><Snowflake size={40} aria-hidden="true" />
      <h2 className="card-title">You’re frozen</h2><p>Back in {Math.ceil(frozen / 1000)} seconds.</p></section> : <>
      {turn.message && <p className={"banner " + (reveal && !reveal.correct ? "banner-error" : "banner-success")} role="status">{turn.message}</p>}

      {turn.board && <div className="board" style={{ gridTemplateColumns: `repeat(${turn.board.cols}, minmax(0, 1fr))` }}>
        {turn.board.cells.map((cell, i) => {
          const option = onBoard.find(o => o.cell === i);
          const className = "board-cell" + (cell.tone ? " is-" + cell.tone : "");
          return option ? <button key={i} type="button" className={className + (option.disabled ? "" : " is-open")} disabled={busy || option.disabled}
              aria-label={option.label} title={option.label} onClick={() => choose(option)}>{cell.face}</button>
            : <span key={i} className={className} role="img" aria-label={cell.label}>{cell.face}</span>;
        })}
      </div>}

      {turn.pick && <section className="card quiz-stack">
        <h2 className="card-title">{aiming ? aiming.label + ": choose a rival" : turn.pick.prompt}</h2>
        {aiming ? <div className="move-grid">
          {turn.rivals.map(r => <button key={r.id} type="button" className="move" disabled={busy} onClick={() => pick(aiming.id, r.id)}>
            <strong>{r.nickname}</strong><small>{amount(r.score, arcade.unit)}</small></button>)}
          <button type="button" className="btn btn-ghost" onClick={() => setAiming(undefined)}>Back</button>
        </div> : <div className="move-grid" style={turn.pick.cols && !turn.pick.options.some(o => o.hint)
          ? { gridTemplateColumns: `repeat(${Math.min(turn.pick.cols, 5)}, minmax(0, 1fr))` } : undefined}>
          {buttons.map(o => <button key={o.id} type="button" className="move" disabled={busy || o.disabled || (o.target && !turn.rivals.length)}
            onClick={() => choose(o)}><strong>{o.label}</strong>{o.hint && <small>{o.hint}</small>}</button>)}
        </div>}
      </section>}

      {reveal ? <section className="card quiz-stack">
        <h2 className="question-text">{reveal.text}</h2>
        <AnswerTiles options={reveal.options} picked={reveal.picked} answerIndex={reveal.answerIndex} />
        <p className={"banner " + (reveal.correct ? "banner-success" : "banner-error")} role="status">
          {reveal.correct ? "Correct!" : (reveal.picked === null ? "Too slow." : "Not this time.") + " The answer was " + LETTERS[reveal.answerIndex] + "."}</p>
      </section> : turn.question && !turn.pick ? <section className="card quiz-stack">
        {questionLeft !== null && <div className={"time-bar" + (questionLeft <= 5000 ? " is-low" : "")} role="timer"
          aria-label={Math.ceil(questionLeft / 1000) + " seconds for this question"}>
          <span style={{ transform: `scaleX(${Math.min(1, questionLeft / QUESTION_MS)})` }} /></div>}
        <QuestionText text={turn.question.text} options={turn.question.options} audio={turn.question.audio} />
        <AnswerTiles key={turn.n} options={turn.question.options} disabled={busy} onPick={answer} />
      </section> : !turn.pick && <p className="muted" role="status">Next question coming…</p>}
    </>}
  </div>;
}
