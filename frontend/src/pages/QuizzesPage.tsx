import { ArrowDown, ArrowLeft, ArrowUp, Copy, Layers, Music, Play, Plus, Sparkles, Trash2, Upload } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useBlocker, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api, deleteQuiz, generateQuestions, roomRequest, listQuizzes, loadQuiz, mediaUrl, saveQuiz, uploadAudio, USE_MOCK } from "../api/client";
import { ChoiceFields } from "../components/ChoiceFields";
import { DeckSetup } from "../components/DeckSetup";
import { importQuestions } from "../importQuestions";
import { AnswerTiles, plural, usePageTitle } from "../components/ui";
import type { NewQuestionPayload, QuizDraft, QuizSummary } from "../types";

const blankQuestion = (): NewQuestionPayload => ({ text: "", options: ["", "", "", ""], answerIndex: 0 });
const message = (error: unknown) => error instanceof Error ? error.message : "Something went wrong.";

export function QuizLibrary() {
  usePageTitle("My decks");
  const navigate = useNavigate();
  const [rows, setRows] = useState<QuizSummary[]>();
  const [setup, setSetup] = useState<string>();
  const [doomed, setDoomed] = useState<string>();
  const [folder, setFolder] = useState<string>();
  const [picked, setPicked] = useState<string[]>([]);
  const [mergeName, setMergeName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const reload = () => listQuizzes().then(setRows).catch(e => setError(message(e)));
  useEffect(() => { void reload(); }, []);
  async function challenge(quizId: string) {
    setBusy(true);
    setError("");
    try { navigate("/reports/" + (await roomRequest<{ code: string }>("/practice", { quizId })).code); }
    catch (e) { setError(message(e)); setBusy(false); }
  }
  async function change(work: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try { await work(); await reload(); }
    catch (e) { setError(message(e)); }
    finally { setBusy(false); setDoomed(undefined); }
  }
  const folders = [...new Set(rows?.map(r => r.folder).filter(Boolean) as string[])].sort();
  const shown = rows?.filter(r => folder === undefined || r.folder === folder);
  const move = (row: QuizSummary, value: string) => {
    const name = value === "+" ? window.prompt("Name the new folder")?.trim() : value;
    if (name === undefined) return;
    void change(() => api("/quizzes/" + row.id + "/folder", { folder: name }));
  };
  async function merge(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { id } = await api<{ id: string }>("/quizzes/merge", { ids: picked, title: mergeName });
      navigate("/quizzes/" + id);
    } catch (e) { setError(message(e)); setBusy(false); }
  }
  return <main className="page-main"><div className="page-container quiz-stack">
    <header className="quiz-bar"><h1 className="page-title">My decks</h1>
      <div className="quiz-actions">
        <Link className="btn btn-ghost" to="/reports">Match history</Link>
        <Link className="btn btn-secondary" to="/quizzes/new"><Plus size={18} aria-hidden="true" />Build by hand</Link>
        <Link className="btn btn-primary" to="/quizzes/new?ai=1"><Sparkles size={18} aria-hidden="true" />Generate with AI</Link>
      </div></header>
    {folders.length > 0 && <div className="quiz-actions" role="group" aria-label="Folders">
      {[undefined, ...folders].map(name => <button key={name ?? ""} type="button" aria-pressed={folder === name}
        className={"btn " + (folder === name ? "btn-primary" : "btn-ghost")} onClick={() => setFolder(name)}>{name ?? "All decks"}</button>)}
    </div>}
    {error && <p className="banner banner-error" role="alert">{error}</p>}
    {!error && !rows && <p className="muted" role="status">Loading decks…</p>}
    {rows?.length === 0 && <section className="card empty"><Layers size={40} aria-hidden="true" />
      <h2 className="card-title">No decks yet</h2><p>Build your first deck, or borrow a ready-made one from Discover.</p>
      {!USE_MOCK && <Link className="btn btn-secondary" to="/discover">Browse public decks</Link>}</section>}
    {picked.length > 0 && <form className="card merge-bar" onSubmit={merge}>
      <label className="field">Merge {plural(picked.length, "deck")} into<input className="input" required maxLength={120}
        placeholder="Name of the new deck" value={mergeName} onChange={e => setMergeName(e.target.value)} /></label>
      <button className="btn btn-primary" disabled={busy || picked.length < 2 || !mergeName.trim()}>Merge</button>
      <button type="button" className="btn btn-ghost" onClick={() => setPicked([])}>Clear</button>
    </form>}
    {shown?.map(row => <article className="card deck" key={row.id}>
      <div className="deck-head">
        <h2 className="card-title"><Link className="quiz-link" to={"/quizzes/" + row.id}>{row.title}</Link></h2>
        <p className="page-subtitle">{[plural(row.questionCount, "question"), row.status === "published" ? "Published" : "Draft, publish it to play",
          row.visibility === "public" && (row.hidden ? "Hidden by a moderator" : "Public"), row.folder].filter(Boolean).join(" · ")}</p>
      </div>
      <div className="quiz-actions">
        {row.status === "published" && <>
          {!USE_MOCK && <button type="button" className="btn btn-primary" aria-expanded={setup === row.id}
            onClick={() => { setDoomed(undefined); setSetup(row.id); }}>Host match</button>}
          <Link className="btn btn-secondary" to={"/play?deck=" + row.id}><Play size={16} aria-hidden="true" />Play solo</Link>
          {!USE_MOCK && <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void challenge(row.id)}>Challenge a friend</button>}</>}
        <Link className={"btn " + (row.status === "published" ? "btn-ghost" : "btn-secondary")} to={"/quizzes/" + row.id}>Edit</Link>
        {!USE_MOCK && <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void change(() => api("/quizzes/" + row.id + "/copy", {}))}>
          <Copy size={16} aria-hidden="true" />Copy</button>}
        <button type="button" className="btn btn-ghost" disabled={busy} aria-label={"Delete " + row.title}
          onClick={() => { setSetup(undefined); setDoomed(row.id); }}><Trash2 size={16} aria-hidden="true" />Delete</button>
      </div>
      {!USE_MOCK && <div className="deck-extras">
        <label className="check"><input type="checkbox" checked={picked.includes(row.id)}
          onChange={e => setPicked(e.target.checked ? [...picked, row.id] : picked.filter(id => id !== row.id))} />Select to merge</label>
        <label className="folder-pick">Folder<select className="select" value={row.folder || ""} disabled={busy} onChange={e => move(row, e.target.value)}>
          <option value="">None</option>
          {folders.map(name => <option key={name} value={name}>{name}</option>)}
          <option value="+">New folder…</option>
        </select></label>
      </div>}
      {doomed === row.id && <section className="deck-panel" role="alert">
        <p>Delete “{row.title}”? This can’t be undone. Past match recaps stay, and challenge links you shared keep working.</p>
        <div className="quiz-actions"><button type="button" className="btn btn-danger" disabled={busy} onClick={() => void change(() => deleteQuiz(row.id))}>Delete deck</button>
          <button type="button" className="btn btn-ghost" onClick={() => setDoomed(undefined)}>Keep it</button></div>
      </section>}
      {setup === row.id && <DeckSetup deck={row} close={() => setSetup(undefined)} />}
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
  const [pasted, setPasted] = useState("");
  const [importNote, setImportNote] = useState("");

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
  function bringIn(text: string) {
    setError("");
    setImportNote("");
    try {
      const { questions, skipped } = importQuestions(text);
      const room = 100 - draft.questions.length;
      if (!questions.length) { setError("No questions found. Check the format described above the box."); return; }
      change({ ...draft, questions: [...draft.questions, ...questions.slice(0, room)] });
      setPasted("");
      setImportNote("Added " + plural(Math.min(room, questions.length), "question") + "." +
        (skipped ? " Skipped " + plural(skipped, "row") + " that did not fit the format." : "") +
        (questions.length > room ? " A deck holds up to 100." : ""));
    } catch (e) { setError(message(e)); }
  }
  async function attach(index: number, file?: File) {
    if (!file) return;
    setError("");
    try {
      const audio = await uploadAudio(file);
      dirty.current = true;
      setSaved(false);
      setDraft(current => ({ ...current, questions: current.questions.map((q, i) => i === index ? { ...q, audio } : q) }));
    } catch (e) { setError(message(e)); }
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
      const result = await saveQuiz({ status, title: draft.title, questions: draft.questions,
        visibility: draft.visibility, folder: draft.folder }, id, revision);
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
          <div className="form-row-2">
            <label className="field">Who can use it<select className="select" value={draft.visibility || "private"}
              onChange={e => change({ ...draft, visibility: e.target.value as "private" | "public" })}>
              <option value="private">Only me</option>
              <option value="public">Public: anyone signed in, once published</option>
            </select>{draft.visibility === "public" && <small>Your first name is shown with the deck.</small>}</label>
            <label className="field">Folder<input className="input" maxLength={60} value={draft.folder || ""} placeholder="Optional"
              onChange={e => change({ ...draft, folder: e.target.value })} /></label>
          </div>
          <details className="card">
            <summary><Upload size={18} aria-hidden="true" />Import from a spreadsheet or Quizlet</summary>
            <div className="quiz-stack">
              <p className="muted">Spreadsheet (CSV): question, four choices, then the right one (1 to 4). Quizlet: export with a tab between term and definition.</p>
              <label className="field">Choose a CSV file<input className="input" type="file" accept=".csv,.tsv,.txt,text/csv,text/plain"
                onChange={e => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void file.text().then(bringIn); }} /></label>
              <label className="field">Or paste here<textarea className="textarea" value={pasted} onChange={e => setPasted(e.target.value)} /></label>
              <div><button type="button" className="btn btn-secondary" disabled={!pasted.trim()} onClick={() => bringIn(pasted)}>Add these questions</button></div>
              {importNote && <p role="status">{importNote}</p>}
            </div>
          </details>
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
            {!USE_MOCK && <div className="question-tools">
              {q.audio ? <><audio controls src={mediaUrl(q.audio)} aria-label={"Audio for question " + (index + 1)} />
                <button type="button" className="btn btn-ghost" onClick={() => updateQuestion(index, { ...q, audio: undefined })}>Remove audio</button></>
                : <label className="btn btn-ghost file-button"><Music size={16} aria-hidden="true" />Add audio (up to 1 MB)
                  <input type="file" accept="audio/*" onChange={e => { const file = e.target.files?.[0]; e.target.value = ""; void attach(index, file); }} /></label>}
            </div>}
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
