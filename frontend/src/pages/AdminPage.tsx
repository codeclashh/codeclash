import { Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, createQuestion, deleteQuestion, fetchAddedQuestions, fetchCacheStats, USE_MOCK } from "../api/client";
import { ChoiceFields } from "../components/ChoiceFields";
import { LETTERS, usePageTitle } from "../components/ui";
import type { CacheStats, CreatedQuestion, NewQuestionPayload } from "../types";

const CATEGORIES = ["Web", "Security", "Redis", "TypeScript", "JavaScript", "React", "Docker", "Networking", "Git", "SQL"];
const message = (e: unknown) => e instanceof Error ? e.message : "Something went wrong.";
const blank = (category: string): NewQuestionPayload => ({ category, text: "", options: ["", "", "", ""], answerIndex: 0 });

export function AdminPage() {
  usePageTitle("Question manager");
  const [draft, setDraft] = useState(blank("Web"));
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [added, setAdded] = useState<CreatedQuestion[]>();
  const [stats, setStats] = useState<CacheStats>();
  const [doomed, setDoomed] = useState<string>();

  const load = useCallback(async () => {
    try {
      setAdded(await fetchAddedQuestions());
      setStats(await fetchCacheStats());
    } catch (e) { setError(message(e)); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function run(work: () => Promise<unknown>, done: string) {
    setBusy(true); setNote(""); setError("");
    try {
      await work();
      setNote(done);
      await load();
    } catch (e) { setError(message(e)); }
    finally { setBusy(false); setDoomed(undefined); }
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!draft.text.trim() || draft.options.some(o => !o.trim())) {
      setError("Enter the question and all four choices.");
      return;
    }
    void run(async () => {
      await createQuestion(draft);
      setDraft(blank(draft.category!));
    }, "Question added. It can appear in solo play now.");
  }

  return <main className="page-main"><div className="page-container-wide quiz-stack">
    <header className="quiz-bar">
      <div><h1 className="page-title">Question manager</h1>
        <p className="page-subtitle">Questions here join the built-in tech set in solo play.</p></div>
      {stats && <span className="chip mono">Cache: {stats.hits} hits, {stats.misses} misses</span>}
    </header>
    {note && <p className="banner banner-success" role="status">{note}</p>}
    {error && <p className="banner banner-error" role="alert">{error}</p>}
    <div className="admin-grid">
      <form className="card quiz-stack" onSubmit={submit}>
        <h2 className="card-title">Add a question</h2>
        <label className="field">Question text<textarea className="textarea" required value={draft.text}
          placeholder="Which HTTP status code means the server understood the request but refuses to authorize it?"
          onChange={e => setDraft({ ...draft, text: e.target.value })} /></label>
        <ChoiceFields name="admin" question={draft} change={setDraft} />
        <label className="field">Category<select className="select" value={draft.category}
          onChange={e => setDraft({ ...draft, category: e.target.value })}>{CATEGORIES.map(c => <option key={c}>{c}</option>)}</select></label>
        <div><button className="btn btn-primary" disabled={busy}><Plus size={18} aria-hidden="true" />Add question</button></div>
      </form>
      <section className="quiz-stack">
        <h2 className="card-title">Added questions{added && " (" + added.length + ")"}</h2>
        {!added && !error && <p className="muted" role="status">Loading questions…</p>}
        {added?.length === 0 && <p className="muted">Questions you add are listed here.</p>}
        <ul className="recent-list">{added?.map(q => <li key={q.id} className="recent-item">
          <p><strong>{q.text}</strong></p>
          <small>{q.category} · Answer {LETTERS[q.answerIndex]}: {q.options[q.answerIndex]}</small>
          {doomed === q.id ? <div className="quiz-actions" role="alert"><span>Delete this question?</span>
            <button type="button" className="btn btn-danger" disabled={busy}
              onClick={() => void run(() => deleteQuestion(q.id), "Question deleted.")}>Delete</button>
            <button type="button" className="btn btn-ghost" onClick={() => setDoomed(undefined)}>Keep it</button></div>
            : <button type="button" className="btn btn-ghost" aria-label={"Delete: " + q.text} onClick={() => setDoomed(q.id)}><Trash2 size={16} aria-hidden="true" />Delete</button>}
        </li>)}</ul>
      </section>
    </div>
    {!USE_MOCK && <ReportedDecks />}
  </div></main>;
}

interface Reported {
  id: string; title: string; author: string; hidden: boolean; count: number; reasons: string[];
  questions: { text: string; options: string[]; answerIndex: number }[];
}
function ReportedDecks() {
  const [rows, setRows] = useState<Reported[]>();
  const [error, setError] = useState("");
  const load = useCallback(() => api<Reported[]>("/admin/reports").then(setRows).catch(e => setError(message(e))), []);
  useEffect(() => { void load(); }, [load]);
  async function act(id: string, action: "hide" | "restore" | "dismiss") {
    setError("");
    try { await api("/admin/reports/" + id, { action }); await load(); }
    catch (e) { setError(message(e)); }
  }
  return <section className="quiz-stack">
    <h2 className="card-title">Reported decks{rows && " (" + rows.length + ")"}</h2>
    {error && <p className="banner banner-error" role="alert">{error}</p>}
    {rows?.length === 0 && <p className="muted">Nothing has been reported.</p>}
    <ul className="recent-list">{rows?.map(deck => <li key={deck.id} className="recent-item">
      <p><strong>{deck.title}</strong> by {deck.author}{deck.hidden && " · hidden"}</p>
      <ul>{deck.reasons.map((reason, i) => <li key={i}><small>“{reason}”</small></li>)}</ul>
      <details><summary>{deck.questions.length} questions</summary>
        <ol className="answer-list">{deck.questions.map((q, i) => <li key={i}>{q.text}<small>{q.options.join(" · ")} (answer {LETTERS[q.answerIndex]})</small></li>)}</ol></details>
      <div className="quiz-actions">
        <button type="button" className="btn btn-danger" onClick={() => void act(deck.id, deck.hidden ? "restore" : "hide")}>{deck.hidden ? "Show again" : "Hide from Discover"}</button>
        <button type="button" className="btn btn-ghost" onClick={() => void act(deck.id, "dismiss")}>Dismiss reports</button>
      </div>
    </li>)}</ul>
  </section>;
}
