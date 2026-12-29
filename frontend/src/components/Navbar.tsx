import { Compass, Layers, LogIn, LogOut, Settings2, Smile, Trophy, Zap } from "lucide-react";
import { NavLink, useNavigate } from "react-router-dom";
import { USE_MOCK } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { forgetPage } from "../auth/returnTo";
import { Brand, getInitials } from "./ui";

const LINKS = [
  { to: "/join", label: "Join match", short: "Join", icon: LogIn },
  { to: "/quizzes", label: "My decks", short: "Decks", icon: Layers },
  { to: "/discover", label: "Discover", short: "Discover", icon: Compass, connected: true },
  { to: "/play", label: "Play solo", short: "Solo", icon: Zap },
  { to: "/sparks", label: "Sparks", short: "Sparks", icon: Smile, connected: true },
  { to: "/leaderboard", label: "Leaderboard", short: "Ranks", icon: Trophy },
];

export function Navbar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const open = LINKS.filter(link => !(USE_MOCK && link.connected));
  const links = user?.role === "admin" ? [...open, { to: "/admin", label: "Admin", short: "Admin", icon: Settings2 }] : open;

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
          {links.map(({ to, label, short, icon: Icon }) => (
            <NavLink key={to} to={to} className="nav-link">
              <Icon size={20} aria-hidden="true" />
              <span className="label-long">{label}</span><span className="label-short">{short}</span>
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
