import { randomInt } from "node:crypto";
import { database } from "../database";
import type { Question } from "./questionPool";

// Ids are deck:<quizId>:<revision>:<index>, so an edited deck retires the questions already served.
function publishedDeck(quizId: string, owner: string) {
  const row = database().prepare(`SELECT title, questions, revision FROM quizzes WHERE id = ? AND status = 'published'
    AND (owner = ? OR (visibility = 'public' AND hidden = 0))`).get(quizId, owner);
  if (!row) return undefined;
  const questions: Question[] = JSON.parse(String(row.questions));
  return questions.map((q, i): Question => ({
    id: `deck:${quizId}:${row.revision}:${i}`, category: String(row.title),
    text: q.text, options: q.options, answerIndex: q.answerIndex, audio: q.audio,
  }));
}

// A random question from the player's own deck, never the one they just had if there is another.
export function nextDeckQuestion(quizId: string, owner: string, after?: string) {
  const deck = publishedDeck(quizId, owner);
  if (!deck) return undefined;
  const choices = deck.length > 1 ? deck.filter(q => q.id !== after) : deck;
  return choices[randomInt(choices.length)];
}

export function findDeckQuestion(questionId: string, owner: string) {
  const [, quizId] = questionId.split(":");
  return publishedDeck(quizId, owner)?.find(q => q.id === questionId);
}
