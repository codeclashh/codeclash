import { ArrowLeft, Check, ChevronRight, History, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { roomRequest } from "../api/client";
import { AnswerTiles, CopyField, LETTERS, PlayerShell, plural, usePageTitle } from "../components/ui";

interface Session {
  code: string; title: string; mode: "practice" | "live"; game: "classic" | "orbit"; players: number; createdAt: number | null;
}
interface Report {
  title: string; mode: "practice" | "live"; createdAt: number | null; studentOrigin?: string;
  quizId: string | null;
  questions: { text: string; options: string[]; counts: number[]; answerIndex: number; unanswered: number }[];
  players: { id: string; nickname: string; choices: (number | null)[] }[];
}

function useRoomData<T>(path: string, token?: string) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    setError(""); setData(undefined);
    roomRequest<T>(path, undefined, token).then(value => active && setData(value))
      .catch(e => active && setError(e.message));
    return () => { active = false; };
  }, [path, token]);
  return { data, setData, error };
}

const day = (time: number | null) => time ? new Date(time).toLocaleDateString([], { dateStyle: "medium" }) : "";

export function ReportsPage() {
  usePageTitle("Match history");
  const { data, error } = useRoomData<Session[]>("/reports");
  return <main className="page-main"><div className="page-container quiz-stack">
    <h1 className="page-title">Match history</h1>
    {error && <p className="banner banner-error" role="alert">{error}</p>}
    {!error && !data && <p className="muted" role="status">Loading matches…</p>}
    {data?.length === 0 && <section className="card empty"><History size={40} aria-hidden="true" />
      <h2 className="card-title">No matches yet</h2><p>Finish a match or challenge a friend to see results here.</p>
      <Link className="btn btn-primary" to="/quizzes">My decks</Link></section>}
    {!!data?.length && <ul className="history-list">{data.map(s => <li key={s.code}><Link to={"/reports/" + s.code}>
      <strong>{s.title}</strong>
      <small>{[s.mode === "practice" ? "Friend challenge" : s.game === "orbit" ? "Orbit Relay" : "Classic match",
        plural(s.players, "player"), day(s.createdAt)].filter(Boolean).join(" · ")}</small>
      <ChevronRight size={20} aria-hidden="true" /></Link></li>)}</ul>}
  </div></main>;
}

export function ReportPage() {
  const { code } = useParams();
  const { data, error } = useRoomData<Report>("/" + code + "/report");
  usePageTitle(data ? data.title + " recap" : "Match recap");
  // The link has to open on a friend's device, so a page viewed on localhost shares the network address.
  const local = ["localhost", "127.0.0.1"].includes(window.location.hostname);
  const practiceUrl = ((local && data?.studentOrigin) || window.location.origin) + "/practice/" + code;
  return <main className="page-main"><div className="page-container quiz-stack">
    <Link className="text-link with-icon" to="/reports"><ArrowLeft size={18} aria-hidden="true" />All matches</Link>
    {error && <p className="banner banner-error" role="alert">{error}</p>}
    {!error && !data && <p className="muted" role="status">Loading the recap…</p>}
    {data && <>
      <header className="quiz-bar">
        <div><h1 className="page-title">{data.title}</h1>
          <p className="page-subtitle">{[data.mode === "live" ? "Live match" : "Friend challenge", plural(data.players.length, "player"), day(data.createdAt)].filter(Boolean).join(" · ")}</p></div>
        {data.quizId && <Link className="btn btn-secondary" to={"/quizzes/" + data.quizId}>Edit source deck</Link>}
      </header>
      {data.mode === "practice" && <section className="card"><CopyField label="Challenge link" value={practiceUrl} /></section>}
      {!data.players.length ? <p className="muted">No attempts yet. Results appear here as friends finish.</p> : <>
        {data.questions.map((q, i) => <section key={i} className="card quiz-stack">
          <div><h2 className="card-title">{i + 1}. {q.text}</h2>
            <p className="page-subtitle">{q.counts[q.answerIndex]} of {data.players.length} correct{q.unanswered > 0 && " · " + q.unanswered + " unanswered"}</p></div>
          <ul className="pick-bars">{q.options.map((option, j) => <li key={j} className={j === q.answerIndex ? "is-answer" : undefined}>
            <span className="pick-label"><b>{LETTERS[j]}</b>{option}{j === q.answerIndex && <Check size={18} aria-label="Correct answer" />}</span>
            <span className="mono">{plural(q.counts[j], "pick")}</span>
            <span className="pick-bar" aria-hidden="true"><span style={{ width: q.counts[j] / data.players.length * 100 + "%" }} /></span>
          </li>)}</ul>
        </section>)}
        <section className="card quiz-stack"><h2 className="card-title">Player answers</h2>
          {data.players.map(p => <details key={p.id}><summary>{p.nickname} · {p.choices.filter((c, i) => c === data.questions[i].answerIndex).length} of {data.questions.length} correct</summary>
            <ol className="answer-list">{p.choices.map((c, i) => {
              const right = c === data.questions[i].answerIndex;
              return <li key={i} className={right ? "is-right" : "is-wrong"}>{data.questions[i].text}
                <span className="with-icon">{right ? <Check size={16} aria-label="Correct" /> : <X size={16} aria-label={c === null ? "" : "Wrong"} />}
                  {c === null ? "Unanswered" : data.questions[i].options[c]}</span></li>;
            })}</ol>
          </details>)}
        </section></>}
    </>}
  </div></main>;
}

interface Progress {
  title: string; total: number; round?: number; correct?: number;
  question?: { text: string; options: string[] } | null;
}
export function PracticePage() {
  const { code = "" } = useParams();
  return <PlayerShell><PracticeSession key={code} code={code} /></PlayerShell>;
}
function PracticeSession({ code }: { code: string }) {
  const key = "quiz.practice." + code;
  const path = "/practice/" + code;
  const [token, setToken] = useState(sessionStorage.getItem(key) || undefined);
  const { data, setData, error } = useRoomData<Progress>(path, token);
  const [name, setName] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState<{ text: string; options: string[]; choice: number; answerIndex: number }>();
  async function start() {
    setBusy(true); setProblem("");
    try {
      const session = await roomRequest<{ token: string }>(path + "/start", { nickname: name });
      sessionStorage.setItem(key, session.token);
      setToken(session.token);
    } catch (e) { setProblem((e as Error).message); }
    finally { setBusy(false); }
  }
  async function answer(choice: number) {
    setBusy(true); setProblem("");
    const asked = data!.question!;
    try {
      const next = await roomRequest<Progress & { answerIndex: number }>(path + "/answer", { round: data?.round, choice }, token);
      setReview({ ...asked, choice, answerIndex: next.answerIndex });
      setData(next);
    } catch (e) { setProblem((e as Error).message); }
    finally { setBusy(false); }
  }
  usePageTitle(data?.title || "Challenge");
  const done = !review && !!data && data.round === data.total;
  return <main className="page-main"><div className="page-container quiz-stack">
    <h1 className="page-title">{data?.title || "Challenge"}</h1>
    {(error || problem) && <p className="banner banner-error" role="alert">{error || problem}</p>}
    {!error && !data && <p className="muted" role="status">Loading the challenge…</p>}
    {data && !token && <form className="card quiz-stack" onSubmit={e => { e.preventDefault(); void start(); }}>
      <p>{plural(data.total, "question")}, no time limit. See how many you get right.</p>
      <label className="field">Nickname<input className="input" required autoFocus maxLength={32} autoComplete="nickname" value={name} onChange={e => setName(e.target.value)} /></label>
      <div><button className="btn btn-primary btn-big" disabled={busy || !name.trim()}>Start challenge</button></div>
    </form>}
    {review && <section className="card quiz-stack">
      <strong>Question {data?.round} of {data?.total}</strong>
      <h2 className="question-text">{review.text}</h2>
      <AnswerTiles options={review.options} picked={review.choice} answerIndex={review.answerIndex} />
      <p className={"banner " + (review.choice === review.answerIndex ? "banner-success" : "banner-error")} role="status">
        {review.choice === review.answerIndex ? "Correct!" : "Not quite. The answer was " + LETTERS[review.answerIndex] + "."}</p>
      <div><button className="btn btn-primary btn-big" autoFocus onClick={() => setReview(undefined)}>{data?.question ? "Next question" : "See my score"}</button></div>
    </section>}
    {!review && data?.question && <section className="card quiz-stack">
      <strong>Question {(data.round ?? 0) + 1} of {data.total}</strong>
      <h2 className="question-text">{data.question.text}</h2>
      <AnswerTiles options={data.question.options} disabled={busy} onPick={i => void answer(i)} />
    </section>}
    {done && <section className="card round-recap"><h2 className="card-title">Challenge complete</h2>
      <p className="big-score">{data.correct} <span>of {data.total} correct</span></p>
      <Link className="btn btn-secondary" to="/">Go to the home page</Link></section>}
  </div></main>;
}
