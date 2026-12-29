import { ArrowRight, CheckCircle2, Clock, Flame, RotateCcw, SkipForward, XCircle, Zap } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { fetchNextQuestion, listQuizzes, submitAnswer, USE_MOCK } from "../api/client";
import { QuestionText } from "../components/QuestionText";
import { AnswerTiles, LETTERS, usePageTitle } from "../components/ui";
import type { Question, QuizSummary } from "../types";

const ROUND_LENGTH = 10;
const RING_RADIUS = 30;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
const message = (e: unknown, fallback: string) => e instanceof Error ? e.message : fallback;

export function PlayPage() {
  usePageTitle("Play solo");
  const [params, setParams] = useSearchParams();
  const deck = params.get("deck") || "";
  const [decks, setDecks] = useState<QuizSummary[]>([]);
  useEffect(() => {
    if (USE_MOCK) return;
    listQuizzes().then(rows => setDecks(rows.filter(row => row.status === "published"))).catch(() => {});
  }, []);
  const picker = decks.length > 0 && <div className="deck-picker">
    <label className="field">Questions from<select className="select" value={deck}
      onChange={e => setParams(e.target.value ? { deck: e.target.value } : {})}>
      <option value="">Tech trivia (built-in)</option>
      {decks.map(row => <option key={row.id} value={row.id}>{row.title}</option>)}
      {deck && !decks.some(row => row.id === deck) && <option value={deck}>Public deck</option>}
    </select></label>
    {deck && <small>Decks don’t count on the leaderboard.</small>}
  </div>;
  return <SoloGame key={deck} deck={deck} picker={picker} />;
}

interface Outcome { correct: boolean; points: number; answerIndex?: number; timedOut?: boolean }

function SoloGame({ deck, picker }: { deck: string; picker: ReactNode }) {
  const [question, setQuestion] = useState<Question | null>(null);
  // Measured on this device's clock, which may disagree with the server's.
  const [endsAt, setEndsAt] = useState(0);
  const [roundMs, setRoundMs] = useState(1);
  const [remainingMs, setRemainingMs] = useState(0);
  const [choice, setChoice] = useState<number | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [history, setHistory] = useState<boolean[]>([]);
  const [streak, setStreak] = useState(0);
  const [score, setScore] = useState(0);
  const [finished, setFinished] = useState(false);
  const currentId = useRef<string | undefined>(undefined);
  const nextButton = useRef<HTMLButtonElement>(null);

  const loadQuestion = useCallback(async () => {
    setLoading(true);
    setError("");
    setOutcome(null);
    setChoice(null);
    try {
      const { question: next } = await fetchNextQuestion(deck || undefined, currentId.current);
      const now = Date.now();
      const span = Math.max(1000, next.deadline - (next.serverTime ?? now));
      currentId.current = next.id;
      setQuestion(next);
      setRoundMs(span);
      setRemainingMs(span);
      setEndsAt(now + span);
    } catch (e) {
      setQuestion(null);
      setError(message(e, "Could not load a question."));
    } finally {
      setLoading(false);
    }
  }, [deck]);

  // StrictMode runs effects twice in development, which would skip straight to the second question.
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void loadQuestion();
  }, [loadQuestion]);

  useEffect(() => {
    if (!question || outcome || loading) return;
    const id = window.setInterval(() => setRemainingMs(Math.max(0, endsAt - Date.now())), 100);
    return () => window.clearInterval(id);
  }, [question, outcome, loading, endsAt]);

  function finish(result: Outcome) {
    setOutcome(result);
    setHistory(past => [...past, result.correct]);
    setStreak(past => result.correct ? past + 1 : 0);
    setScore(past => past + result.points);
  }

  // Running out of time counts as a miss, then asks the server for the answer.
  const timeUp = !!question && !loading && !outcome && !submitting && remainingMs <= 0;
  useEffect(() => {
    if (!timeUp || !question) return;
    setError("");
    finish({ correct: false, points: 0, timedOut: true });
    submitAnswer(question.id, null)
      .then(({ answerIndex }) => {
        if (currentId.current === question.id) setOutcome(o => o && { ...o, answerIndex });
      })
      .catch(() => {});
  }, [timeUp]);

  async function choose(index: number) {
    if (!question || submitting || outcome || loading || remainingMs <= 0) return;
    setChoice(index);
    setSubmitting(true);
    setError("");
    try {
      finish(await submitAnswer(question.id, index));
    } catch (e) {
      setChoice(null);
      setError(message(e, "Could not submit your answer."));
    } finally {
      setSubmitting(false);
    }
  }

  function next() {
    const answered = outcome ? history.length : history.length + 1;
    if (!outcome) {
      setHistory(past => [...past, false]);
      setStreak(0);
    }
    if (answered >= ROUND_LENGTH) { setQuestion(null); setFinished(true); }
    else void loadQuestion();
  }

  function restart() {
    setHistory([]);
    setStreak(0);
    setScore(0);
    setFinished(false);
    void loadQuestion();
  }

  // Focus moves to the next step, so Enter continues without reaching for the mouse.
  useEffect(() => { if (outcome) nextButton.current?.focus(); }, [outcome !== null]);

  // A–D or 1–4 answers. A ref keeps the listener stable while the handler changes every render.
  const onKey = useRef<(event: KeyboardEvent) => void>(() => {});
  onKey.current = event => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if ((event.target as HTMLElement | null)?.closest("input, textarea, select")) return;
    const key = event.key.toLowerCase();
    if (key.length !== 1) return;
    const index = Math.max("abcd".indexOf(key), "1234".indexOf(key));
    if (question && index >= 0 && index < question.options.length) void choose(index);
  };
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKey.current(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  if (finished) {
    const right = history.filter(Boolean).length;
    return <main className="page-main"><div className="page-container">
      <section className="play-card round-recap">
        <h1 className="page-title">{right === ROUND_LENGTH ? "Perfect round!" : "Round complete"}</h1>
        <p className="big-score">{score.toLocaleString()} <span>points</span></p>
        <RoundTrack history={history} />
        <p>{right} of {ROUND_LENGTH} correct. {deck ? "Decks don’t count on the leaderboard." : "Your points are on the leaderboard."}</p>
        <div className="quiz-actions">
          <button type="button" className="btn btn-primary" autoFocus onClick={restart}><RotateCcw size={18} aria-hidden="true" />Play another round</button>
          {deck ? <Link className="btn btn-secondary" to="/quizzes">My decks</Link>
            : <Link className="btn btn-secondary" to="/leaderboard">See the leaderboard</Link>}
        </div>
      </section>
    </div></main>;
  }

  const seconds = Math.ceil(remainingMs / 1000);
  const timerColor = seconds <= 3 ? "var(--error)" : seconds <= 5 ? "var(--warning)" : "var(--accent)";
  const number = outcome ? history.length : history.length + 1;
  const answerNote = outcome?.answerIndex === undefined ? "" : " The answer was " + LETTERS[outcome.answerIndex] + ".";

  return <main className="page-main"><div className="page-container">
    <div className="play-top">
      {picker || <h1 className="page-title">Play solo</h1>}
      <div className="play-stats">
        <span className="chip"><Flame size={16} color="var(--primary)" aria-hidden="true" />Streak {streak}</span>
        <span className="chip chip-accent"><Zap size={16} aria-hidden="true" />{score.toLocaleString()} points</span>
      </div>
    </div>

    <section className="play-card">
      <RoundTrack history={history} current={outcome ? undefined : history.length} />
      {loading ? <p className="muted play-loading" role="status">Loading the next question…</p>
        : !question ? <>
          <p className="banner banner-error" role="alert">{error}</p>
          <div><button type="button" className="btn btn-primary" onClick={() => void loadQuestion()}>Try again</button></div>
        </> : <>
          <div className="play-meta-row">
            <div className="play-meta-left">
              <strong>Question {number} of {ROUND_LENGTH}</strong>
              <span className="muted">{question.category || "Tech trivia"}</span>
            </div>
            <div className="timer-ring" role="timer" aria-label={seconds + " seconds left"}>
              <svg width="72" height="72" viewBox="0 0 72 72" aria-hidden="true">
                <circle cx="36" cy="36" r={RING_RADIUS} fill="none" stroke="var(--surface-high)" strokeWidth="6" />
                <circle cx="36" cy="36" r={RING_RADIUS} fill="none" stroke={timerColor} strokeWidth="6" strokeLinecap="round"
                  strokeDasharray={RING_CIRCUMFERENCE} strokeDashoffset={RING_CIRCUMFERENCE * (1 - Math.min(1, remainingMs / roundMs))} />
              </svg>
              <span className="timer-ring-value" style={{ color: timerColor }}>{seconds}</span>
            </div>
          </div>
          <QuestionText text={question.text} options={question.options} audio={question.audio} />
          <AnswerTiles options={question.options} picked={choice} answerIndex={outcome?.answerIndex}
            disabled={submitting || !!outcome} onPick={index => void choose(index)} />
          {error && <p className="banner banner-error" role="alert">{error}</p>}
          {outcome && <p role="status" className={"banner " + (outcome.correct ? "banner-success" : outcome.timedOut ? "banner-warning" : "banner-error")}>
            <span className="with-icon">
              {outcome.correct ? <CheckCircle2 size={20} aria-hidden="true" /> : outcome.timedOut ? <Clock size={20} aria-hidden="true" /> : <XCircle size={20} aria-hidden="true" />}
              {outcome.correct ? "Correct!" : (outcome.timedOut ? "Time’s up!" : "Wrong answer.") + answerNote}
            </span>
            <span className="mono">+{outcome.points}</span>
          </p>}
          <div className="play-footer">
            <small>{!outcome && "Faster answers earn up to 50 bonus points. "}
              <span className="key-hint">{outcome ? "Press Enter to continue." : "Press A–D to answer."}</span></small>
            {outcome
              ? <button ref={nextButton} type="button" className="btn btn-primary" onClick={next}>
                {history.length >= ROUND_LENGTH ? "See my results" : "Next question"}<ArrowRight size={18} aria-hidden="true" /></button>
              : <button type="button" className="btn btn-ghost" disabled={submitting} onClick={next}>
                <SkipForward size={16} aria-hidden="true" />Skip question</button>}
          </div>
        </>}
    </section>
  </div></main>;
}

function RoundTrack({ history, current }: { history: boolean[]; current?: number }) {
  return <div className="progress-track" role="img" aria-label={history.filter(Boolean).length + " correct of " + history.length + " answered"}>
    {Array.from({ length: ROUND_LENGTH }, (_, i) =>
      <span key={i} className={"progress-seg " + (i === current ? "current" : history[i] === undefined ? "" : history[i] ? "right" : "wrong")} />)}
  </div>;
}
