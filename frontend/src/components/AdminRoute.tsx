import { ArrowLeft } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";

export function AdminRoute({ children }: { children: ReactNode }) {
  const { user } = useAuth();

  if (!user || user.role !== "admin") {
    return (
      <main className="denied-stage">
        <article className="denied-card">
          <div className="denied-icon-box" aria-hidden="true">
            <svg width="64" height="64" viewBox="0 0 64 64" fill="none">
              <defs>
                <linearGradient id="shieldGrad" x1="12" y1="8" x2="52" y2="56" gradientUnits="userSpaceOnUse">
                  <stop stopColor="#EF4444" />
                  <stop offset="1" stopColor="#2DD4BF" />
                </linearGradient>
              </defs>
              <path
                d="M32 6L52 14V30C52 44 43.2 53.6 32 58C20.8 53.6 12 44 12 30V14L32 6Z"
                fill="rgba(239,68,68,0.16)"
                stroke="url(#shieldGrad)"
                strokeWidth="2.5"
              />
              <rect x="24" y="30" width="16" height="12" rx="2.5" stroke="#F5F0EB" strokeWidth="2.2" fill="rgba(245,240,235,0.08)" />
              <path d="M27.5 30V26.5C27.5 24 29.5 22 32 22C34.5 22 36.5 24 36.5 26.5V30" stroke="#F5F0EB" strokeWidth="2.2" strokeLinecap="round" />
              <circle cx="32" cy="36" r="1.8" fill="#EF4444" />
            </svg>
          </div>

          <span className="chip chip-error">403 Forbidden</span>
          <h1 className="page-title">Access Denied</h1>
          <p style={{ margin: 0, color: "var(--on-surface-muted)" }}>
            You need admin access to view this page.
          </p>
          <div className="denied-role-box">
            role: {user?.role ?? "guest"} &bull; required: admin
          </div>
          <Link to="/play" className="btn btn-primary btn-block">
            <ArrowLeft size={16} aria-hidden="true" />
            <span>Back to Play</span>
          </Link>
        </article>
      </main>
    );
  }

  return <>{children}</>;
}
