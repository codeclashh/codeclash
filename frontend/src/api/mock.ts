import type {
  AnswerResult,
  AuthUser,
  CacheStats,
  CreatedQuestion,
  LeaderboardEntry,
  NewQuestionPayload,
  Question,
  Role,
} from "../types";

interface MockQuestion {
  id: string;
  category: string;
  text: string;
  options: [string, string, string, string];
  answerIndex: number;
}

const QUESTION_WINDOW_MS = 15_000;

const mockPool: MockQuestion[] = [
  {
    id: "q1",
    category: "Web Security",
    text: "Which HTTP response header instructs browsers not to MIME-sniff a response away from its declared Content-Type?",
    options: [
      "X-Content-Type-Options: nosniff",
      "Strict-Transport-Security: max-age=0",
      "Content-Security-Policy: sandbox",
      "Cross-Origin-Resource-Policy: same-origin",
    ],
    answerIndex: 0,
  },
  {
    id: "q2",
    category: "Redis",
    text: "Which Redis data structure is used to store items ordered by a floating-point score?",
    options: ["List", "Hash", "Sorted Set", "HyperLogLog"],
    answerIndex: 2,
  },
  {
    id: "q3",
    category: "TypeScript",
    text: "Which TypeScript utility type constructs a type with all properties set to optional?",
    options: ["Required<T>", "Readonly<T>", "Partial<T>", "Pick<T, K>"],
    answerIndex: 2,
  },
  {
    id: "q4",
    category: "Security",
    text: "Which cookie attribute prevents client-side JavaScript from reading a cookie?",
    options: ["Secure", "SameSite", "HttpOnly", "Max-Age"],
    answerIndex: 2,
  },
  {
    id: "q5",
    category: "Networking",
    text: "What is the default TCP port for Redis?",
    options: ["5432", "6379", "3306", "27017"],
    answerIndex: 1,
  },
];

let poolCachedUntil = 0;
let hits = 0;
let misses = 0;
const deadlines = new Map<string, number>();
let lastPickId: string | null = null;

const leaderboardMap = new Map<string, number>([
  ["Selamawit Tesfaye", 1420],
  ["Dawit Haile", 1365],
  ["Hiwot Alemu", 1290],
  ["Yonas Girma", 1045],
  ["Meron Kebede", 960],
]);

let mockUser: AuthUser | null = null;

function createMockJwt(user: AuthUser): string {
  const header = btoa(JSON.stringify({ alg: "HS256", typ: "JWT" }))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  const payload = btoa(
    JSON.stringify({
      ...user,
      exp: Math.floor(Date.now() / 1000) + 900,
    })
  )
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  return `${header}.${payload}.mock-sig`;
}

export function mockLogin(role: Role): { accessToken: string; user: AuthUser } {
  mockUser =
    role === "admin"
      ? { sub: "mock-admin", name: "Selamawit Tesfaye", role: "admin", email: "selamawit@example.com" }
      : { sub: "mock-user", name: "Abel Tadesse", role: "user", email: "abel@example.com" };
  if (!leaderboardMap.has(mockUser.name)) {
    leaderboardMap.set(mockUser.name, 1180);
  }
  return { accessToken: createMockJwt(mockUser), user: mockUser };
}

export function mockRefresh(): { accessToken: string; user: AuthUser } | null {
  if (!mockUser) return null;
  return { accessToken: createMockJwt(mockUser), user: mockUser };
}

export function mockLogout(): void {
  mockUser = null;
}

export async function mockFetchNextQuestion(): Promise<{
  question: Question;
  cacheStatus: "HIT" | "MISS";
}> {
  const now = Date.now();
  let cacheStatus: "HIT" | "MISS";
  if (now < poolCachedUntil) {
    hits += 1;
    cacheStatus = "HIT";
  } else {
    misses += 1;
    poolCachedUntil = now + 60_000;
    cacheStatus = "MISS";
  }

  // Never serve the same question twice in a row.
  const candidates =
    mockPool.length > 1 ? mockPool.filter((item) => item.id !== lastPickId) : mockPool;
  const pick = candidates[Math.floor(Math.random() * candidates.length)];
  lastPickId = pick.id;
  const deadline = now + QUESTION_WINDOW_MS;
  deadlines.set(pick.id, deadline);

  return {
    cacheStatus,
    question: {
      id: pick.id,
      category: pick.category,
      text: pick.text,
      options: [...pick.options],
      deadline,
    },
  };
}

export async function mockSubmitAnswer(
  questionId: string,
  choice: number | null
): Promise<AnswerResult> {
  const deadline = deadlines.get(questionId);
  if (!deadline) {
    throw new Error("Question expired or already answered");
  }
  deadlines.delete(questionId);
  const now = Date.now();
  if (choice !== null && now > deadline) {
    throw new Error("Answer submitted too late");
  }

  const q = mockPool.find((item) => item.id === questionId);
  const correct = q?.answerIndex === choice;
  const remainingMs = Math.max(0, Math.min(QUESTION_WINDOW_MS, deadline - now));
  const points = correct ? 100 + Math.round((remainingMs / QUESTION_WINDOW_MS) * 50) : 0;

  if (choice !== null) {
    const playerName = mockUser?.name ?? "Abel Tadesse";
    leaderboardMap.set(playerName, (leaderboardMap.get(playerName) ?? 0) + points);
  }

  return { correct, points, answerIndex: q?.answerIndex ?? 0 };
}

export async function mockFetchLeaderboard(): Promise<LeaderboardEntry[]> {
  return Array.from(leaderboardMap.entries())
    .map(([name, score]) => ({ name, score }))
    .sort((a, b) => b.score - a.score)
    .map((entry, i) => ({ ...entry, rank: i + 1, you: entry.name === mockUser?.name }))
    .filter(entry => entry.rank <= 10 || entry.you);
}

export async function mockFetchAddedQuestions(): Promise<CreatedQuestion[]> {
  return mockPool.filter(q => q.id.startsWith("added-")).reverse();
}

export async function mockDeleteQuestion(id: string): Promise<void> {
  mockPool.splice(mockPool.findIndex(q => q.id === id), 1);
  poolCachedUntil = 0;
}

export async function mockCreateQuestion(
  payload: NewQuestionPayload
): Promise<CreatedQuestion> {
  const created: MockQuestion = {
    id: "added-" + crypto.randomUUID(),
    category: payload.category?.trim() || "General",
    text: payload.text.trim(),
    options: [
      payload.options[0].trim(),
      payload.options[1].trim(),
      payload.options[2].trim(),
      payload.options[3].trim(),
    ],
    answerIndex: payload.answerIndex,
  };
  mockPool.push(created);
  // Invalidate cache so next question fetch is a MISS.
  poolCachedUntil = 0;
  return created;
}

export async function mockFetchCacheStats(): Promise<CacheStats> {
  return { hits, misses };
}
