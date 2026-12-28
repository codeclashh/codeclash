import { ShieldAlert } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";

export function AdminRoute({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  if (user?.role === "admin") return <>{children}</>;
  return (
    <main className="entry-stage">
      <div className="entry-join">
        <ShieldAlert size={48} color="var(--error)" aria-hidden="true" />
        <h1>Access denied</h1>
        <p>You need admin access to view this page.</p>
        <Link to="/play" className="btn btn-primary">Back to Play</Link>
      </div>
    </main>
  );
}
