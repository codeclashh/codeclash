import { ArrowRight, Users, Zap } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { API_BASE_URL, startTeacherPreview, USE_MOCK } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { forgetPage, rememberedPage, rememberPage } from "../auth/returnTo";
import { Brand, LETTERS, usePageTitle } from "../components/ui";

const signInUrl = API_BASE_URL + "/auth/google";

export function HomePage() {
  usePageTitle();
  const { isAuthenticated, isLoading, loginAsMock, login, logout } = useAuth();
  const [local, setLocal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [code, setCode] = useState("");
  const [params] = useSearchParams();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  // Someone sent here to sign in goes back to the page they wanted.
  const [returnTo] = useState(rememberedPage);

  useEffect(() => {
    if (!USE_MOCK) fetch(API_BASE_URL + "/auth/options").then(r => r.json())
      .then(options => setLocal(options.localPreview === true)).catch(() => {});
  }, []);
  useEffect(() => { if (isAuthenticated) forgetPage(); }, [isAuthenticated]);

  if (isAuthenticated && returnTo) return <Navigate to={returnTo} replace />;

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
      <Brand />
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
      <div className="tile-row" aria-hidden="true">{LETTERS.map((letter, i) => <span key={letter} className={"tile-" + i}>{letter}</span>)}</div>
      <h1>Got a game code?</h1>
      <label className="home-code">
        <span>Six-digit game code</span>
        <input className="input code-input" required inputMode="numeric" pattern="[0-9]{6}" title="Six digits" placeholder="000000" autoComplete="off"
          value={code} onChange={e => setCode(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))} />
      </label>
      <button className="btn btn-primary btn-big">Join match <ArrowRight size={20} aria-hidden="true" /></button>
      <p>No account needed to join.</p>
    </form>

    <div className="home-choices">
      <section className="home-choice">
        <h2 className="with-icon"><Users size={28} aria-hidden="true" />Host a match</h2>
        <p>Pick a deck, share the code and run the show.</p>
        {isAuthenticated ? <Link className="btn btn-secondary" to="/quizzes">Choose a deck</Link>
          : <a className="btn btn-secondary" href={signInUrl} onClick={() => rememberPage("/quizzes")}>Sign in to host</a>}
      </section>
      <section className="home-choice">
        <h2 className="with-icon"><Zap size={28} aria-hidden="true" />Play solo</h2>
        <p>Beat the 15-second clock and climb the leaderboard.</p>
        {isAuthenticated ? <Link className="btn btn-secondary" to="/play">Start playing</Link>
          : <a className="btn btn-secondary" href={signInUrl} onClick={() => rememberPage("/play")}>Sign in to play</a>}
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
