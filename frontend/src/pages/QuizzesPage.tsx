import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { listQuizzes, loadQuiz, saveQuiz } from "../api/client";
import type { NewQuestionPayload, QuizDraft, QuizSummary } from "../types";

const blankQuestion = (): NewQuestionPayload => ({ text: "", options: ["", "", "", ""], answerIndex: 0 });
const message = (error: unknown) => error instanceof Error ? error.message : "Something went wrong.";

export function QuizLibrary() {
  const [rows, setRows] = useState<QuizSummary[]>();
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    listQuizzes().then(data => active && setRows(data)).catch(e => active && setError(message(e)));
    return () => { active = false; };
  }, []);
  return <main className="page-main"><div className="page-container quiz-stack">
    <header className="quiz-bar"><h1 className="page-title">My quizzes</h1>
      <Link className="btn btn-primary" to="/quizzes/new">New quiz</Link></header>
    {error && <p role="alert">{error}</p>}
    {!error && !rows && <p>Loading quizzes…</p>}
    {rows?.length === 0 && <p className="card">Create your first quiz to start adding questions.</p>}
    {rows?.map(row => <Link className="card quiz-bar quiz-link" key={row.id} to={"/quizzes/" + row.id}>
      <strong>{row.title}</strong><span>Draft · {row.questionCount} questions</span>
    </Link>)}
  </div></main>;
}

export function QuizEditorRoute() {
  const { id } = useParams();
  return <QuizEditor key={id} id={id === "new" ? undefined : id} />;
}

function QuizEditor({ id }: { id?: string }) {
  const navigate = useNavigate();
  const [draft, setDraft] = useState<QuizDraft>({ title: "", questions: [] });
  const [revision, setRevision] = useState<number>();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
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
      const result = await saveQuiz({ title: draft.title, questions: draft.questions }, id, revision);
      setRevision(result.revision);
      setSaved(true);
      if (!id) navigate("/quizzes/" + result.id, { replace: true });
    } catch (e) { setError(message(e)); }
    finally { setSaving(false); }
  }

  return <main className="page-main"><div className="page-container quiz-stack">
    <Link to="/quizzes">← My quizzes</Link>
    <h1 className="page-title">{preview ? draft.title : id ? "Edit draft" : "New quiz"}</h1>
    {error && <p className="banner banner-error" role="alert">{error}</p>}
    {id && !revision ? !error && <p>Loading draft…</p> : preview ?
      <Preview draft={draft} close={() => setPreview(false)} /> :
      <form onSubmit={submit}>
        <fieldset disabled={saving} className="quiz-stack quiz-fields">
          <label className="field">Quiz title<input className="input" required value={draft.title}
            onChange={e => change({ ...draft, title: e.target.value })} /></label>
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
          </section>)}
          <div className="quiz-actions">
            <button type="button" className="btn btn-secondary" onClick={() => change({ ...draft, questions: [...draft.questions, blankQuestion()] })}>Add question</button>
            <button type="submit" className="btn btn-primary">{saving ? "Saving…" : "Save draft"}</button>
            <button type="submit" value="preview" className="btn btn-secondary" disabled={!draft.questions.length}>Preview as student</button>
          </div>
          {saved && <p role="status">Draft saved.</p>}
        </fieldset>
      </form>}
  </div></main>;
}

function Preview({ draft, close }: { draft: QuizDraft; close: () => void }) {
  const [index, setIndex] = useState(0);
  const [choice, setChoice] = useState<number>();
  const q = draft.questions[index];
  return <section className="card quiz-stack">
    <div className="quiz-bar"><span>Student preview</span><button className="btn btn-ghost" onClick={close}>Back to editor</button></div>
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
