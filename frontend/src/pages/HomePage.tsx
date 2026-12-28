import { useEffect, useState, type FormEvent } from "react";
import { ArrowRight, Users, Zap } from "lucide-react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { API_BASE_URL, startTeacherPreview, USE_MOCK } from "../api/client";
import { useAuth } from "../auth/AuthContext";

const signInUrl = API_BASE_URL + "/auth/google";

export function HomePage() {
  const { isAuthenticated, isLoading, loginAsMock, login, logout } = useAuth();
  const [local, setLocal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [code, setCode] = useState("");
  const [params] = useSearchParams();
  const { pathname } = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    if (!USE_MOCK) fetch(API_BASE_URL + "/auth/options").then(r => r.json())
      .then(options => setLocal(options.localPreview === true)).catch(() => {});
  }, []);

  async function preview() {
    setBusy(true); setError("");
    try { login(await startTeacherPreview()); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  function join(event: FormEvent) {
    event.preventDefault();
    navigate("/join?code=" + code);
  }

  const problem = error || params.get("error");

  return <main className="entry-stage"><div className="home-layout">
    <header className="home-header">
      <span className="entry-brand"><Zap fill="currentColor" aria-hidden="true" />Trivia Showdown</span>
      {isAuthenticated ? <nav className="home-nav" aria-label="Primary navigation">
        <Link to="/leaderboard">Leaderboard</Link>
        <Link to="/quizzes">My decks</Link>
        <button type="button" className="btn btn-ghost" onClick={() => void logout()}>Log out</button>
      </nav> : <a className="btn btn-secondary" href={signInUrl}>Sign in with Google</a>}
    </header>

    {pathname === "/login" && !isAuthenticated && !isLoading && !problem &&
      <p className="banner banner-warning" role="status">Sign in to continue.</p>}
    {problem && <p className="banner banner-error" role="alert">{problem}</p>}

    <form className="home-join" onSubmit={join}>
      <h1>Got a game code?</h1>
      <label className="home-code">
        <span>Six-digit game code</span>
        <input className="input" required inputMode="numeric" pattern="[0-9]{6}" placeholder="000000" autoComplete="off"
          value={code} onChange={e => setCode(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))} />
      </label>
      <button className="btn btn-primary">Join match <ArrowRight size={20} aria-hidden="true" /></button>
      <p>No account needed to join.</p>
    </form>

    <div className="home-choices">
      <section className="home-choice">
        <Users size={32} aria-hidden="true" />
        <h2>Host a match</h2>
        <p>Pick a deck, share the code and run the show.</p>
        {isAuthenticated ? <Link className="btn btn-primary" to="/quizzes">Choose a deck</Link>
          : <a className="btn btn-secondary" href={signInUrl}>Sign in to host</a>}
      </section>
      <section className="home-choice">
        <Zap size={32} aria-hidden="true" />
        <h2>Play solo</h2>
        <p>Beat the 15-second clock and climb the leaderboard.</p>
        {isAuthenticated ? <Link className="btn btn-primary" to="/play">Start playing</Link>
          : <a className="btn btn-secondary" href={signInUrl}>Sign in to play</a>}
      </section>
    </div>

    {!isAuthenticated && !isLoading && (local || USE_MOCK) && <div className="quiz-actions">
      {local && <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void preview()}>
        {busy ? "Opening…" : "Try a local host preview"}</button>}
      {USE_MOCK && <><button type="button" className="btn btn-ghost" onClick={() => loginAsMock("user")}>Demo as User</button>
        <button type="button" className="btn btn-ghost" onClick={() => loginAsMock("admin")}>Demo as Admin</button></>}
    </div>}
  </div></main>;
}
