// Public decks: search, preview, favorite, copy, host and report.
import { Check, Copy, Flag, Search, Star } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api/client";
import { DeckSetup } from "../components/DeckSetup";
import { LETTERS, plural, usePageTitle } from "../components/ui";

interface PublicDeck { id: string; title: string; author: string; questionCount: number; own: boolean; starter: boolean; favorite: boolean }
interface Preview { questions: { text: string; options: string[]; answerIndex: number }[] }
type Panel = { id: string; kind: "preview" | "host" | "homework" | "report" };

export function LibraryPage() {
  usePageTitle("Discover decks");
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const [favorites, setFavorites] = useState(false);
  const [decks, setDecks] = useState<PublicDeck[]>();
  const [panel, setPanel] = useState<Panel>();
  const [preview, setPreview] = useState<Preview>();
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const fail = (e: unknown) => setError((e as Error).message);
  useEffect(() => {
    let active = true;
    const wait = window.setTimeout(() => api<PublicDeck[]>("/library?q=" + encodeURIComponent(search) + (favorites ? "&favorites=1" : ""))
      .then(rows => { if (active) { setDecks(rows); setError(""); } }).catch(e => active && fail(e)), search ? 250 : 0);
    return () => { active = false; window.clearTimeout(wait); };
  }, [search, favorites]);

  function show(next: Panel) {
    setNote("");
    setReason("");
    setPreview(undefined);
    setPanel(panel?.id === next.id && panel.kind === next.kind ? undefined : next);
    if (next.kind === "preview") api<Preview>("/library/" + next.id).then(setPreview).catch(fail);
  }
  async function toggle(deck: PublicDeck) {
    try {
      await api("/library/" + deck.id + "/favorite", { favorite: !deck.favorite });
      setDecks(rows => rows?.map(r => r.id === deck.id ? { ...r, favorite: !r.favorite } : r));
    } catch (e) { fail(e); }
  }
  async function copy(id: string) {
    setBusy(true);
    try { navigate("/quizzes/" + (await api<{ id: string }>("/quizzes/" + id + "/copy", {})).id); }
    catch (e) { fail(e); setBusy(false); }
  }
  async function report(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await api("/library/" + panel!.id + "/report", { reason });
      setNote("Thanks. A moderator will look at it.");
      setPanel(undefined);
    } catch (e) { fail(e); }
    finally { setBusy(false); }
  }

  return <main className="page-main"><div className="page-container quiz-stack">
    <h1 className="page-title">Discover decks</h1>
    <div className="search-row">
      <label className="search-field"><Search size={18} aria-hidden="true" />
        <input className="input" type="search" aria-label="Search decks and questions" placeholder="Search decks and questions" value={search} onChange={e => setSearch(e.target.value)} /></label>
      <button type="button" className={"btn " + (favorites ? "btn-primary" : "btn-secondary")} aria-pressed={favorites} onClick={() => setFavorites(!favorites)}>
        <Star size={16} aria-hidden="true" />Favorites</button>
    </div>
    {error && <p className="banner banner-error" role="alert">{error}</p>}
    {note && <p className="banner banner-success" role="status">{note}</p>}
    {!decks && !error && <p className="muted" role="status">Loading decks…</p>}
    {decks?.length === 0 && <p className="muted">{favorites ? "No favorites yet. Star a deck to keep it here." : "No public decks match that."}</p>}
    {decks?.map(deck => <article key={deck.id} className="card deck">
      <div className="quiz-bar">
        <div><h2 className="card-title">{deck.title}</h2>
          <p className="page-subtitle">{plural(deck.questionCount, "question")} · {deck.starter ? "Starter deck" : "by " + deck.author}{deck.own && " (yours)"}</p></div>
        <button type="button" className="btn btn-ghost" aria-pressed={deck.favorite} aria-label={(deck.favorite ? "Remove " : "Add ") + deck.title + " favorite"} onClick={() => void toggle(deck)}>
          <Star size={18} aria-hidden="true" fill={deck.favorite ? "currentColor" : "none"} /></button>
      </div>
      <div className="quiz-actions">
        <button type="button" className="btn btn-primary" onClick={() => show({ id: deck.id, kind: "host" })}>Host match</button>
        <button type="button" className="btn btn-secondary" onClick={() => show({ id: deck.id, kind: "homework" })}>Homework</button>
        <button type="button" className="btn btn-secondary" onClick={() => navigate("/play?deck=" + deck.id)}>Play solo</button>
        <button type="button" className="btn btn-ghost" aria-expanded={panel?.id === deck.id && panel.kind === "preview"} onClick={() => show({ id: deck.id, kind: "preview" })}>Preview</button>
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void copy(deck.id)}><Copy size={16} aria-hidden="true" />Copy to my decks</button>
        {!deck.own && !deck.starter && <button type="button" className="btn btn-ghost" onClick={() => show({ id: deck.id, kind: "report" })}><Flag size={16} aria-hidden="true" />Report</button>}
      </div>
      {panel?.id === deck.id && (panel.kind === "host" || panel.kind === "homework") && <DeckSetup key={panel.kind} deck={deck} kind={panel.kind} close={() => setPanel(undefined)} />}
      {panel?.id === deck.id && panel.kind === "preview" && <div className="deck-panel">
        {!preview ? <p className="muted" role="status">Loading questions…</p> : <ol className="answer-list">{preview.questions.map((q, i) => <li key={i}>
          <strong>{i + 1}. {q.text}</strong>
          <span className="muted">{q.options.map((o, j) => <span key={j} className="preview-option">{LETTERS[j]}. {o}{j === q.answerIndex && <Check size={14} aria-label="Correct answer" />}</span>)}</span>
        </li>)}</ol>}
      </div>}
      {panel?.id === deck.id && panel.kind === "report" && <form className="deck-panel" onSubmit={report}>
        <label className="field">What is wrong with this deck?<textarea className="textarea" required maxLength={500} autoFocus value={reason} onChange={e => setReason(e.target.value)} /></label>
        <div className="quiz-actions"><button className="btn btn-primary" disabled={busy || !reason.trim()}>Send report</button>
          <button type="button" className="btn btn-ghost" onClick={() => setPanel(undefined)}>Cancel</button></div>
      </form>}
    </article>)}
  </div></main>;
}
