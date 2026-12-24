import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { fetchCacheStats, setCacheStatusListener } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import type { CacheStats, CacheStatus } from "../types";

interface CacheContextValue {
  lastStatus: CacheStatus;
  stats: CacheStats;
  refreshStats: () => Promise<void>;
  clearStatus: () => void;
}

const CacheContext = createContext<CacheContextValue | null>(null);

export function CacheProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated } = useAuth();
  const [lastStatus, setLastStatus] = useState<CacheStatus>(null);
  const [stats, setStats] = useState<CacheStats>({ hits: 0, misses: 0 });

  const refreshStats = useCallback(async () => {
    if (!isAuthenticated) return;
    try {
      const next = await fetchCacheStats();
      setStats(next);
    } catch {
      // Keep previous stats on transient errors
    }
  }, [isAuthenticated]);

  const clearStatus = useCallback(() => {
    setLastStatus(null);
  }, []);

  useEffect(() => {
    setCacheStatusListener((status) => {
      setLastStatus(status);
      void refreshStats();
    });
  }, [refreshStats]);

  useEffect(() => {
    if (isAuthenticated) {
      void refreshStats();
    } else {
      setLastStatus(null);
      setStats({ hits: 0, misses: 0 });
    }
  }, [isAuthenticated, refreshStats]);

  const value = useMemo<CacheContextValue>(
    () => ({ lastStatus, stats, refreshStats, clearStatus }),
    [lastStatus, stats, refreshStats, clearStatus]
  );

  return <CacheContext.Provider value={value}>{children}</CacheContext.Provider>;
}

export function useCache(): CacheContextValue {
  const ctx = useContext(CacheContext);
  if (!ctx) {
    throw new Error("useCache must be used inside CacheProvider");
  }
  return ctx;
}
