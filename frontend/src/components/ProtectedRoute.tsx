import { useEffect, type ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { rememberPage } from "../auth/returnTo";

export function ProtectedRoute({ children }: { children: ReactNode }) {
  const { isAuthenticated, isLoading } = useAuth();
  const { pathname, search } = useLocation();
  const blocked = !isLoading && !isAuthenticated;

  useEffect(() => {
    if (blocked) rememberPage(pathname + search);
  }, [blocked, pathname, search]);

  if (isLoading) {
    return <main className="entry-stage"><p className="muted" role="status">Checking your sign-in…</p></main>;
  }
  return blocked ? <Navigate to="/login" replace /> : <>{children}</>;
}
