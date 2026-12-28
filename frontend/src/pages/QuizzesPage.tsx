import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { deleteQuiz, generateQuestions, roomRequest, listQuizzes, loadQuiz, saveQuiz } from "../api/client";
import type { NewQuestionPayload, QuizDraft, QuizSummary } from "../types";

const blankQuestion = (): NewQuestionPayload => ({ text: "", options: ["", "", "", ""], answerIndex: 0 });
const message = (error: unknown) => error instanceof Error ? error.message : "Something went wrong.";

export function QuizLibrary() {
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
      <Link to="/reports">Match history</Link><Link className="btn btn-primary" to="/quizzes/new?ai=1">Generate with AI</Link><Link to="/quizzes/new">Build by hand</Link></header>
    {error && <p role="alert">{error}</p>}
    {!error && !rows && <p>Loading decks…</p>}
    {rows?.length === 0 && <p className="card">Build your first deck to start a match.</p>}
    {rows?.map(row => <article className="card quiz-bar" key={row.id}>
      <Link className="quiz-link" to={"/quizzes/" + row.id}><strong>{row.title}</strong></Link><span>{row.status === "published" ? "Published" : "Draft"} · {row.questionCount} questions</span>
      {row.status === "published" && <button className="btn btn-secondary" disabled={hosting} onClick={() => { setSetup(row); setLength(row.questionCount); }}>Host match</button>}
      {row.status === "published" && <button className="btn btn-secondary" disabled={hosting} onClick={() => void launch(row.id, true)}>Challenge a friend</button>}
      {row.status === "published" && <Link className="btn btn-secondary" to={"/play?deck=" + row.id}>Play solo</Link>}
      <button className="btn btn-ghost" disabled={hosting} onClick={() => setDoomed(row.id)}>Delete</button>
      {doomed === row.id && <section className="mission-setup quiz-stack" role="alert">
        <p>Delete “{row.title}”? This can’t be undone. Past match recaps stay, and challenge links you shared keep working.</p>
        <div className="quiz-actions"><button className="btn btn-primary" disabled={hosting} onClick={() => void remove(row.id)}>Delete deck</button>
          <button className="btn btn-ghost" onClick={() => setDoomed(undefined)}>Keep it</button></div>
      </section>}
      {setup?.id === row.id && <section className="mission-setup quiz-stack">
        <h2>Choose your game</h2>
        <label className="field">Game mode<select className="select" value={game} onChange={e => setGame(e.target.value)}>
          <option value="orbit">Orbit Relay</option><option value="classic">Classic</option></select></label>
        <p>{game === "orbit" ? "Pilots fly independently. Each correct answer unlocks a decision: bank two stars or charge the next answer for four. Most stars wins." : "Everyone answers together against the clock. The answer is revealed when the question closes."}</p>
        <label className="field">Questions to play<input className="input" type="number" min={1} max={row.questionCount} value={length}
          onChange={e => setLength(Number(e.target.value))} /></label>
        <div className="quiz-actions"><button className="btn btn-primary" disabled={hosting || length < 1 || length > row.questionCount} onClick={() => void launch(row.id)}>Open lobby</button>
        <button className="btn btn-ghost" onClick={() => setSetup(undefined)}>Cancel</button></div>
      </section>}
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
  const [saved, setSaved] = useState(false);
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

  function change(next: QuizDraft) {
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
      if (!id) navigate("/quizzes/" + result.id, { replace: true });
    } catch (e) { setError(message(e)); }
    finally { setSaving(false); }
  }

  return <main className="page-main"><div className="page-container quiz-stack">
    <Link to="/quizzes">← My decks</Link>
    <h1 className="page-title">{preview ? draft.title : id ? (draft.status === "published" ? "Edit published deck" : "Edit draft deck") : ai ? "Generate with AI" : "New deck"}</h1>
    {error && <p className="banner banner-error" role="alert">{error}</p>}
    {id && !revision ? !error && <p>Loading draft…</p> : preview ?
      <Preview draft={draft} close={() => setPreview(false)} /> :
      <form onSubmit={submit}>
        <fieldset disabled={saving || generating} className="quiz-stack quiz-fields">
          <label className="field">Deck name<input className="input" required value={draft.title}
            onChange={e => change({ ...draft, title: e.target.value })} /></label>
          <details className="card" open={ai || undefined}>
            <summary>Generate with AI</summary>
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
              <button type="button" className="btn btn-secondary" disabled={!notes.trim() || !level.trim()} onClick={() => void generate()}>
                Generate questions</button>
            </div>
          </details>
          {generating && <p role="status">Generating questions…</p>}
          {draft.questions.map((q, index) => <section className="card quiz-stack" key={index}>
            <div className="quiz-bar"><h2 className="card-title">Question {index + 1}</h2>
              <div className="quiz-actions">
                <button type="button" className="btn btn-ghost" disabled={!index} onClick={() => move(index, -1)}>Move up</button>
                <button type="button" className="btn btn-ghost" disabled={index === draft.questions.length - 1} onClick={() => move(index, 1)}>Move down</button>
                <button type="button" className="btn btn-ghost" onClick={() => change({ ...draft, questions: draft.questions.filter((_, i) => i !== index) })}>Remove</button>
              </div></div>
            <label className="field">Question text<textarea className="textarea" required value={q.text}
              onChange={e => updateQuestion(index, { ...q, text: e.target.value })} /></label>
            <div className="form-row-2">{q.options.map((option, i) => <label key={i} className="field">Choice {i + 1}
              <input className="input" required value={option} onChange={e => {
                const options: NewQuestionPayload["options"] = [...q.options];
                options[i] = e.target.value;
                updateQuestion(index, { ...q, options });
              }} /></label>)}</div>
            <label className="field">Correct answer<select className="select" value={q.answerIndex}
              onChange={e => updateQuestion(index, { ...q, answerIndex: Number(e.target.value) })}>
              {q.options.map((_, i) => <option key={i} value={i}>Choice {i + 1}</option>)}
            </select></label>
            {q.excerpt && <aside className="quiz-stack">
              <label className="field">Answer explanation<textarea className="textarea" value={q.explanation || ""}
                onChange={e => updateQuestion(index, { ...q, explanation: e.target.value })} /></label>
              <div><strong>Supporting excerpt</strong><blockquote>{q.excerpt}</blockquote></div>
              <button type="button" className="btn btn-secondary" onClick={() => void generate(index)}>Regenerate this question</button>
            </aside>}
          </section>)}
          <div className="quiz-actions">
            <button type="button" className="btn btn-secondary" onClick={() => change({ ...draft, questions: [...draft.questions, blankQuestion()] })}>Add question</button>
            <button type="submit" className="btn btn-primary">{saving ? "Saving…" : "Save draft"}</button>
            <button type="submit" value="publish" className="btn btn-primary" disabled={!draft.questions.length}>
              {draft.status === "published" ? "Update published deck" : "Publish deck"}</button>
            <button type="submit" value="preview" className="btn btn-secondary" disabled={!draft.questions.length}>Preview as player</button>
          </div>
          {saved && <p role="status">{draft.status === "published" ? "Deck published." : "Draft saved."}</p>}
        </fieldset>
      </form>}
  </div></main>;
}

function Preview({ draft, close }: { draft: QuizDraft; close: () => void }) {
  const [index, setIndex] = useState(0);
  const [choice, setChoice] = useState<number>();
  const q = draft.questions[index];
  return <section className="card quiz-stack">
    <div className="quiz-bar"><span>Player preview</span><button className="btn btn-ghost" onClick={close}>Back to editor</button></div>
    {q ? <>
      <span>Question {index + 1} of {draft.questions.length}</span>
      <h2 className="question-text">{q.text}</h2>
      <div className="options-grid">{q.options.map((option, i) => <button key={i} className="option-btn"
        disabled={choice !== undefined} onClick={() => setChoice(i)}>{option}</button>)}</div>
      {choice !== undefined && <><p role="status">{choice === q.answerIndex ? "Correct!" : "Correct answer: " + q.options[q.answerIndex]}</p>
        <button className="btn btn-primary" onClick={() => { setIndex(index + 1); setChoice(undefined); }}>
          {index + 1 === draft.questions.length ? "Finish preview" : "Next question"}</button></>}
    </> : <h2 className="card-title">Preview complete</h2>}
  </section>;
}
