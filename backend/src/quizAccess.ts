import { database } from "./database";

// Timed games are played with a published deck of your own.
export function playableQuiz(id: unknown, user: string) {
  if (typeof id !== "string") return undefined;
  const row = database().prepare("SELECT title, questions FROM quizzes WHERE id = ? AND owner = ? AND status = 'published'").get(id, user);
  return row && { title: String(row.title), questions: String(row.questions) };
}
