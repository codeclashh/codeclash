import { Layers, LogIn, LogOut, Settings2, Trophy, Zap } from "lucide-react";
import { NavLink, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { forgetPage } from "../auth/returnTo";
import { Brand, getInitials } from "./ui";

const LINKS = [
  { to: "/join", label: "Join match", icon: LogIn },
  { to: "/quizzes", label: "My decks", icon: Layers },
  { to: "/play", label: "Play solo", icon: Zap },
  { to: "/leaderboard", label: "Leaderboard", icon: Trophy },
];

export function Navbar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const links = user?.role === "admin" ? [...LINKS, { to: "/admin", label: "Admin", icon: Settings2 }] : LINKS;

  async function handleLogout() {
    await logout();
    navigate("/", { replace: true });
    // Logging out on purpose is not a request to come back to this page.
    window.setTimeout(forgetPage);
  }

  return (
    <header className="topbar">
      <div className="topbar-inner">
        <Brand />
        {/* One list: a row in the header on wide screens, a tab bar at the bottom on phones. */}
        <nav aria-label="Primary navigation" className="nav-links">
          {links.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} className="nav-link">
              <Icon size={20} aria-hidden="true" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="topbar-right">
          {user && <>
            {user.picture
              ? <img src={user.picture} alt="" className="avatar" referrerPolicy="no-referrer" />
              : <span className="avatar" aria-hidden="true">{getInitials(user.name)}</span>}
            <span className="user-name">{user.name}</span>
          </>}
          <button type="button" className="btn btn-ghost" onClick={() => void handleLogout()}>
            <LogOut size={16} aria-hidden="true" /><span>Log out</span>
          </button>
        </div>
      </div>
    </header>
  );
}
