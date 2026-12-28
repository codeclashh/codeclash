import { Zap } from "lucide-react";
import { NavLink, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function Navbar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  async function handleLogout() {
    await logout();
    navigate("/", { replace: true });
  }

  return (
    <header className="topbar">
      <div className="topbar-inner">
        <NavLink to="/" className="brand">
          <span className="brand-icon" aria-hidden="true">
            <Zap size={18} strokeWidth={2.5} />
          </span>
          <span>Trivia Showdown</span>
        </NavLink>

        <nav aria-label="Primary navigation" className="nav-links">
          <NavLink to="/join" className="nav-link">Join match</NavLink>
          <NavLink to="/quizzes" className="nav-link">My decks</NavLink>
          <NavLink to="/play" className="nav-link">Play solo</NavLink>
          <NavLink to="/leaderboard" className="nav-link">Leaderboard</NavLink>
          {user?.role === "admin" && <NavLink to="/admin" className="nav-link">Admin</NavLink>}
        </nav>

        <div className="topbar-right">
          {user && (
            <div className="user-pill">
              {user.picture ? (
                <img
                  src={user.picture}
                  alt={user.name}
                  className="avatar"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <span className="avatar" aria-hidden="true">
                  {getInitials(user.name)}
                </span>
              )}
              <div className="user-meta">
                <span className="user-name">{user.name}</span>
                <span
                  className={`role-chip${
                    user.role === "admin" ? " role-chip-admin" : ""
                  }`}
                >
                  {user.role}
                </span>
              </div>
            </div>
          )}

          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => void handleLogout()}
          >
            Logout
          </button>
        </div>
      </div>

      <nav aria-label="Mobile navigation" className="mobile-nav">
        <NavLink to="/join" className="nav-link">Join match</NavLink>
        <NavLink to="/quizzes" className="nav-link">My decks</NavLink>
        <NavLink to="/play" className="nav-link">Play solo</NavLink>
        <NavLink to="/leaderboard" className="nav-link">Leaderboard</NavLink>
        {user?.role === "admin" && <NavLink to="/admin" className="nav-link">Admin</NavLink>}
      </nav>
    </header>
  );
}
