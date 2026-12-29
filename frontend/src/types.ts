export type Role = "user" | "admin";

export interface AuthUser {
  sub: string;
  name: string;
  role: Role;
  email?: string;
  picture?: string;
}

export interface Question {
  id: string;
  category?: string;
  text: string;
  options: [string, string, string, string] | string[];
  audio?: string;
  deadline: number;
  serverTime?: number;
}

export interface AnswerResult {
  correct: boolean;
  points: number;
  answerIndex: number;
}

export interface LeaderboardEntry {
  rank: number;
  you: boolean;
  name: string;
  score: number;
  avatar?: { look: string; title: string; banner: string } | null;
}

export interface CacheStats {
  hits: number;
  misses: number;
}

export type CacheStatus = "HIT" | "MISS" | null;

export interface NewQuestionPayload {
  audio?: string;
  explanation?: string;
  excerpt?: string;
  category?: string;
  text: string;
  options: [string, string, string, string];
  answerIndex: number;
}

export interface CreatedQuestion extends NewQuestionPayload {
  id: string;
  category: string;
}

export interface QuizDraft {
  status?: "draft" | "published";
  visibility?: "private" | "public";
  folder?: string;
  hidden?: number;
  title: string;
  questions: NewQuestionPayload[];
}
export interface SavedQuiz extends QuizDraft {
  id: string;
  revision: number;
  status: "draft" | "published";
}
export interface QuizSummary {
  id: string;
  title: string;
  questionCount: number;
  status: "draft" | "published";
  visibility?: "private" | "public";
  folder?: string;
  hidden?: number;
}
