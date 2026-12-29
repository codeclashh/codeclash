import { ArrowLeft, Check, ChevronRight, Download, History, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { roomRequest } from "../api/client";
import { roomKey } from "../components/DeckSetup";
import { QuestionText } from "../components/QuestionText";
import { AnswerTiles, CopyField, LETTERS, PlayerShell, plural, usePageTitle } from "../components/ui";

interface Session {
  code: string; title: string; mode: "practice" | "live" | "homework"; game: string; players: number; createdAt: number | null;
}
interface Report {
  title: string; mode: "practice" | "live" | "homework"; createdAt: number | null; studentOrigin?: string;
  quizId: string | null; timed: boolean; due: number; accuracy: number | null;
  questions: { text: string; options: string[]; counts: number[]; answerIndex: number; unanswered: number; attempts: number }[];
  players: { id: string; nickname: string; score: number; correct: number; attempts: number;
    answers: { question: number; choice: number | null }[] }[];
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
const KINDS = { live: "Live match", practice: "Homework quiz", homework: "Homework game" };
const percent = (part: number, whole: number) => whole ? Math.round(part / whole * 100) : 0;

// A spreadsheet would run a cell that starts like a formula, so those are quoted as text.
const cell = (value: string | number) => {
  const text = String(value);
  return '"' + (/^[=+\-@\t\r]/.test(text) ? "'" : "") + text.replaceAll('"', '""') + '"';
};
function download(report: Report) {
  const rows: (string | number)[][] = [["Player", "Score", "Correct", "Attempts", "Accuracy %", "Question number", "Question", "Answer", "Right?"]];
  for (const p of report.players) {
    for (const a of p.answers) {
      const q = report.questions[a.question];
      rows.push([p.nickname, p.score, p.correct, p.attempts, percent(p.correct, p.attempts), a.question + 1, q.text,
        a.choice === null ? "" : q.options[a.choice], a.choice === q.answerIndex ? "yes" : "no"]);
    }
    if (!p.answers.length) rows.push([p.nickname, p.score, 0, 0, 0, "", "", "", ""]);
  }
  const url = URL.createObjectURL(new Blob(["\uFEFF" + rows.map(r => r.map(cell).join(",")).join("\r\n")], { type: "text/csv" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = report.title.replace(/[^\p{L}\p{N} _-]+/gu, "").trim().slice(0, 60) + " results.csv";
  link.click();
  URL.revokeObjectURL(url);
}

export function ReportsPage() {
  usePageTitle("Match history");
  const { data, error } = useRoomData<Session[]>("/reports");
  return <main className="page-main"><div className="page-container quiz-stack">
    <h1 className="page-title">Match history</h1>
    {error && <p className="banner banner-error" role="alert">{error}</p>}
    {!error && !data && <p className="muted" role="status">Loading matches…</p>}
    {data?.length === 0 && <section className="card empty"><History size={40} aria-hidden="true" />
      <h2 className="card-title">No matches yet</h2><p>Finish a match or set homework to see results here.</p>
      <Link className="btn btn-primary" to="/quizzes">My decks</Link></section>}
    {!!data?.length && <ul className="history-list">{data.map(s => <li key={s.code}><Link to={"/reports/" + s.code}>
      <strong>{s.title}</strong>
      <small>{[KINDS[s.mode],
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
          <p className="page-subtitle">{[KINDS[data.mode], plural(data.players.length, "player"), day(data.createdAt),
            data.due ? "due " + day(data.due) : ""].filter(Boolean).join(" · ")}</p></div>
        <div className="quiz-actions">
          {data.players.length > 0 && <button type="button" className="btn btn-secondary" onClick={() => download(data)}>
            <Download size={16} aria-hidden="true" />Download spreadsheet</button>}
          {data.quizId && <Link className="btn btn-secondary" to={"/quizzes/" + data.quizId}>Edit source deck</Link>}
        </div>
      </header>
      {data.mode !== "live" && <section className="card"><CopyField label="Homework link" value={practiceUrl} /></section>}
      {!data.players.length ? <p className="muted">No attempts yet. Results appear here as people play.</p> : <>
        <section className="card quiz-stack"><h2 className="card-title">Class accuracy: {data.accuracy ?? 0}%</h2>
          <div className="table-scroll"><table className="lb-table">
            <thead><tr><th scope="col">Player</th><th scope="col">Correct</th><th scope="col">Accuracy</th><th scope="col" className="score-cell">Score</th></tr></thead>
            <tbody>{[...data.players].sort((a, b) => b.score - a.score || b.correct - a.correct).map(p => <tr key={p.id}>
              <td>{p.nickname}</td><td>{p.correct} of {p.attempts}</td><td>{percent(p.correct, p.attempts)}%</td>
              <td className="score-cell mono">{p.score.toLocaleString()}</td></tr>)}</tbody>
          </table></div>
        </section>
        {data.questions.map((q, i) => <section key={i} className="card quiz-stack">
          <div><h2 className="card-title">{i + 1}. {q.text}</h2>
            <p className="page-subtitle">{q.counts[q.answerIndex]} of {q.attempts} {data.timed ? "attempts" : "players"} correct{q.unanswered > 0 && " · " + q.unanswered + " unanswered"}</p></div>
          <ul className="pick-bars">{q.options.map((option, j) => <li key={j} className={j === q.answerIndex ? "is-answer" : undefined}>
            <span className="pick-label"><b>{LETTERS[j]}</b>{option}{j === q.answerIndex && <Check size={18} aria-label="Correct answer" />}</span>
            <span className="mono">{plural(q.counts[j], "pick")}</span>
            <span className="pick-bar" aria-hidden="true"><span style={{ width: percent(q.counts[j], q.attempts) + "%" }} /></span>
          </li>)}</ul>
        </section>)}
        <section className="card quiz-stack"><h2 className="card-title">Player answers</h2>
          {data.players.map(p => <details key={p.id}><summary>{p.nickname} · {p.correct} of {p.attempts} correct</summary>
            <ol className="answer-list">{p.answers.map((a, i) => {
              const q = data.questions[a.question];
              const right = a.choice === q.answerIndex;
              return <li key={i} className={right ? "is-right" : "is-wrong"}>{q.text}
                <span className="with-icon">{right ? <Check size={16} aria-label="Correct" /> : <X size={16} aria-label={a.choice === null ? "" : "Wrong"} />}
                  {a.choice === null ? "Unanswered" : q.options[a.choice]}</span></li>;
            })}</ol>
          </details>)}
        </section></>}
    </>}
  </div></main>;
}

interface Progress {
  title: string; total: number; round?: number; correct?: number; due: number; closed: boolean;
  game?: { name: string; about: string; minutes: number } | null;
  question?: { text: string; options: string[]; audio?: string } | null;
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
  const navigate = useNavigate();
  const [review, setReview] = useState<{ text: string; options: string[]; choice: number; answerIndex: number }>();
  async function start() {
    setBusy(true); setProblem("");
    try {
      const session = await roomRequest<{ token: string; game: boolean }>(path + "/start", { nickname: name });
      sessionStorage.setItem(key, session.token);
      if (session.game) {
        sessionStorage.setItem(roomKey(code), session.token);
        navigate("/rooms/" + code);
      } else setToken(session.token);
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
  const resume = !!token && !!data?.game;
  useEffect(() => {
    if (!resume) return;
    sessionStorage.setItem(roomKey(code), token!);
    navigate("/rooms/" + code, { replace: true });
  }, [resume, code, token, navigate]);
  return <main className="page-main"><div className="page-container quiz-stack">
    <h1 className="page-title">{data?.title || "Challenge"}</h1>
    {(error || problem) && <p className="banner banner-error" role="alert">{error || problem}</p>}
    {!error && !data && <p className="muted" role="status">Loading the challenge…</p>}
    {data?.closed && <p className="banner banner-warning" role="status">The deadline for this assignment has passed.</p>}
    {data && !token && !data.closed && <form className="card quiz-stack" onSubmit={e => { e.preventDefault(); void start(); }}>
      <p>{data.game ? data.game.name + ": " + plural(data.game.minutes, "minute") + " with " + plural(data.total, "question") + ". " + data.game.about
        : plural(data.total, "question") + ", no time limit. See how many you get right."}</p>
      {data.due > 0 && <p className="muted">Due {day(data.due)}.</p>}
      <label className="field">Nickname<input className="input" required autoFocus maxLength={32} autoComplete="nickname" value={name} onChange={e => setName(e.target.value)} /></label>
      <div><button className="btn btn-primary btn-big" disabled={busy || !name.trim()}>Start</button></div>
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
      <QuestionText text={data.question.text} options={data.question.options} audio={data.question.audio} />
      <AnswerTiles options={data.question.options} disabled={busy} onPick={i => void answer(i)} />
    </section>}
    {done && <section className="card round-recap"><h2 className="card-title">Challenge complete</h2>
      <p className="big-score">{data.correct} <span>of {data.total} correct</span></p>
      <Link className="btn btn-secondary" to="/">Go to the home page</Link></section>}
  </div></main>;
}
