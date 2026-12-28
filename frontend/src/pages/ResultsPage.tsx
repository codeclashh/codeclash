import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { roomRequest } from "../api/client";

interface Session { code: string; title: string; mode: "practice" | "live" }
interface Report extends Omit<Session, "code"> {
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

export function ReportsPage() {
  const { data, error } = useRoomData<Session[]>("/reports");
  return <main className="page-main"><div className="page-container quiz-stack">
    <h1 className="page-title">Match history</h1>
    {error && <p role="alert">{error}</p>}
    {!error && !data && <p>Loading matches…</p>}
    {data?.length === 0 && <p>Finish a match or challenge a friend to see results here.</p>}
    {data?.map(s => <Link key={s.code} className="card quiz-link" to={"/reports/" + s.code}>
      <strong>{s.title}</strong> · {s.mode === "live" ? "Match " + s.code : "Challenge " + s.code.slice(0, 8)}
    </Link>)}
  </div></main>;
}

export function ReportPage() {
  const { code } = useParams();
  const { data, error } = useRoomData<Report>("/" + code + "/report");
  const practiceUrl = window.location.origin + "/practice/" + code;
  return <main className="page-main"><div className="page-container quiz-stack">
    <Link to="/reports">All matches</Link>
    {error && <p role="alert">{error}</p>}
    {!error && !data && <p>Loading recap…</p>}
    {data && <>
      <h1 className="page-title">{data.title}</h1>
      <div className="quiz-bar"><span>{data.players.length} players · {data.mode === "live" ? "Live match" : "Friend challenge"}</span>
        {data.quizId && <Link to={"/quizzes/" + data.quizId}>Edit source deck</Link>}</div>
      {data.mode === "practice" && <label className="field">Challenge link
        <input className="input" readOnly value={practiceUrl} onFocus={e => e.target.select()} /></label>}
      {data.questions.map((q, i) => <section key={i} className="card quiz-stack">
        <h2 className="card-title">{i + 1}. {q.text}</h2>
        <p>{q.counts[q.answerIndex]} correct · {data.players.length - q.unanswered - q.counts[q.answerIndex]} incorrect · {q.unanswered} unanswered</p>
        <ul>{q.options.map((option, j) => <li key={j}>{option}{j === q.answerIndex && " (correct)"} — {q.counts[j]} selected</li>)}</ul>
      </section>)}
      <section className="card quiz-stack"><h2 className="card-title">Player answers</h2>
        {!data.players.length && <p>No attempts yet.</p>}
        {data.players.map(p => <details key={p.id}><summary>{p.nickname} · {p.choices.filter((c, i) => c === data.questions[i].answerIndex).length}/{data.questions.length} correct</summary>
          <ol>{p.choices.map((c, i) => <li key={i}>{data.questions[i].text} — {c === null ? "Unanswered" : data.questions[i].options[c]}</li>)}</ol>
        </details>)}
      </section>
    </>}
  </div></main>;
}

interface Progress {
  title: string; total: number; round?: number; correct?: number;
  question?: { text: string; options: string[] } | null;
}
export function PracticePage() {
  const { code = "" } = useParams();
  return <PracticeSession key={code} code={code} />;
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
  return <main className="page-main"><div className="page-container quiz-stack">
    <h1 className="page-title">{data?.title || "Challenge"}</h1>
    {(error || problem) && <p role="alert">{error || problem}</p>}
    {!error && !data && <p>Loading challenge…</p>}
    {data && !token && <form className="card quiz-stack" onSubmit={e => { e.preventDefault(); void start(); }}>
      <p>{data.total} questions · No time limit</p>
      <label className="field">Nickname<input className="input" required maxLength={32} value={name} onChange={e => setName(e.target.value)} /></label>
      <button className="btn btn-primary" disabled={busy || !name.trim()}>Start challenge</button>
    </form>}
    {review && <section className="card quiz-stack">
      <h2 className="question-text">{review.text}</h2>
      <div className="options-grid">{review.options.map((option, i) => <button key={i} disabled
        className={"option-btn " + (i === review.answerIndex ? "selected-correct" : i === review.choice ? "selected-wrong" : "dimmed")}>{option}</button>)}</div>
      <p className={"banner " + (review.choice === review.answerIndex ? "banner-success" : "banner-error")} role="status">
        {review.choice === review.answerIndex ? "Correct!" : "Not quite. The answer was “" + review.options[review.answerIndex] + "”."}</p>
      <button className="btn btn-primary" onClick={() => setReview(undefined)}>{data?.question ? "Next question" : "See my score"}</button>
    </section>}
    {!review && data?.question && <section className="card quiz-stack">
      <span>Question {(data.round ?? 0) + 1} of {data.total}</span><h2>{data.question.text}</h2>
      <div className="options-grid">{data.question.options.map((option, i) => <button key={i} className="option-btn" disabled={busy} onClick={() => void answer(i)}>{option}</button>)}</div>
    </section>}
    {!review && data && data.round === data.total && <section className="card"><h2>Challenge complete</h2><p>{data.correct} of {data.total} correct</p></section>}
  </div></main>;
}
