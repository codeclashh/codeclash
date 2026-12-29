import { ArrowLeft, ArrowRight, Flame, Users, X } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ApiError, roomRequest, type LiveRoom } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { clock, GameStage, Standings } from "../components/GameStage";
import { OrbitBoard } from "../components/OrbitBoard";
import { Podium } from "../components/Podium";
import { QuestionText } from "../components/QuestionText";
import { PlayerName } from "../components/Spark";
import { AnswerTiles, LETTERS, PlayerShell, plural, usePageTitle } from "../components/ui";

const ROUND_MS = 15_000;
const storageKey = (code: string) => "quiz.room." + code;
const message = (e: unknown) => e instanceof Error ? e.message : "Room request failed.";
const ordinal = (n: number) => n + (n % 100 > 10 && n % 100 < 14 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");

// "You're 2nd, 38 points behind Ana."
function standing(room: LiveRoom) {
  const me = room.players.find(p => p.id === room.playerId);
  if (!me) return "";
  const ahead = room.players.filter(p => p.score > me.score);
  const next = ahead[ahead.length - 1];
  if (next) return "You’re " + ordinal(ahead.length + 1) + ", " + plural(next.score - me.score, "point") + " behind " + next.nickname + ".";
  return room.players.some(p => p.id !== me.id && p.score === me.score) ? "You’re tied for 1st." : "You’re in the lead.";
}

export function JoinRoom() {
  usePageTitle("Join a match");
  const [params] = useSearchParams();
  const [code, setCode] = useState((params.get("code") || "").replace(/[^0-9]/g, "").slice(0, 6));
  const [codeGiven] = useState(code.length === 6);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  const { user } = useAuth();
  async function join(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const previous = sessionStorage.getItem(storageKey(code));
      if (previous) {
        try {
          await roomRequest("/" + code + "/player", undefined, previous);
          navigate("/rooms/" + code);
          return;
        } catch (e) {
          if (!(e instanceof ApiError) || e.status !== 403) throw e;
          sessionStorage.removeItem(storageKey(code));
        }
      }
      const { token } = await roomRequest<{ token: string }>("/" + code + "/join", { nickname: name.trim() });
      sessionStorage.setItem(storageKey(code), token);
      navigate("/rooms/" + code);
    } catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  }
  return <main className="entry-stage"><form className="entry-join" onSubmit={join}>
    <Link className="text-link with-icon" to="/"><ArrowLeft size={18} aria-hidden="true" />Home</Link>
    <h1>Join a match</h1>
    <p>Enter the six-digit code shown on the host’s screen.</p>
    <label className="field">Game code<input className="input code-input" required inputMode="numeric" pattern="[0-9]{6}" autoFocus={!codeGiven}
      title="Six digits" placeholder="000000" autoComplete="off" value={code} onChange={e => setCode(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))} /></label>
    <label className="field">Nickname<input className="input" required maxLength={32} value={name} autoFocus={codeGiven}
      autoComplete="nickname" onChange={e => setName(e.target.value)} /></label>
    {user && <p>Signed in as {user.name}. Your points from Classic matches count on the leaderboard.</p>}
    {error && <p className="banner banner-error" role="alert">{error}</p>}
    <button className="btn btn-primary btn-big" disabled={busy || !name.trim()}>{busy ? "Joining…" : "I’m in"}</button>
  </form></main>;
}

export function LiveRoomPage({ host }: { host: boolean }) {
  const { code = "" } = useParams();
  const screen = <RoomScreen key={code + host} code={code} host={host} />;
  return host ? screen : <PlayerShell>{screen}</PlayerShell>;
}

// Time since the last poll and time left, counted locally between polls.
function useCountdown(room?: LiveRoom & { receivedAt: number }) {
  const [now, setNow] = useState(Date.now());
  const running = !!room && ((!!room.question && !room.reveal) || (!!room.arcade && room.round >= 0 && room.round < room.total));
  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => setNow(Date.now()), 200);
    return () => window.clearInterval(id);
  }, [running]);
  const elapsed = room ? Math.max(0, now - room.receivedAt) : 0;
  return { elapsed, remaining: room ? Math.max(0, room.deadline - room.serverTime - elapsed) : 0 };
}

function RoomScreen({ code, host }: { code: string; host: boolean }) {
  const [room, setRoom] = useState<LiveRoom & { receivedAt: number }>();
  const [error, setError] = useState("");
  const [pollError, setPollError] = useState("");
  const [busy, setBusy] = useState(false);
  const [removed, setRemoved] = useState(false);
  const token = host ? undefined : sessionStorage.getItem(storageKey(code)) || undefined;
  const path = "/" + code;
  const navigate = useNavigate();
  const joinPath = "/join?code=" + encodeURIComponent(code);
  const { elapsed, remaining } = useCountdown(room);
  usePageTitle(room?.title || "Match " + code);
  function apply(next: LiveRoom) {
    setRoom(old => old && (old.round > next.round || old.serverTime > next.serverTime) ? old
      : { ...next, studentOrigin: next.studentOrigin || old?.studentOrigin, receivedAt: Date.now() });
  }
  useEffect(() => {
    if (!host && !token) return;
    let active = true;
    let timer: number;
    async function poll() {
      let delay = 800;
      try {
        const next = await roomRequest<LiveRoom>(path + (host ? "/host" : "/player"), undefined, token);
        if (!active) return;
        apply(next);
        setPollError("");
        // Big matches poll a little less often, and a locked question is fetched as soon as it opens.
        delay = Math.max(800, next.playerCount * 8);
        const opensIn = next.arcade?.turn?.opensIn;
        if (opensIn) delay = Math.min(delay, opensIn + 60);
        if (next.round >= next.total) {
          if (host || next.nextCode || (next.arcade && next.arcade.kind !== "live")) return;
          delay = 2000;
        }
      } catch (e) {
        if (!active) return;
        if (!host && e instanceof ApiError && e.status === 403) {
          sessionStorage.removeItem(storageKey(code));
          setRemoved(true);
          return;
        }
        setPollError(message(e));
        if (e instanceof ApiError && e.status === 404) return;
        delay = 2000;
      }
      if (active) timer = window.setTimeout(poll, delay);
    }
    void poll();
    return () => { active = false; window.clearTimeout(timer); };
  }, [host, path, token]);

  async function act(choice?: number | "bank" | "charge") {
    if (!room) return;
    setBusy(true);
    setError("");
    try {
      const maneuver = typeof choice === "string";
      const round = host ? room.round : room.arcade?.turn?.n ?? room.flight?.step ?? room.round;
      const next = await roomRequest<LiveRoom>(path + (host ? "/advance" : maneuver ? "/maneuver" : "/answer"),
        maneuver ? { round, maneuver: choice } : { round, choice }, token);
      apply(next);
    } catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  }
  async function move(option: string, target?: string) {
    setBusy(true);
    setError("");
    try { apply(await roomRequest<LiveRoom>(path + "/pick", { round: room!.arcade!.turn!.n, option, target }, token)); }
    catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  }
  async function kick(playerId: string) {
    setError("");
    try { apply(await roomRequest<LiveRoom>(path + "/kick", { playerId })); }
    catch (e) { setError(message(e)); }
  }
  async function rematch() {
    setBusy(true);
    setError("");
    try {
      const next = await roomRequest<{ code: string; token?: string }>(path + (host ? "/rematch" : "/rematch/join"), {}, token);
      if (next.token) sessionStorage.setItem(storageKey(next.code), next.token);
      navigate((host ? "/host/" : "/rooms/") + next.code);
    } catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  }

  if (removed) return <main className="page-main"><div className="page-container quiz-stack">
    <h1 className="page-title">You’re no longer in this match</h1>
    <p>The host may have removed you from the lobby.</p>
    <div><Link className="btn btn-primary" to="/join">Join a match</Link></div>
  </div></main>;
  if (!host && !token) return <main className="page-main"><div className="page-container quiz-stack">
    <h1 className="page-title">Match {code}</h1>
    <p>You haven’t joined this match on this device yet.</p>
    <div><Link className="btn btn-primary" to={joinPath}>Join this match</Link></div>
  </div></main>;

  const problem = error || pollError;
  const lobby = !!room && room.round < 0;
  const finished = !!room && room.round >= room.total;
  const arcade = room?.arcade;
  const own = !!arcade && arcade.kind !== "live";
  return <main className="page-main"><div className={"page-container quiz-stack" + (host ? " host-stage" : "")}>
    <header className="quiz-bar">
      <h1 className="page-title">{room?.title || "Match"}</h1>
      {room && !lobby && !finished && code.length === 6 && <span className="chip mono">Code {code}</span>}
      {room && !finished && arcade?.kind === "solo" && <Link className="btn btn-ghost" to="/quizzes">Leave game</Link>}
    </header>
    {problem && <p className="banner banner-error" role="alert">{problem}</p>}
    {!room ? !pollError && <p className="muted" role="status">Connecting…</p>
      : finished ? <>
        <Podium room={room} />
        <div className="quiz-actions">
          {!own && (host || room.nextCode) && <button type="button" className="btn btn-primary btn-big" disabled={busy} onClick={() => void rematch()}>
            {host ? "Rematch" : "Join the rematch"}</button>}
          {host && <Link className="btn btn-secondary" to={"/reports/" + code}>View match recap</Link>}
          {own ? <Link className="btn btn-primary" to={arcade.kind === "solo" ? "/quizzes" : "/"}>{arcade.kind === "solo" ? "My decks" : "Done"}</Link>
            : <Link className="btn btn-secondary" to={host ? "/quizzes" : "/join"}>{host ? "My decks" : "Join another match"}</Link>}
        </div>
        {!own && !host && !room.nextCode && <p className="muted" role="status">If the host starts a rematch, the button to join appears here.</p>}
      </> : lobby ? <>
        {host ? <HostLobby room={room} link={(room.studentOrigin || window.location.origin) + joinPath} busy={busy} start={() => void act()} />
          : <section className="card waiting"><span className="pulse" aria-hidden="true" />
            <div><h2 className="card-title">You’re in!</h2><p>Waiting for the host to start. Keep this page open.</p></div></section>}
        {room.game === "orbit" && <OrbitBoard room={room} busy={busy} move={v => void act(v)} />}
        <PlayerList room={room} kick={host ? id => void kick(id) : undefined} />
      </> : arcade ? host ? <>
        <section className="card host-clock"><span className="muted">{arcade.name} · time left</span>
          <strong className="mono" role="timer">{clock(remaining)}</strong>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void act()}>End match now</button></section>
        <Standings room={room} />
      </> : <>
        <GameStage room={room} elapsed={elapsed} remaining={remaining} busy={busy}
          answer={i => void act(i)} pick={(option, target) => void move(option, target)} />
        {arcade.kind !== "solo" && <Standings room={room} />}
      </> : <>
        {room.game === "orbit" ? <OrbitBoard room={room} busy={busy} move={v => void act(v)} />
          : <Round room={room} remaining={remaining} busy={busy} pick={host ? undefined : i => void act(i)} />}
        {host && <HostAdvance room={room} busy={busy} advance={() => void act()} />}
        {room.game === "classic" && <Scoreboard room={room} />}
      </>}
  </div></main>;
}

function HostLobby({ room, link, busy, start }: { room: LiveRoom; link: string; busy: boolean; start: () => void }) {
  return <section className="card lobby">
    <div className="lobby-code">
      <h2>Join with this game code</h2>
      <strong className="mono" aria-label={"Game code " + [...room.code].join(" ")}>{room.code.slice(0, 3)} {room.code.slice(3)}</strong>
      <a className="text-link" href={link} target="_blank" rel="noreferrer">{link}</a>
      <button type="button" className="btn btn-primary btn-big" disabled={busy || !room.players.length} onClick={start}>
        {room.players.length ? "Start match" : "Waiting for players…"}</button>
      <small>{room.arcade ? room.arcade.name + " · " + room.arcade.duration / 60 + " minutes" : room.game === "orbit" ? "Orbit Relay" : "Classic"} · {plural(room.total, "question")}</small>
      {room.arcade && <small>{room.arcade.about}</small>}
    </div>
    <div className="lobby-qr"><QRCodeSVG value={link} size={220} marginSize={3} title="Scan to join the match" /></div>
  </section>;
}

function PlayerList({ room, kick }: { room: LiveRoom; kick?: (id: string) => void }) {
  return <section className="card quiz-stack">
    <h2 className="card-title with-icon"><Users size={22} aria-hidden="true" />{plural(room.players.length, "player")} in the lobby</h2>
    {!room.players.length && <p className="muted">Names appear here as people join.</p>}
    <ul className="player-chips">{room.players.map(p => <li key={p.id} className={p.id === room.playerId ? "is-you" : undefined}>
      <PlayerName name={p.id === room.playerId ? p.nickname + " (you)" : p.nickname} avatar={p.avatar} />
      {kick && <button type="button" aria-label={"Remove " + p.nickname} title={"Remove " + p.nickname} onClick={() => kick(p.id)}><X size={16} aria-hidden="true" /></button>}
    </li>)}</ul>
  </section>;
}

function Round({ room, remaining, busy, pick }: { room: LiveRoom; remaining: number; busy: boolean; pick?: (i: number) => void }) {
  const { question, reveal, answer } = room;
  if (!question) return null;
  const seconds = Math.ceil(remaining / 1000);
  const won = !!reveal && answer?.choice === reveal.answerIndex;
  const streak = room.players.find(p => p.id === room.playerId)?.streak || 0;
  const answered = room.players.filter(p => p.answered > room.round).length;
  return <section className="card quiz-stack">
    <div className="quiz-bar"><strong>Question {room.round + 1} of {room.total}</strong>
      <span className="timer-text mono" role="timer">{reveal ? (seconds ? "Everyone answered" : "Time is up") : seconds ? plural(seconds, "second") + " left" : "Time is up"}</span></div>
    <div className={"time-bar" + (seconds <= 5 ? " is-low" : "")} aria-hidden="true">
      <span style={{ transform: `scaleX(${reveal ? 0 : Math.min(1, remaining / ROUND_MS)})` }} /></div>
    <QuestionText text={question.text} options={question.options} audio={question.audio} />
    <AnswerTiles options={question.options} picked={answer?.choice} answerIndex={reveal?.answerIndex} counts={reveal?.counts}
      disabled={busy || !!answer || !seconds} onPick={pick} />
    {!pick && !reveal && <p className="muted">{answered} of {room.players.length} answered</p>}
    {pick && !reveal && answer && <p className="muted" role="status">Locked in. The answer shows when the question closes.</p>}
    {pick && reveal && <>
      <p className={"banner " + (won ? "banner-success" : "banner-error")} role="status">
        {won ? "Correct! +" + answer?.points + " points"
          : (answer ? "Not this time." : "No answer this round.") + " The answer was " + LETTERS[reveal.answerIndex] + "."}</p>
      <p className="standing">{streak > 1 && <Streak count={streak} />}{standing(room)}</p>
    </>}
  </section>;
}

function HostAdvance({ room, busy, advance }: { room: LiveRoom; busy: boolean; advance: () => void }) {
  const open = room.game === "classic" && !room.reveal;
  const last = room.game === "orbit" || room.round + 1 === room.total;
  return <div><button type="button" className="btn btn-primary btn-big" disabled={busy || open} onClick={advance}>
    {open ? "Waiting for answers…" : last ? "Finish match" : "Next question"}{!open && <ArrowRight size={20} aria-hidden="true" />}</button></div>;
}

const Streak = ({ count }: { count: number }) =>
  <span className="streak"><Flame size={16} aria-hidden="true" />{count} in a row</span>;

function Scoreboard({ room }: { room: LiveRoom }) {
  return <section className="card quiz-stack"><h2 className="card-title">Scoreboard</h2>
    <ol className="score-list">{room.players.map(p => <li key={p.id} className={p.id === room.playerId ? "is-you" : undefined}>
      <span className="score-name"><PlayerName name={p.id === room.playerId ? p.nickname + " (you)" : p.nickname} avatar={p.avatar} /></span>
      {p.streak > 1 && <Streak count={p.streak} />}
      <b className="mono">{p.score.toLocaleString()}</b>
    </li>)}</ol>
  </section>;
}
