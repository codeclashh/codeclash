import { Zap } from "lucide-react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { API_BASE_URL, USE_MOCK } from "../api/client";
import { useAuth } from "../auth/AuthContext";

function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#141110"
        d="M21.8 12.2c0-.7-.1-1.4-.2-2H12v3.8h5.5c-.2 1.2-1 2.3-2 3v2.5h3.2c1.9-1.7 3.1-4.3 3.1-7.3z"
      />
      <path
        fill="#141110"
        d="M12 22c2.7 0 5-.9 6.7-2.4l-3.2-2.5c-.9.6-2.1 1-3.5 1-2.7 0-4.9-1.8-5.7-4.2H3v2.6C4.7 19.8 8.1 22 12 22z"
      />
      <path
        fill="#141110"
        d="M6.3 13.9c-.2-.6-.3-1.3-.3-1.9s.1-1.3.3-1.9V7.5H3C2.4 8.9 2 10.4 2 12s.4 3.1 1 4.5l3.3-2.6z"
      />
      <path
        fill="#141110"
        d="M12 5.9c1.5 0 2.8.5 3.9 1.5l2.9-2.9C17 2.9 14.7 2 12 2 8.1 2 4.7 4.2 3 7.5l3.3 2.6c.8-2.4 3-4.2 5.7-4.2z"
      />
    </svg>
  );
}

export function LoginPage() {
  const { isAuthenticated, isLoading, loginAsMock } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const errorParam = searchParams.get("error");

  if (!isLoading && isAuthenticated) {
    return <Navigate to="/play" replace />;
  }

  function handleMockLogin(role: "user" | "admin") {
    loginAsMock(role);
    navigate("/play", { replace: true });
  }

  return (
    <main className="login-stage">
      <div className="login-glow" aria-hidden="true" />

      <article className="login-card">
        <div className="login-hero">
          <span className="login-hero-badge">15s ROUNDS</span>
          <svg width="240" height="140" viewBox="0 0 240 140" fill="none" aria-hidden="true">
            <defs>
              <radialGradient id="heroGlow" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#2DD4BF" stopOpacity="0.45" />
                <stop offset="60%" stopColor="#6366F1" stopOpacity="0.18" />
                <stop offset="100%" stopColor="#070B14" stopOpacity="0" />
              </radialGradient>
              <linearGradient id="boltFill" x1="90" y1="16" x2="150" y2="124" gradientUnits="userSpaceOnUse">
                <stop stopColor="#A5F3FC" />
                <stop offset="0.5" stopColor="#818CF8" />
                <stop offset="1" stopColor="#2DD4BF" />
              </linearGradient>
            </defs>
            <circle cx="120" cy="70" r="64" fill="url(#heroGlow)" />
            <path d="M18 52H76L88 64" stroke="#1E3A5F" strokeWidth="1.5" opacity="0.7" />
            <path d="M222 86H164L152 74" stroke="#1E3A5F" strokeWidth="1.5" opacity="0.7" />
            <path d="M40 94H86" stroke="#2DD4BF" strokeWidth="1.5" opacity="0.3" />
            <path d="M154 44H200" stroke="#F97316" strokeWidth="1.5" opacity="0.3" />
            <path
              d="M128 18L88 76H118L110 122L154 62H124L128 18Z"
              fill="url(#boltFill)"
              fillOpacity="0.28"
              stroke="url(#boltFill)"
              strokeWidth="3"
              strokeLinejoin="round"
            />
          </svg>
        </div>

        <div className="login-body">
          <div className="login-title-row">
            <span className="brand-icon" aria-hidden="true">
              <Zap size={18} strokeWidth={2.5} />
            </span>
            <h1 className="login-title">Trivia Showdown</h1>
          </div>

          <p className="login-tagline">Beat the clock. Prove your tech IQ.</p>

          {errorParam && (
            <div className="banner banner-error" role="alert">
              <span>{errorParam}</span>
            </div>
          )}

          <a
            href={`${API_BASE_URL}/auth/google`}
            className="btn btn-primary btn-block"
          >
            <GoogleIcon />
            <span>Sign in with Google</span>
          </a>

          <Link to="/join" className="btn btn-secondary btn-block">Join a live quiz</Link>
          <p className="login-note">We only read your verified Google profile.</p>

          {USE_MOCK && (
            <div className="mock-box">
              <span className="mock-label">Mock mode enabled</span>
              <div className="mock-actions">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => handleMockLogin("user")}
                >
                  Demo as User
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => handleMockLogin("admin")}
                >
                  Demo as Admin
                </button>
              </div>
            </div>
          )}
        </div>
      </article>
    </main>
  );
}
