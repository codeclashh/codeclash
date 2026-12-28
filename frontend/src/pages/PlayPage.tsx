import { ArrowRight, CheckCircle2, Clock, Flame, XCircle, Zap } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { ApiError, fetchNextQuestion, listQuizzes, submitAnswer, USE_MOCK } from "../api/client";
import type { AnswerResult, Question, QuizSummary } from "../types";

const LETTERS = ["A", "B", "C", "D"] as const;
const DEFAULT_ROUND_MS = 15_000;
const RING_RADIUS = 30;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export function PlayPage() {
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
    </select></label>
    {deck && <small>Your own decks don’t count on the leaderboard.</small>}
  </div>;
  return <SoloGame key={deck} deck={deck} picker={picker} />;
}

function SoloGame({ deck, picker }: { deck: string; picker: ReactNode }) {
  const [question, setQuestion] = useState<Question | null>(null);
  const [roundDurationMs, setRoundDurationMs] = useState(DEFAULT_ROUND_MS);
  const [remainingMs, setRemainingMs] = useState(DEFAULT_ROUND_MS);
  const [selectedChoice, setSelectedChoice] = useState<number | null>(null);
  const [result, setResult] = useState<AnswerResult | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [questionNumber, setQuestionNumber] = useState(0);
  const [streak, setStreak] = useState(0);
  const [sessionScore, setSessionScore] = useState(0);
  const [expired, setExpired] = useState<{ round: number; answerIndex: number }>();

  const lastId = useRef<string>();
  const loadQuestion = useCallback(async () => {
    setLoading(true);
    setError(null);
    setResult(null);
    setSelectedChoice(null);
    setExpired(undefined);
    try {
      const { question: next } = await fetchNextQuestion(deck || undefined, lastId.current);
      lastId.current = next.id;
      const span = Math.max(1_000, next.deadline - Date.now());
      setQuestion(next);
      setRoundDurationMs(span);
      setRemainingMs(span);
      setQuestionNumber((n) => n + 1);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to load question."
      );
    } finally {
      setLoading(false);
    }
  }, [deck]);

  // StrictMode runs effects twice in dev; without this guard the first question
  // is fetched (and its cache hit/miss counted) twice, skipping straight to Q2.
  const initialLoadStarted = useRef(false);
  useEffect(() => {
    if (initialLoadStarted.current) return;
    initialLoadStarted.current = true;
    void loadQuestion();
  }, [loadQuestion]);

  useEffect(() => {
    if (!question || result !== null) return;

    const tick = () => {
      const left = Math.max(0, question.deadline - Date.now());
      setRemainingMs(left);
    };

    tick();
    const id = window.setInterval(tick, 100);
    return () => window.clearInterval(id);
  }, [question, result]);

  const timeUp = Boolean(question && result === null && remainingMs <= 0);
  const secondsLeft = Math.ceil(remainingMs / 1000);
  const progress = Math.max(0, Math.min(1, remainingMs / roundDurationMs));
  const strokeOffset = RING_CIRCUMFERENCE * (1 - progress);

  const timerColor =
    timeUp || secondsLeft <= 3
      ? "var(--error)"
      : secondsLeft <= 5
        ? "var(--warning)"
        : "var(--accent)";

  // Running out of time ends the streak and asks the server for the answer.
  useEffect(() => {
    if (!timeUp || !question || selectedChoice !== null) return;
    setStreak(0);
    submitAnswer(question.id, null)
      .then(r => setExpired({ round: questionNumber, answerIndex: r.answerIndex }))
      .catch(() => {});
  }, [timeUp]);

  const answerIndex = result?.answerIndex ?? (expired?.round === questionNumber ? expired.answerIndex : undefined);
  const answerNote = answerIndex === undefined ? "" : " The answer was " + LETTERS[answerIndex] + ".";

  const cycleIndex = questionNumber > 0 ? ((questionNumber - 1) % 10) + 1 : 0;

  async function handleChoose(choiceIndex: number) {
    if (!question || submitting || result !== null || timeUp) return;
    setSelectedChoice(choiceIndex);
    setSubmitting(true);
    setError(null);
    try {
      const answerRes = await submitAnswer(question.id, choiceIndex);
      setResult(answerRes);
      if (answerRes.correct) {
        setStreak((s) => s + 1);
        setSessionScore((total) => total + answerRes.points);
      } else {
        setStreak(0);
      }
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not submit your answer."
      );
    } finally {
      setSubmitting(false);
    }
  }

  // Keyboard shortcuts: A-D / 1-4 pick an option, Enter loads the next question.
  // A ref keeps the listener stable while the handler changes every render.
  const keyHandlerRef = useRef<(event: KeyboardEvent) => void>(() => {});
  keyHandlerRef.current = (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target as HTMLElement | null;
    // Let focused controls (e.g. the Next button) handle Enter/Space natively.
    if (target?.closest("button, a, input, textarea, select")) return;

    const key = event.key.toLowerCase();
    const choice = "abcd".indexOf(key);
    const digit = ["1", "2", "3", "4"].indexOf(key);
    const idx = choice !== -1 ? choice : digit;
    if (idx !== -1 && question && idx < question.options.length) {
      void handleChoose(idx);
    } else if (key === "enter" && (result !== null || timeUp) && !loading) {
      void loadQuestion();
    }
  };
  useEffect(() => {
    const listener = (event: KeyboardEvent) => keyHandlerRef.current(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  return (
    <main className="page-main">
      <div className="page-container">
        {picker}
        <div className="play-stats">
          <span className="chip">
            <Flame size={14} color="var(--primary)" aria-hidden="true" />
            <span className="mono">Streak: {streak}</span>
          </span>
          <span className="chip chip-accent">
            <Zap size={14} aria-hidden="true" />
            <span className="mono">Score: {sessionScore}</span>
          </span>
        </div>

        <section className="play-card" aria-live="polite">
          <div className="progress-track" aria-hidden="true">
            {Array.from({ length: 10 }, (_, idx) => {
              const step = idx + 1;
              const cls =
                step < cycleIndex
                  ? "progress-seg done"
                  : step === cycleIndex
                    ? "progress-seg current"
                    : "progress-seg";
              return <div key={step} className={cls} />;
            })}
          </div>

          {loading ? (
            <div style={{ padding: "48px 0", textAlign: "center", color: "var(--on-surface-muted)" }}>
              Loading next question...
            </div>
          ) : error && !question ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 16, alignItems: "flex-start" }}>
              <div className="banner banner-error" role="alert">
                <span>{error}</span>
              </div>
              <button type="button" className="btn btn-primary" onClick={() => void loadQuestion()}>
                Try again
              </button>
            </div>
          ) : question ? (
            <>
              <div className="play-meta-row">
                <div className="play-meta-left">
                  <span className="chip chip-accent">
                    {question.category || "Tech Trivia"}
                  </span>
                  <span className="question-counter">
                    Question {questionNumber}
                  </span>
                </div>

                <div
                  className="timer-ring"
                  aria-label={`${secondsLeft} seconds remaining`}
                >
                  <svg width="72" height="72" viewBox="0 0 72 72">
                    <circle
                      cx="36"
                      cy="36"
                      r={RING_RADIUS}
                      fill="none"
                      stroke="var(--surface-high)"
                      strokeWidth="5"
                    />
                    <circle
                      cx="36"
                      cy="36"
                      r={RING_RADIUS}
                      fill="none"
                      stroke={timerColor}
                      strokeWidth="5"
                      strokeLinecap="round"
                      strokeDasharray={RING_CIRCUMFERENCE}
                      strokeDashoffset={strokeOffset}
                      style={{ transition: "stroke-dashoffset 100ms linear, stroke 150ms ease" }}
                    />
                  </svg>
                  <span className="timer-ring-value" style={{ color: timerColor }}>
                    {secondsLeft}
                  </span>
                </div>
              </div>

              {/* Always render question text as plain text (no raw HTML). */}
              <h1 className="question-text">{question.text}</h1>

              <div className="options-grid">
                {question.options.map((optionText, idx) => {
                  const isSelected = selectedChoice === idx;
                  let stateClass = "";
                  if (answerIndex !== undefined) {
                    stateClass = idx === answerIndex ? "selected-correct" : isSelected ? "selected-wrong" : "dimmed";
                  } else if (timeUp) {
                    stateClass = "dimmed";
                  }

                  return (
                    <button
                      key={`${question.id}-${idx}`}
                      type="button"
                      className={`option-btn ${stateClass}`}
                      disabled={submitting || result !== null || timeUp}
                      onClick={() => void handleChoose(idx)}
                    >
                      <span className="option-keycap">{LETTERS[idx] ?? idx + 1}</span>
                      <span>{optionText}</span>
                    </button>
                  );
                })}
              </div>

              {error && (
                <div className="banner banner-error" role="alert">
                  <span>{error}</span>
                </div>
              )}

              {result !== null && (
                <div
                  className={`banner ${
                    result.correct ? "banner-success" : "banner-error"
                  }`}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                    {result.correct ? (
                      <CheckCircle2 size={18} aria-hidden="true" />
                    ) : (
                      <XCircle size={18} aria-hidden="true" />
                    )}
                    {result.correct ? "Correct!" : "Wrong answer." + answerNote}
                  </span>
                  <span className="mono">+{result.points} pts</span>
                </div>
              )}

              {timeUp && (
                <div className="banner banner-warning">
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                    <Clock size={18} aria-hidden="true" />
                    Time&apos;s up!{answerNote}
                  </span>
                  <span className="mono">+0 pts</span>
                </div>
              )}

              <div className="play-footer">
                <span style={{ fontSize: 13, color: "var(--on-surface-muted)" }}>
                  {result !== null || timeUp
                    ? "Ready for the next round? Press Enter."
                    : "Faster answers earn up to +50 bonus points. Tip: press A–D to answer."}
                </span>

                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void loadQuestion()}
                >
                  <span>Next question</span>
                  <ArrowRight size={16} aria-hidden="true" />
                </button>
              </div>
            </>
          ) : null}
        </section>
      </div>
    </main>
  );
}
