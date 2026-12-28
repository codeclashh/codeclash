import { QRCodeSVG } from "qrcode.react";
import { OrbitBoard } from "../components/OrbitBoard";
import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ApiError, roomRequest, type LiveRoom } from "../api/client";

const storageKey = (code: string) => "quiz.room." + code;
const message = (e: unknown) => e instanceof Error ? e.message : "Room request failed.";

export function JoinRoom() {
  const [params] = useSearchParams();
  const [code, setCode] = useState(params.get("code") || "");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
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
      {
        const { token } = await roomRequest<{ token: string }>("/" + code + "/join", { nickname: name.trim() });
        sessionStorage.setItem(storageKey(code), token);
      }
      navigate("/rooms/" + code);
    } catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  }
  return <main className="entry-stage"><form className="entry-join quiz-stack" onSubmit={join}>
    <Link to="/login">← Back to Trivia Showdown</Link>
    <h1>Join a live quiz.</h1>
    <p>Enter the six-digit code shown on your teacher’s lobby screen.</p>
    <label className="field">Room code<input className="input" required inputMode="numeric" pattern="[0-9]{6}"
      placeholder="000000" autoComplete="off" value={code} onChange={e => setCode(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))} /></label>
    <label className="field">Nickname<input className="input" required maxLength={32} value={name}
      onChange={e => setName(e.target.value)} /></label>
    {error && <p role="alert">{error}</p>}
    <button className="btn btn-primary" disabled={busy}>Join room</button>
  </form></main>;
}

export function LiveRoomPage({ host }: { host: boolean }) {
  const { code = "" } = useParams();
  return <RoomScreen key={code + host} code={code} host={host} />;
}

function RoomScreen({ code, host }: { code: string; host: boolean }) {
  const [room, setRoom] = useState<LiveRoom>();
  const [error, setError] = useState("");
  const [pollError, setPollError] = useState("");
  const [busy, setBusy] = useState(false);
  const token = host ? undefined : sessionStorage.getItem(storageKey(code)) || undefined;
  const path = "/" + code;
  const joinPath = "/join?code=" + encodeURIComponent(code);
  function apply(next: LiveRoom) {
    setRoom(old => old && (old.round > next.round || old.serverTime > next.serverTime) ? old : { ...next, studentOrigin: next.studentOrigin || old?.studentOrigin });
  }
  useEffect(() => {
    if (!host && !token) return;
    let active = true;
    let timer: number;
    async function poll() {
      try {
        const next = await roomRequest<LiveRoom>(path + (host ? "/host" : "/player"), undefined, token);
        if (!active) return;
        apply(next);
        setPollError("");
        if (next.round >= next.total) return;
      } catch (e) { if (active) setPollError(message(e)); }
      if (active) timer = window.setTimeout(poll, 800);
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
      const round = host ? room.round : room.flight?.step ?? room.round;
      const next = await roomRequest<LiveRoom>(path + (host ? "/advance" : maneuver ? "/maneuver" : "/answer"),
        maneuver ? { round, maneuver: choice } : { round, choice }, token);
      apply(next);
    } catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  }
  const seconds = room ? Math.max(0, Math.ceil((room.deadline - room.serverTime) / 1000)) : 0;
  const finished = room && room.round >= room.total;
  const studentLink = (room?.studentOrigin || window.location.origin) + joinPath;
  return <main className="page-main"><div className="page-container quiz-stack">
    <h1 className="page-title">{room?.title || "Live quiz"}</h1>
    {(error || pollError) && <p className="banner banner-error" role="alert">{error || pollError}</p>}
    {!host && !token ? <Link to={joinPath}>Join this room</Link> : !room && !pollError && <p>Connecting…</p>}
    {room && <>
      <div className="card quiz-bar lobby-code"><strong>Room code {code}</strong>
        {host && room.round < 0 && <><QRCodeSVG value={studentLink} size={132} marginSize={4} title="Scan to join the room" /><a href={studentLink} target="_blank" rel="noreferrer">Join on your device · {studentLink}</a></>}</div>
      {room.game === "orbit" && <OrbitBoard room={room} host={host} busy={busy} move={v => void act(v)} />}
      {(host || room.game !== "orbit" || room.round < 0) && <section className="card quiz-stack">
        {room.round < 0 ? <h2>{host ? "Waiting for players" : "Waiting for the host to start"}</h2> :
          finished ? <h2>Game complete</h2> : room.question && <>
            <div className="quiz-bar"><strong>Question {room.round + 1} of {room.total}</strong>
              <span>{seconds ? seconds + " seconds left" : "Time is up"}</span></div>
            <h2 className="question-text">{room.question.text}</h2>
            <div className="options-grid">{room.question.options.map((option, i) =>
              <button className="option-btn" key={i} disabled={host || busy || !!room.answer || !seconds}
                onClick={() => void act(i)}>{room.answer?.choice === i ? "Your choice · " : ""}{option}</button>)}</div>
            {room.answer && <p role="status">Answer recorded · {room.answer.points} points</p>}
          </>}
        {host && !finished && <button className="btn btn-primary" disabled={busy || !room.players.length} onClick={() => void act()}>
          {room.round < 0 ? "Start game" : room.game === "orbit" || room.round + 1 === room.total ? "Finish game" : "Next question"}</button>}
      </section>}
      {room.game !== "orbit" && <section className="card quiz-stack"><h2>{room.round < 0 ? "Players" : "Room scoreboard"}</h2>
        {!room.players.length && <p>No players yet.</p>}
        <ol>{room.players.map(p => <li key={p.id}>{p.nickname}{room.playerId === p.id && " (you)"} · {p.score} points</li>)}</ol>
      </section>}
      {finished && host && <Link to={"/reports/" + code}>View game report</Link>}
      {finished && <Link to={host ? "/quizzes" : "/join"}>{host ? "My quizzes" : "Join another quiz"}</Link>}
    </>}
  </div></main>;
}
