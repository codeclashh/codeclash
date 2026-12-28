import { Check, X } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { OrbitBoard } from "../components/OrbitBoard";
import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ApiError, roomRequest, type LiveRoom } from "../api/client";

const LETTERS = ["A", "B", "C", "D"];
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
    <Link to="/">← Home</Link>
    <h1>Join a match.</h1>
    <p>Enter the six-digit code shown on the host’s screen.</p>
    <label className="field">Game code<input className="input" required inputMode="numeric" pattern="[0-9]{6}"
      placeholder="000000" autoComplete="off" value={code} onChange={e => setCode(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))} /></label>
    <label className="field">Nickname<input className="input" required maxLength={32} value={name}
      onChange={e => setName(e.target.value)} /></label>
    {error && <p role="alert">{error}</p>}
    <button className="btn btn-primary" disabled={busy}>Join match</button>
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
  const reveal = room?.reveal;
  const questionOpen = !!room && room.game === "classic" && room.round >= 0 && !finished && !reveal;
  const won = !!reveal && room?.answer?.choice === reveal.answerIndex;
  const studentLink = (room?.studentOrigin || window.location.origin) + joinPath;
  return <main className="page-main"><div className="page-container quiz-stack">
    <h1 className="page-title">{room?.title || "Match"}</h1>
    {(error || pollError) && <p className="banner banner-error" role="alert">{error || pollError}</p>}
    {!host && !token ? <Link to={joinPath}>Join this match</Link> : !room && !pollError && <p>Connecting…</p>}
    {room && <>
      <div className="card quiz-bar lobby-code"><strong>Game code {code}</strong>
        {host && room.round < 0 && <><QRCodeSVG value={studentLink} size={132} marginSize={4} title="Scan to join the match" /><a href={studentLink} target="_blank" rel="noreferrer">Join on your device · {studentLink}</a></>}</div>
      {room.game === "orbit" && <OrbitBoard room={room} host={host} busy={busy} move={v => void act(v)} />}
      {(host || room.game !== "orbit" || room.round < 0) && <section className="card quiz-stack">
        {room.round < 0 ? <h2>{host ? "Waiting for players" : "Waiting for the host to start"}</h2> :
          finished ? <h2>Match over</h2> : room.question && <>
            <div className="quiz-bar"><strong>Question {room.round + 1} of {room.total}</strong>
              <span>{reveal && seconds ? "Everyone answered" : seconds ? seconds + " seconds left" : "Time is up"}</span></div>
            <h2 className="question-text">{room.question.text}</h2>
            <div className="options-grid">{room.question.options.map((option, i) => {
              const picked = room.answer?.choice === i;
              const state = reveal ? (i === reveal.answerIndex ? "selected-correct" : picked ? "selected-wrong" : "dimmed")
                : room.answer ? (picked ? "picked" : "dimmed") : "";
              return <button className={"option-btn " + state} key={i} disabled={host || busy || !!room.answer || !seconds || !!reveal}
                onClick={() => void act(i)}>
                <span className="option-keycap">{LETTERS[i]}</span>
                <span>{option}{picked && <small className="option-pick">Your pick</small>}</span>
                {reveal && <span className="option-result">
                  {i === reveal.answerIndex && <Check size={20} aria-label="Correct answer" />}
                  {picked && i !== reveal.answerIndex && <X size={20} aria-label="Wrong" />}
                  {reveal.counts[i]} {reveal.counts[i] === 1 ? "pick" : "picks"}</span>}
              </button>;
            })}</div>
            {!host && reveal && <p className={"banner " + (won ? "banner-success" : "banner-error")} role="status">
              {won ? "Correct! +" + room.answer?.points + " points"
                : (room.answer ? "Not this time." : "No answer this round.") + " The answer was " + LETTERS[reveal.answerIndex] + "."}</p>}
            {!host && !reveal && room.answer && <p role="status">Locked in. The answer shows when the question closes.</p>}
          </>}
        {host && !finished && <button className="btn btn-primary" disabled={busy || !room.players.length || questionOpen} onClick={() => void act()}>
          {room.round < 0 ? "Start match" : questionOpen ? "Waiting for answers…" : room.game === "orbit" || room.round + 1 === room.total ? "Finish match" : "Next question"}</button>}
      </section>}
      {room.game !== "orbit" && <section className="card quiz-stack"><h2>{room.round < 0 ? "Players" : "Scoreboard"}</h2>
        {!room.players.length && <p>No players yet.</p>}
        <ol>{room.players.map(p => <li key={p.id}>{p.nickname}{room.playerId === p.id && " (you)"} · {p.score} points</li>)}</ol>
      </section>}
      {finished && host && <Link to={"/reports/" + code}>View match recap</Link>}
      {finished && <Link to={host ? "/quizzes" : "/join"}>{host ? "My decks" : "Join another match"}</Link>}
    </>}
  </div></main>;
}
