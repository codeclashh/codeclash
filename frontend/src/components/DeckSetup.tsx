// Host a match, play a game alone or set homework, from your own deck or a public one.
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, type GameInfo } from "../api/client";
import { plural } from "./ui";

export interface SetupDeck { id: string; title: string; questionCount: number }
const CLASSICS: GameInfo[] = [
  { id: "classic", name: "Classic", unit: "point", group: "Turn by turn", about: "Everyone answers together against a 15-second clock. Fast answers score more." },
  { id: "orbit", name: "Orbit Relay", unit: "star", group: "Turn by turn", about: "Everyone plays at their own pace. Bank two stars per correct answer, or risk them for four." },
];
const TIMES = [3, 5, 10, 15];
export const roomKey = (code: string) => "quiz.room." + code;

export function DeckSetup({ deck, kind, close }: { deck: SetupDeck; kind: "host" | "homework"; close: () => void }) {
  const navigate = useNavigate();
  const homework = kind === "homework";
  const [games, setGames] = useState<GameInfo[]>([]);
  const [game, setGame] = useState(homework ? "quiz" : "sprint");
  const [length, setLength] = useState(deck.questionCount);
  const [minutes, setMinutes] = useState(5);
  const [days, setDays] = useState(14);
  const [powerups, setPowerups] = useState(true);
  const [teams, setTeams] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { api<GameInfo[]>("/games").then(setGames).catch(e => setError(e.message)); }, []);

  const options: GameInfo[] = homework
    ? [{ id: "quiz", name: "Plain quiz", unit: "point", group: "Turn by turn", about: "Each question once, no time limit." }, ...games]
    : [...CLASSICS, ...games];
  const groups = [...new Set(options.map(o => o.group))];
  const chosen = options.find(o => o.id === game);
  const timed = games.some(g => g.id === game);

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError("");
    try { await work(); }
    catch (e) { setError((e as Error).message); setBusy(false); }
  }
  const open = () => run(async () => {
    if (homework) {
      const { code } = await api<{ code: string }>("/rooms/practice", { quizId: deck.id, game, minutes, days });
      navigate("/reports/" + code);
    } else {
      const { code } = await api<{ code: string }>("/rooms", { quizId: deck.id, game, length, minutes, powerups, teams });
      navigate("/host/" + code);
    }
  });
  const solo = () => run(async () => {
    const { code, token } = await api<{ code: string; token: string }>("/rooms/solo", { quizId: deck.id, game, minutes });
    sessionStorage.setItem(roomKey(code), token);
    navigate("/rooms/" + code);
  });

  return <form className="deck-panel" onSubmit={e => { e.preventDefault(); void open(); }}>
    <fieldset className="game-picker"><legend>{homework ? "Set homework: choose a format" : "Choose your game"}</legend>
      {groups.map(group => <div key={group}><h3>{group}</h3><div className="game-chips">
        {options.filter(o => o.group === group).map(o => <label key={o.id}>
          <input type="radio" name={"game-" + deck.id} value={o.id} checked={game === o.id} onChange={() => setGame(o.id)} />
          <span>{o.name}</span></label>)}
      </div></div>)}
    </fieldset>
    {chosen && <p className="game-about" role="status"><strong>{chosen.name}.</strong> {chosen.about}</p>}
    <div className="setup-fields">
      {!homework && <label className="field short-field">Number of questions<input className="input" type="number" required min={1}
        max={deck.questionCount} value={length || ""} onChange={e => setLength(Number(e.target.value))} />
        <small>This deck has {plural(deck.questionCount, "question")}.</small></label>}
      {timed && <div className="field"><label htmlFor={"minutes-" + deck.id}>Match time in minutes</label>
        <div className="time-picks">
          {TIMES.map(t => <button key={t} type="button" className={"btn " + (minutes === t ? "btn-primary" : "btn-secondary")}
            aria-pressed={minutes === t} onClick={() => setMinutes(t)}>{t}</button>)}
          <input id={"minutes-" + deck.id} className="input" type="number" required min={1} max={60} value={minutes || ""}
            onChange={e => setMinutes(Number(e.target.value))} />
        </div><small>Questions repeat, reshuffled, until the time ends.</small></div>}
      {homework && <label className="field short-field">Due in days<input className="input" type="number" required min={1} max={365}
        value={days || ""} onChange={e => setDays(Number(e.target.value))} /></label>}
    </div>
    {!homework && (game === "sprint" || game === "rally") && <label className="check">
      <input type="checkbox" checked={powerups} onChange={e => setPowerups(e.target.checked)} />Power-ups: freeze, steal and shields</label>}
    {!homework && chosen?.teams === "optional" && <label className="check">
      <input type="checkbox" checked={teams} onChange={e => setTeams(e.target.checked)} />Play in two teams</label>}
    {error && <p className="banner banner-error" role="alert">{error}</p>}
    <div className="quiz-actions">
      <button className="btn btn-primary" disabled={busy}>{homework ? "Create assignment" : "Open lobby"}</button>
      {!homework && timed && <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void solo()}>Play it myself</button>}
      <button type="button" className="btn btn-ghost" onClick={close}>Cancel</button>
    </div>
  </form>;
}
