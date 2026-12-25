import type {
  AnswerResult,
  AuthUser,
  CacheStats,
  CacheStatus,
  CreatedQuestion,
  LeaderboardEntry,
  NewQuestionPayload,
  Question,
} from "../types";
import {
  mockCreateQuestion,
  mockFetchCacheStats,
  mockFetchLeaderboard,
  mockFetchNextQuestion,
  mockLogout,
  mockRefresh,
  mockSubmitAnswer,
} from "./mock";

// Set VITE_USE_MOCK=true to run the frontend without the backend. Dev-only: the
// DEV check lets production builds drop the mock module from the bundle.
export const USE_MOCK =
  import.meta.env.DEV && import.meta.env.VITE_USE_MOCK === "true";

export const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || "http://localhost:4000"
).replace(/\/$/, "");

export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

type TokenGetter = () => string | null;
type TokenSetter = (token: string | null) => void;
type CacheStatusListener = (status: Exclude<CacheStatus, null>) => void;

let getToken: TokenGetter = () => null;
let setToken: TokenSetter = () => {};
let onCacheStatus: CacheStatusListener = () => {};

let cachedCsrfToken: string | null = null;
let refreshInFlight: Promise<string | null> | null = null;

export function configureApiAuth(
  getter: TokenGetter,
  setter: TokenSetter
): void {
  getToken = getter;
  setToken = setter;
}

export function setCacheStatusListener(listener: CacheStatusListener): void {
  onCacheStatus = listener;
}

export function clearCsrfToken(): void {
  cachedCsrfToken = null;
}

async function getCsrfToken(): Promise<string> {
  if (cachedCsrfToken) return cachedCsrfToken;
  const res = await fetch(`${API_BASE_URL}/api/csrf`, {
    method: "GET",
    credentials: "include",
  });
  if (!res.ok) {
    throw new ApiError(res.status, "Failed to fetch CSRF token");
  }
  const data = (await res.json()) as { csrfToken?: string };
  if (!data.csrfToken) {
    throw new ApiError(500, "Server returned an empty CSRF token");
  }
  cachedCsrfToken = data.csrfToken;
  return cachedCsrfToken;
}

export async function refreshSession(): Promise<{
  accessToken: string;
  user?: AuthUser;
} | null> {
  if (USE_MOCK) {
    const refreshed = mockRefresh();
    if (refreshed) {
      setToken(refreshed.accessToken);
    }
    return refreshed;
  }

  const res = await fetch(`${API_BASE_URL}/auth/refresh`, {
    method: "POST",
    credentials: "include",
  });
  if (!res.ok) {
    setToken(null);
    return null;
  }

  const data = (await res.json()) as { accessToken?: string; user?: AuthUser };
  if (!data.accessToken) {
    setToken(null);
    return null;
  }

  setToken(data.accessToken);
  return { accessToken: data.accessToken, user: data.user };
}

async function refreshOnce(): Promise<string | null> {
  if (!refreshInFlight) {
    refreshInFlight = refreshSession()
      .then((session) => session?.accessToken ?? null)
      .finally(() => {
        refreshInFlight = null;
      });
  }
  return refreshInFlight;
}

async function apiFetch(
  path: string,
  options: RequestInit = {},
  hasRetried = false
): Promise<Response> {
  const method = (options.method || "GET").toUpperCase();
  const headers = new Headers(options.headers);

  if (options.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const token = getToken();
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const isMutating = method !== "GET" && method !== "HEAD" && method !== "OPTIONS";
  if (isMutating && !path.startsWith("/auth/")) {
    const csrfToken = await getCsrfToken();
    headers.set("X-CSRF-Token", csrfToken);
  }

  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    method,
    headers,
    credentials: "include",
  });

  // On 401, call POST /auth/refresh once, update the token, and retry once.
  if (
    res.status === 401 &&
    !hasRetried &&
    path !== "/auth/refresh" &&
    path !== "/auth/logout"
  ) {
    const newToken = await refreshOnce();
    if (newToken) {
      return apiFetch(path, options, true);
    }
  }

  return res;
}

async function parseErrorMessage(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { error?: string; message?: string };
    if (data.error) return data.error;
    if (data.message) return data.message;
  } catch {
    // ignore non-JSON body
  }
  return `Request failed with status ${res.status}`;
}

export async function logoutSession(): Promise<void> {
  clearCsrfToken();
  if (USE_MOCK) {
    mockLogout();
    return;
  }
  try {
    await fetch(`${API_BASE_URL}/auth/logout`, {
      method: "POST",
      credentials: "include",
    });
  } catch {
    // Best-effort server logout
  }
}

export async function fetchNextQuestion(): Promise<{
  question: Question;
  cacheStatus: CacheStatus;
}> {
  if (USE_MOCK) {
    const result = await mockFetchNextQuestion();
    onCacheStatus(result.cacheStatus);
    return result;
  }

  const res = await apiFetch("/api/questions/next");
  if (!res.ok) {
    throw new ApiError(res.status, await parseErrorMessage(res));
  }

  const rawHeader = res.headers.get("X-Cache")?.toUpperCase();
  const cacheStatus: CacheStatus =
    rawHeader === "HIT" || rawHeader === "MISS" ? rawHeader : null;
  if (cacheStatus) {
    onCacheStatus(cacheStatus);
  }

  const question = (await res.json()) as Question;
  return { question, cacheStatus };
}

export async function submitAnswer(
  questionId: string,
  choice: number
): Promise<AnswerResult> {
  if (USE_MOCK) {
    return mockSubmitAnswer(questionId, choice);
  }

  const res = await apiFetch("/api/answer", {
    method: "POST",
    body: JSON.stringify({ questionId, choice }),
  });
  if (!res.ok) {
    throw new ApiError(res.status, await parseErrorMessage(res));
  }
  return (await res.json()) as AnswerResult;
}

export async function fetchLeaderboard(): Promise<LeaderboardEntry[]> {
  if (USE_MOCK) {
    return mockFetchLeaderboard();
  }

  const res = await apiFetch("/api/leaderboard");
  if (!res.ok) {
    throw new ApiError(res.status, await parseErrorMessage(res));
  }
  return (await res.json()) as LeaderboardEntry[];
}

export async function createQuestion(
  payload: NewQuestionPayload
): Promise<CreatedQuestion> {
  if (USE_MOCK) {
    return mockCreateQuestion(payload);
  }

  const res = await apiFetch("/api/admin/questions", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new ApiError(res.status, await parseErrorMessage(res));
  }
  return (await res.json()) as CreatedQuestion;
}

export async function fetchCacheStats(): Promise<CacheStats> {
  if (USE_MOCK) {
    return mockFetchCacheStats();
  }

  const res = await apiFetch("/api/cache-stats");
  if (!res.ok) {
    throw new ApiError(res.status, await parseErrorMessage(res));
  }
  return (await res.json()) as CacheStats;
}
