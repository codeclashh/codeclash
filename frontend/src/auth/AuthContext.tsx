import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  configureApiAuth,
  logoutSession,
  refreshSession,
  USE_MOCK,
} from "../api/client";
import { mockLogin } from "../api/mock";
import type { AuthUser, Role } from "../types";

interface AuthContextValue {
  accessToken: string | null;
  user: AuthUser | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (token: string) => void;
  loginAsMock: (role: Role) => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function decodeJwtPayload(token: string): AuthUser | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;

  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "=");
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const json = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(json) as Partial<AuthUser>;

    if (
      typeof parsed.sub !== "string" ||
      typeof parsed.name !== "string" ||
      (parsed.role !== "user" && parsed.role !== "admin")
    ) {
      return null;
    }

    return {
      sub: parsed.sub,
      name: parsed.name,
      role: parsed.role,
      ...(typeof parsed.email === "string" ? { email: parsed.email } : {}),
      ...(typeof parsed.picture === "string" ? { picture: parsed.picture } : {}),
    };
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  // Keep the short-lived access token in memory only (never localStorage) for XSS safety.
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const tokenRef = useRef<string | null>(null);

  const applyToken = useCallback((token: string | null) => {
    tokenRef.current = token;
    setAccessToken(token);
    if (!token) {
      setUser(null);
      return;
    }
    const decoded = decodeJwtPayload(token);
    if (!decoded) {
      tokenRef.current = null;
      setAccessToken(null);
      setUser(null);
      return;
    }
    setUser(decoded);
  }, []);

  useEffect(() => {
    configureApiAuth(() => tokenRef.current, applyToken);
  }, [applyToken]);

  useEffect(() => {
    let cancelled = false;

    async function hydrateSession() {
      if (USE_MOCK) {
        if (!cancelled) setIsLoading(false);
        return;
      }

      try {
        await refreshSession();
      } catch {
        // Not signed in yet; Login page will handle OAuth.
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }

    void hydrateSession();
    return () => {
      cancelled = true;
    };
  }, []);

  const login = useCallback(
    (token: string) => {
      applyToken(token);
    },
    [applyToken]
  );

  const loginAsMock = useCallback(
    (role: Role) => {
      if (!USE_MOCK) return;
      const session = mockLogin(role);
      applyToken(session.accessToken);
    },
    [applyToken]
  );

  const logout = useCallback(async () => {
    await logoutSession();
    applyToken(null);
  }, [applyToken]);

  const value = useMemo<AuthContextValue>(
    () => ({
      accessToken,
      user,
      isAuthenticated: Boolean(accessToken && user),
      isLoading,
      login,
      loginAsMock,
      logout,
    }),
    [accessToken, user, isLoading, login, loginAsMock, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
