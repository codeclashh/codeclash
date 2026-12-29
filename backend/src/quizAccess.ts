import { database } from "./database";

// A deck can be played by its owner, or by anyone once it is published to the library.
export function playableQuiz(id: unknown, user: string) {
  if (typeof id !== "string") return undefined;
  const row = database().prepare(`SELECT title, questions, owner FROM quizzes
    WHERE id = ? AND status = 'published' AND (owner = ? OR (visibility = 'public' AND hidden = 0))`).get(id, user);
  return row && { title: String(row.title), questions: String(row.questions), own: row.owner === user };
}
