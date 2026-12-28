import { useEffect, useState } from "react";
import { ArrowRight, BookOpen, Layers, Zap } from "lucide-react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { API_BASE_URL, startTeacherPreview, USE_MOCK } from "../api/client";
import { useAuth } from "../auth/AuthContext";

export function LoginPage() {
  const { isAuthenticated, isLoading, loginAsMock, login } = useAuth();
  const [local, setLocal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [params] = useSearchParams();
  useEffect(() => {
    if (!USE_MOCK) fetch(API_BASE_URL + "/auth/options").then(r => r.json())
      .then(options => setLocal(options.localPreview === true)).catch(() => {});
  }, []);
  if (!isLoading && isAuthenticated) return <Navigate to="/quizzes" replace />;
  async function preview() {
    setBusy(true); setError("");
    try { login(await startTeacherPreview()); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  return <main className="entry-stage"><div className="entry-layout">
    <div className="entry-brand"><Zap fill="currentColor" aria-hidden="true" />Trivia Showdown</div>
    <section className="entry-player">
      <Layers size={40} aria-hidden="true" />
      <h1>Join a <br />live quiz.</h1>
      <p>Bring the six-digit code from your teacher. Pick a nickname and meet your class in the lobby.</p>
      <Link className="btn entry-action" to="/join">Enter room code <ArrowRight size={20} /></Link>
    </section>
    <section className="entry-teacher">
      <BookOpen size={32} aria-hidden="true" /><h2>Teacher workspace</h2>
      <p>Prepare questions, host a game, and see how your class answered.</p>
      <a className="btn btn-primary" href={API_BASE_URL + "/auth/google"}>Sign in with Google <ArrowRight size={18}/></a>
      {local && <button className="btn btn-secondary" disabled={busy || isLoading} onClick={() => void preview()}>{busy ? "Opening…" : "Try a local teacher preview"}</button>}
      {USE_MOCK && <div className="quiz-actions"><button className="btn btn-secondary" onClick={() => loginAsMock("user")}>Demo as User</button>
        <button className="btn btn-secondary" onClick={() => loginAsMock("admin")}>Demo as Admin</button></div>}
      {(error || params.get("error")) && <p role="alert">{error || params.get("error")}</p>}
    </section>
  </div></main>;
}
