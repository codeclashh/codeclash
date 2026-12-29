import type { QuizDraft, QuizSummary, SavedQuiz } from "../types";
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
  mockDeleteQuestion,
  mockFetchAddedQuestions,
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
  import.meta.env.VITE_API_BASE_URL || (import.meta.env.DEV ? "http://localhost:4000" : window.location.origin)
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

let getToken: TokenGetter = () => null;
let setToken: TokenSetter = () => {};

let cachedCsrfToken: string | null = null;
let refreshInFlight: Promise<string | null> | null = null;

export function configureApiAuth(
  getter: TokenGetter,
  setter: TokenSetter
): void {
  getToken = getter;
  setToken = setter;
}

// fetch rejects with wording that differs by browser, so replace it with something useful.
async function send(path: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(API_BASE_URL + path, { ...init, credentials: "include" });
  } catch {
    throw new ApiError(0, "Can’t reach the game server. Check your connection and try again.");
  }
}

export function clearCsrfToken(): void {
  cachedCsrfToken = null;
}

async function getCsrfToken(): Promise<string> {
  if (cachedCsrfToken) return cachedCsrfToken;
  const res = await send("/api/csrf", { method: "GET" });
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

  // Each refresh token works once, so tabs opened together take turns instead of ending the session.
  const refresh = () => send("/auth/refresh", { method: "POST" });
  const res = await (navigator.locks ? navigator.locks.request("trivia.refresh", refresh) : refresh());
  // Only a 401 means signed out. Anything else is the server having a bad moment.
  if (res.status === 401) {
    setToken(null);
    return null;
  }
  if (!res.ok) throw new ApiError(res.status, await parseErrorMessage(res));

  const data = (await res.json()) as { accessToken?: string; user?: AuthUser };
  if (!data.accessToken) {
    setToken(null);
    return null;
  }

  setToken(data.accessToken);
  return { accessToken: data.accessToken, user: data.user };
}

export async function refreshOnce(): Promise<string | null> {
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

  const res = await send(path, { ...options, method, headers });

  if (res.status === 403 && isMutating && !hasRetried && !path.startsWith("/auth/")) {
    const reason = await parseErrorMessage(res.clone());
    if (reason === "Invalid CSRF token" || reason === "Missing CSRF token") {
      clearCsrfToken();
      return apiFetch(path, options, true);
    }
  }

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
    await send("/auth/logout", { method: "POST" });
  } catch {
    // Best-effort server logout
  }
}

export async function fetchNextQuestion(deck?: string, after?: string): Promise<{
  question: Question;
  cacheStatus: CacheStatus;
}> {
  if (USE_MOCK) {
    return mockFetchNextQuestion();
  }

  const query = new URLSearchParams({ ...(deck && { deck }), ...(after && { after }) });
  const res = await apiFetch("/api/questions/next?" + query);
  if (!res.ok) {
    throw new ApiError(res.status, await parseErrorMessage(res));
  }

  const rawHeader = res.headers.get("X-Cache")?.toUpperCase();
  const cacheStatus: CacheStatus =
    rawHeader === "HIT" || rawHeader === "MISS" ? rawHeader : null;

  const question = (await res.json()) as Question;
  return { question, cacheStatus };
}

export async function submitAnswer(
  questionId: string,
  choice: number | null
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

export async function fetchAddedQuestions(): Promise<CreatedQuestion[]> {
  if (USE_MOCK) return mockFetchAddedQuestions();
  const res = await apiFetch("/api/admin/questions");
  if (!res.ok) throw new ApiError(res.status, await parseErrorMessage(res));
  return (await res.json()) as CreatedQuestion[];
}

export async function deleteQuestion(id: string): Promise<void> {
  if (USE_MOCK) return mockDeleteQuestion(id);
  const res = await apiFetch("/api/admin/questions/" + encodeURIComponent(id), { method: "DELETE" });
  if (!res.ok) throw new ApiError(res.status, await parseErrorMessage(res));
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

async function quizRequest<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await apiFetch("/api/quizzes" + path, options);
  if (!response.ok) throw new ApiError(response.status, await parseErrorMessage(response));
  return response.json();
}

function mockLibrary() {
  const user = mockRefresh()?.user;
  if (!user) throw new Error("Sign in to access your decks.");
  const key = "codeclash.quizzes." + user.sub;
  const quizzes: SavedQuiz[] = JSON.parse(localStorage.getItem(key) || "[]");
  return { key, quizzes };
}

export async function listQuizzes(): Promise<QuizSummary[]> {
  if (USE_MOCK) return mockLibrary().quizzes.map(q => ({ ...q, questionCount: q.questions.length }));
  return quizRequest("");
}

export async function deleteQuiz(id: string): Promise<void> {
  if (USE_MOCK) {
    const { key, quizzes } = mockLibrary();
    localStorage.setItem(key, JSON.stringify(quizzes.filter(q => q.id !== id)));
    return;
  }
  const response = await apiFetch("/api/quizzes/" + encodeURIComponent(id), { method: "DELETE" });
  if (!response.ok) throw new ApiError(response.status, await parseErrorMessage(response));
}

export async function loadQuiz(id: string): Promise<SavedQuiz> {
  if (USE_MOCK) {
    const quiz = mockLibrary().quizzes.find(q => q.id === id);
    if (!quiz) throw new Error("Deck not found");
    return quiz;
  }
  return quizRequest("/" + encodeURIComponent(id));
}

export async function saveQuiz(draft: QuizDraft, id?: string, revision?: number): Promise<{ id: string; revision: number }> {
  if (USE_MOCK) {
    const { key, quizzes } = mockLibrary();
    const previous = quizzes.find(q => q.id === id);
    if (id && (!previous || previous.revision !== revision)) throw new Error("Reopen the latest draft before saving.");
    const quiz: SavedQuiz = { ...draft, status: draft.status || "draft", id: id || crypto.randomUUID(), revision: (revision || 0) + 1 };
    localStorage.setItem(key, JSON.stringify([quiz, ...quizzes.filter(q => q.id !== id)]));
    return quiz;
  }
  return quizRequest(id ? "/" + encodeURIComponent(id) : "", {
    method: id ? "PUT" : "POST", body: JSON.stringify({ ...draft, revision }),
  });
}

export async function generateQuestions(notes: string, level: string, count: number, replace?: string): Promise<NewQuestionPayload[]> {
  if (USE_MOCK) throw new Error("AI generation requires the connected backend. Start the frontend with VITE_USE_MOCK=false.");
  const result = await quizRequest<{ questions: NewQuestionPayload[] }>("/generate", {
    method: "POST", body: JSON.stringify({ notes, level, count, replace }),
  });
  return result.questions;
}

export interface Avatar { look: string; title: string; banner: string }
export interface AskedQuestion { text: string; options: string[]; audio?: string }
export interface MoveOption { id: string; label: string; hint?: string; target?: boolean; disabled?: boolean; cell?: number }
export interface GameTurn {
  n: number;
  opensIn: number;
  closesIn: number | null;
  question: AskedQuestion | null;
  answer: { choice: number; points?: number } | null;
  reveal: { text: string; options: string[]; picked: number | null; answerIndex: number; correct: boolean; points: number } | null;
  pick: { prompt: string; options: MoveOption[]; cols?: number } | null;
  rivals: { id: string; nickname: string; score: number }[];
  stats: { label: string; value: string | number }[];
  board: { cols: number; cells: { face: string; label: string; tone?: "good" | "bad" | "gold" | "dim" }[] } | null;
  frozenMs: number; fogMs: number; shrinkMs: number;
  message: string; feed: string[]; streak: number; correct: number;
}
export interface GameInfo {
  id: string; name: string; about: string; unit: string; group: string; teams?: "optional" | "always";
}

export interface LiveRoom {
  game: string;
  studentOrigin?: string;
  flight?: { step: number; pending: boolean; lastCorrect: boolean | null; boosted: boolean;
    question: AskedQuestion | null } | null;
  // Set for timed games, where everyone moves at their own pace.
  arcade: { id: string; name: string; unit: string; about: string; kind: "live" | "homework" | "solo"; duration: number;
    powerups: boolean; teams: { name: string; score: number }[] | null; rank: number | null; turn: GameTurn | null } | null;
  code: string;
  title: string;
  round: number;
  total: number;
  deadline: number;
  serverTime: number;
  players: { id: string; nickname: string; answered: number; score: number; streak: number; avatar: Avatar | null }[];
  playerCount: number;
  nextCode: string | null;
  playerId?: string;
  question: AskedQuestion | null;
  answer: { choice: number; points?: number } | null;
  reveal: { answerIndex: number; counts: number[] } | null;
}

export async function roomRequest<T>(path: string, body?: object, playerToken?: string): Promise<T> {
  if (USE_MOCK) throw new Error("Live rooms require the connected backend. Start the frontend with VITE_USE_MOCK=false.");
  const response = await apiFetch("/api/rooms" + path, {
    method: body ? "POST" : "GET",
    headers: playerToken ? { "X-Player-Token": playerToken } : {},
    body: body && JSON.stringify(body),
  });
  if (!response.ok) throw new ApiError(response.status, await parseErrorMessage(response));
  return response.json();
}

export async function startTeacherPreview(): Promise<string> {
  const csrf = await getCsrfToken();
  const response = await apiFetch("/auth/preview", { method: "POST", headers: { "X-CSRF-Token": csrf } }, true);
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  return (await response.json()).accessToken;
}

// Any other endpoint under /api. A body makes it a POST unless another method is given.
export async function api<T = void>(path: string, body?: object, method = body ? "POST" : "GET"): Promise<T> {
  if (USE_MOCK) throw new Error("This needs the connected backend. Start the frontend with VITE_USE_MOCK=false.");
  const response = await apiFetch("/api" + path, { method, body: body && JSON.stringify(body) });
  if (!response.ok) throw new ApiError(response.status, await parseErrorMessage(response));
  return response.status === 204 ? undefined as T : response.json();
}

export async function uploadAudio(file: File): Promise<string> {
  if (USE_MOCK) throw new Error("Audio needs the connected backend.");
  if (file.size > 1024 * 1024) throw new Error("Keep the clip under 1 MB.");
  const response = await apiFetch("/api/media", { method: "POST", body: file, headers: { "Content-Type": file.type } });
  if (!response.ok) throw new ApiError(response.status, await parseErrorMessage(response));
  return (await response.json()).id;
}

export const mediaUrl = (id: string) => API_BASE_URL + "/api/media/" + encodeURIComponent(id);
