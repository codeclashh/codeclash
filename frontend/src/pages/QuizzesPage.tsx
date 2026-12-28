import { ArrowDown, ArrowLeft, ArrowUp, Layers, Play, Plus, Rocket, Sparkles, Trash2, Users } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useBlocker, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { deleteQuiz, generateQuestions, roomRequest, listQuizzes, loadQuiz, saveQuiz } from "../api/client";
import { ChoiceFields } from "../components/ChoiceFields";
import { AnswerTiles, plural, usePageTitle } from "../components/ui";
import type { NewQuestionPayload, QuizDraft, QuizSummary } from "../types";

const blankQuestion = (): NewQuestionPayload => ({ text: "", options: ["", "", "", ""], answerIndex: 0 });
const message = (error: unknown) => error instanceof Error ? error.message : "Something went wrong.";

const GAMES = [
  { id: "orbit", name: "Orbit Relay", icon: Rocket, about: "Everyone plays at their own pace. Bank two stars per correct answer, or risk them for four." },
  { id: "classic", name: "Classic", icon: Users, about: "Everyone answers together against a 15-second clock. Fast answers score more." },
];

export function QuizLibrary() {
  usePageTitle("My decks");
  const navigate = useNavigate();
  const [hosting, setHosting] = useState(false);
  const [setup, setSetup] = useState<QuizSummary>();
  const [game, setGame] = useState("orbit");
  const [length, setLength] = useState(1);
  async function launch(quizId: string, practice = false) {
    setHosting(true);
    setError("");
    try {
      const { code } = await roomRequest<{ code: string }>(practice ? "/practice" : "", practice ? { quizId } : { quizId, game, length });
      navigate((practice ? "/reports/" : "/host/") + code);
    } catch (e) { setError(message(e)); }
    finally { setHosting(false); }
  }
  const [rows, setRows] = useState<QuizSummary[]>();
  const [doomed, setDoomed] = useState<string>();
  async function remove(id: string) {
    setHosting(true);
    setError("");
    try {
      await deleteQuiz(id);
      setRows(current => current?.filter(row => row.id !== id));
    } catch (e) { setError(message(e)); }
    finally { setHosting(false); setDoomed(undefined); }
  }
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    listQuizzes().then(data => active && setRows(data)).catch(e => active && setError(message(e)));
    return () => { active = false; };
  }, []);
  return <main className="page-main"><div className="page-container quiz-stack">
    <header className="quiz-bar"><h1 className="page-title">My decks</h1>
      <div className="quiz-actions">
        <Link className="btn btn-ghost" to="/reports">Match history</Link>
        <Link className="btn btn-secondary" to="/quizzes/new"><Plus size={18} aria-hidden="true" />Build by hand</Link>
        <Link className="btn btn-primary" to="/quizzes/new?ai=1"><Sparkles size={18} aria-hidden="true" />Generate with AI</Link>
      </div></header>
    {error && <p className="banner banner-error" role="alert">{error}</p>}
    {!error && !rows && <p className="muted" role="status">Loading decks…</p>}
    {rows?.length === 0 && <section className="card empty"><Layers size={40} aria-hidden="true" />
      <h2 className="card-title">No decks yet</h2><p>Build your first deck to start a match. Write the questions yourself, or paste some text and let AI draft them.</p></section>}
    {rows?.map(row => <article className="card deck" key={row.id}>
      <div className="deck-head">
        <h2 className="card-title"><Link className="quiz-link" to={"/quizzes/" + row.id}>{row.title}</Link></h2>
        <p className="page-subtitle">{plural(row.questionCount, "question")} · {row.status === "published" ? "Published" : "Draft, publish it to play"}</p>
      </div>
      <div className="quiz-actions">
        {row.status === "published" && <>
          <button type="button" className="btn btn-primary" disabled={hosting} aria-expanded={setup?.id === row.id}
            onClick={() => { setDoomed(undefined); setSetup(row); setLength(row.questionCount); }}>Host match</button>
          <Link className="btn btn-secondary" to={"/play?deck=" + row.id}><Play size={16} aria-hidden="true" />Play solo</Link>
          <button type="button" className="btn btn-secondary" disabled={hosting} onClick={() => void launch(row.id, true)}>Challenge a friend</button></>}
        <Link className={"btn " + (row.status === "published" ? "btn-ghost" : "btn-secondary")} to={"/quizzes/" + row.id}>Edit</Link>
        <button type="button" className="btn btn-ghost" disabled={hosting} aria-label={"Delete " + row.title}
          onClick={() => { setSetup(undefined); setDoomed(row.id); }}><Trash2 size={16} aria-hidden="true" />Delete</button>
      </div>
      {doomed === row.id && <section className="deck-panel" role="alert">
        <p>Delete “{row.title}”? This can’t be undone. Past match recaps stay, and challenge links you shared keep working.</p>
        <div className="quiz-actions"><button type="button" className="btn btn-danger" disabled={hosting} onClick={() => void remove(row.id)}>Delete deck</button>
          <button type="button" className="btn btn-ghost" onClick={() => setDoomed(undefined)}>Keep it</button></div>
      </section>}
      {setup?.id === row.id && <form className="deck-panel" onSubmit={e => { e.preventDefault(); void launch(row.id); }}>
        <fieldset className="mode-picker"><legend>Choose your game</legend>
          {GAMES.map(({ id, name, icon: Icon, about }) => <label key={id} className="mode-option">
            <input type="radio" name="game" value={id} checked={game === id} onChange={() => setGame(id)} />
            <strong className="with-icon"><Icon size={20} aria-hidden="true" />{name}</strong><small>{about}</small></label>)}
        </fieldset>
        <label className="field short-field">Questions to play<input className="input" type="number" required min={1} max={row.questionCount} value={length || ""}
          onChange={e => setLength(Number(e.target.value))} /></label>
        <div className="quiz-actions"><button className="btn btn-primary" disabled={hosting}>Open lobby</button>
          <button type="button" className="btn btn-ghost" onClick={() => setSetup(undefined)}>Cancel</button></div>
      </form>}
    </article>)}
  </div></main>;
}

export function QuizEditorRoute() {
  const { id } = useParams();
  return <QuizEditor key={id} id={id === "new" ? undefined : id} />;
}

function QuizEditor({ id }: { id?: string }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const ai = params.get("ai") === "1";
  const [draft, setDraft] = useState<QuizDraft>({ title: "", questions: [] });
  const [revision, setRevision] = useState<number>();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  // The first save moves to the deck's own address, which starts this editor afresh.
  const [saved, setSaved] = useState(useLocation().state?.saved === true);
  const dirty = useRef(false);
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty.current && currentLocation.pathname !== nextLocation.pathname);
  const [notes, setNotes] = useState("");
  const [level, setLevel] = useState("Medium");
  const [count, setCount] = useState(5);
  const [generating, setGenerating] = useState(false);
  const [preview, setPreview] = useState(false);

  useEffect(() => {
    if (!id) return;
    let active = true;
    loadQuiz(id).then(quiz => {
      if (active) { setDraft(quiz); setRevision(quiz.revision); }
    }).catch(e => active && setError(message(e)));
    return () => { active = false; };
  }, [id]);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (dirty.current) event.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  function change(next: QuizDraft) {
    dirty.current = true;
    setDraft(next);
    setSaved(false);
  }
  function updateQuestion(index: number, question: NewQuestionPayload) {
    change({ ...draft, questions: draft.questions.map((q, i) => i === index ? question : q) });
  }
  async function generate(index?: number) {
    const current = index === undefined ? undefined : draft.questions[index];
    const source = notes.trim() || current?.excerpt;
    if (!source || !level.trim()) {
      setError("Enter source material and a difficulty before generating.");
      return;
    }
    setGenerating(true);
    setError("");
    try {
      const questions = await generateQuestions(source, level, current ? 1 : count, current?.text);
      if (index === undefined) change({ ...draft, questions: [...draft.questions, ...questions] });
      else updateQuestion(index, questions[0]);
    } catch (e) { setError(message(e)); }
    finally { setGenerating(false); }
  }
  function move(index: number, offset: number) {
    const questions = [...draft.questions];
    [questions[index], questions[index + offset]] = [questions[index + offset], questions[index]];
    change({ ...draft, questions });
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (!draft.title.trim() || draft.questions.some(q => !q.text.trim() || q.options.some(o => !o.trim()))) {
      setError("Enter a title, question text, and four non-empty choices for each question.");
      return;
    }
    const action = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
    if (action === "preview") { setPreview(true); return; }
    setSaving(true);
    try {
      const status = action === "publish" ? "published" : "draft";
      const result = await saveQuiz({ status, title: draft.title, questions: draft.questions }, id, revision);
      setDraft({ ...draft, status });
      setRevision(result.revision);
      setSaved(true);
      dirty.current = false;
      if (!id) navigate("/quizzes/" + result.id, { replace: true, state: { saved: true } });
    } catch (e) { setError(message(e)); }
    finally { setSaving(false); }
  }

  const live = draft.status === "published";
  const title = id ? (live ? "Edit published deck" : "Edit draft deck") : ai ? "Generate with AI" : "New deck";
  usePageTitle(title);
  return <main className="page-main"><div className="page-container quiz-stack">
    <Link className="text-link with-icon" to="/quizzes"><ArrowLeft size={18} aria-hidden="true" />My decks</Link>
    <h1 className="page-title">{preview ? draft.title : title}</h1>
    {id && !revision ? error ? <p className="banner banner-error" role="alert">{error}</p> : <p className="muted" role="status">Loading the deck…</p> : preview ?
      <Preview draft={draft} close={() => setPreview(false)} /> :
      <form onSubmit={submit} noValidate>
        <fieldset disabled={saving || generating} className="quiz-stack quiz-fields">
          <label className="field">Deck name<input className="input" required maxLength={120} value={draft.title}
            onChange={e => change({ ...draft, title: e.target.value })} /></label>
          <details className="card" open={ai || undefined}>
            <summary><Sparkles size={18} aria-hidden="true" />Generate with AI</summary>
            <div className="quiz-stack">
              <label className="field">Source material<textarea className="textarea" maxLength={12000} value={notes} placeholder="Paste anything to make questions from: docs, an article, your own notes."
                onChange={e => setNotes(e.target.value)} /></label>
              <div className="form-row-2">
                <label className="field">Difficulty<input className="input" maxLength={80} value={level}
                  onChange={e => setLevel(e.target.value)} /></label>
                <label className="field">Question count<select className="select" value={count} onChange={e => setCount(Number(e.target.value))}>
                  {Array.from({ length: 10 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
                </select></label>
              </div>
              <small>Your source material is sent to the configured AI provider. Review each answer against its excerpt before publishing.</small>
              <div><button type="button" className="btn btn-secondary" disabled={!notes.trim() || !level.trim()} onClick={() => void generate()}>
                {generating ? "Generating…" : "Generate questions"}</button></div>
            </div>
          </details>
          {draft.questions.map((q, index) => <section className="card quiz-stack" key={index} aria-label={"Question " + (index + 1)}>
            <div className="quiz-bar"><h2 className="card-title">Question {index + 1}</h2>
              <div className="quiz-actions">
                <button type="button" className="btn btn-ghost" aria-label="Move up" title="Move up" disabled={!index} onClick={() => move(index, -1)}><ArrowUp size={18} aria-hidden="true" /></button>
                <button type="button" className="btn btn-ghost" aria-label="Move down" title="Move down" disabled={index === draft.questions.length - 1} onClick={() => move(index, 1)}><ArrowDown size={18} aria-hidden="true" /></button>
                <button type="button" className="btn btn-ghost" onClick={() => change({ ...draft, questions: draft.questions.filter((_, i) => i !== index) })}><Trash2 size={16} aria-hidden="true" />Remove</button>
              </div></div>
            <label className="field">Question text<textarea className="textarea" required maxLength={600} value={q.text}
              onChange={e => updateQuestion(index, { ...q, text: e.target.value })} /></label>
            <ChoiceFields name={String(index)} question={q} change={next => updateQuestion(index, next)} />
            {q.excerpt && <aside className="quiz-stack">
              <label className="field">Answer explanation<textarea className="textarea" value={q.explanation || ""}
                onChange={e => updateQuestion(index, { ...q, explanation: e.target.value })} /></label>
              <div><strong>Supporting excerpt</strong><blockquote>{q.excerpt}</blockquote></div>
              <div><button type="button" className="btn btn-secondary" onClick={() => void generate(index)}>Regenerate this question</button></div>
            </aside>}
          </section>)}
          <button type="button" className="add-question" disabled={draft.questions.length >= 100}
            onClick={() => change({ ...draft, questions: [...draft.questions, blankQuestion()] })}><Plus size={20} aria-hidden="true" />Add question</button>
          <div className="save-bar">
            {error ? <p className="save-note is-error" role="alert">{error}</p>
              : <p className="save-note" role="status">{generating ? "Generating questions…" : saving ? "Saving…"
                : saved ? (live ? "Deck published." : "Draft saved.") : dirty.current ? "Unsaved changes" : ""}</p>}
            <div className="quiz-actions">
              <button type="submit" value="preview" className="btn btn-ghost" disabled={!draft.questions.length}>Preview as player</button>
              <button type="submit" value="draft" className="btn btn-secondary">{live ? "Move back to draft" : "Save draft"}</button>
              <button type="submit" value="publish" className="btn btn-primary" disabled={!draft.questions.length}>
                {live ? "Update published deck" : "Publish deck"}</button>
            </div>
          </div>
        </fieldset>
      </form>}
    {blocker.state === "blocked" && <div className="leave-bar" role="alertdialog" aria-label="Unsaved changes">
      <p><strong>Leave without saving?</strong> Your changes to this deck will be lost.</p>
      <div className="quiz-actions"><button type="button" className="btn btn-primary" autoFocus onClick={() => blocker.reset()}>Keep editing</button>
        <button type="button" className="btn btn-danger" onClick={() => blocker.proceed()}>Leave</button></div>
    </div>}
  </div></main>;
}

function Preview({ draft, close }: { draft: QuizDraft; close: () => void }) {
  const [index, setIndex] = useState(0);
  const [choice, setChoice] = useState<number>();
  const q = draft.questions[index];
  return <section className="card quiz-stack">
    <div className="quiz-bar"><span className="muted">Player preview</span><button type="button" className="btn btn-ghost" onClick={close}>Back to editor</button></div>
    {q ? <>
      <strong>Question {index + 1} of {draft.questions.length}</strong>
      <h2 className="question-text">{q.text}</h2>
      <AnswerTiles options={q.options} picked={choice} answerIndex={choice === undefined ? undefined : q.answerIndex} onPick={setChoice} />
      {choice !== undefined && <><p role="status" className={"banner " + (choice === q.answerIndex ? "banner-success" : "banner-error")}>
        {choice === q.answerIndex ? "Correct!" : "Correct answer: " + q.options[q.answerIndex]}</p>
        <div><button type="button" className="btn btn-primary" onClick={() => { setIndex(index + 1); setChoice(undefined); }}>
          {index + 1 === draft.questions.length ? "Finish preview" : "Next question"}</button></div></>}
    </> : <h2 className="card-title">Preview complete</h2>}
  </section>;
}
