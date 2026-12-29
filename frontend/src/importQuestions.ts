// Turns a spreadsheet export or a Quizlet export into deck questions.
import type { NewQuestionPayload } from "./types";

// CSV with quoted cells, or tab separated text.
function parseTable(text: string): string[][] {
  const firstLine = text.slice(0, text.indexOf("\n") + 1 || text.length);
  const separator = firstLine.includes("\t") ? "\t" : ",";
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === separator) { row.push(cell); cell = ""; }
    else if (c === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else if (c !== "\r") cell += c;
  }
  row.push(cell);
  rows.push(row);
  return rows.map(r => r.map(v => v.trim())).filter(r => r.some(Boolean));
}

const LETTER = ["a", "b", "c", "d"];
function correctColumn(value: string, options: string[]) {
  const v = value.toLowerCase();
  if (/^[1-4]$/.test(v)) return Number(v) - 1;
  if (LETTER.includes(v)) return LETTER.indexOf(v);
  return options.findIndex(o => o.toLowerCase() === v);
}

export function importQuestions(text: string): { questions: NewQuestionPayload[]; skipped: number } {
  const rows = parseTable(text.replace(/^\uFEFF/, ""));
  if (!rows.length) return { questions: [], skipped: 0 };
  // Two columns are term and definition, as Quizlet exports them. Wrong choices come from other cards.
  if (rows.every(r => r.filter(Boolean).length <= 2)) {
    const cards = rows.filter(r => r[0] && r[1]);
    const answers = [...new Set(cards.map(r => r[1]))];
    if (answers.length < 4) throw new Error("Paste at least four cards with different definitions, so each question has four choices.");
    const questions = cards.map(([term, definition], i): NewQuestionPayload => {
      const others = answers.filter(a => a !== definition);
      const wrong = [0, 1, 2].map(k => others[(i * 3 + k) % others.length]);
      const answerIndex = i % 4;
      return { text: term, answerIndex, options: [...wrong.slice(0, answerIndex), definition, ...wrong.slice(answerIndex)] as NewQuestionPayload["options"] };
    });
    return { questions, skipped: rows.length - cards.length };
  }
  // Otherwise: question, four choices, then which one is right (1-4, A-D or the text itself).
  const questions: NewQuestionPayload[] = [];
  let skipped = 0;
  rows.forEach((r, i) => {
    const [question, a, b, c, d, correct = ""] = r;
    const options = [a, b, c, d] as NewQuestionPayload["options"];
    const answerIndex = correctColumn(correct, options);
    if (question && options.every(Boolean) && answerIndex >= 0) questions.push({ text: question, options, answerIndex });
    else if (i) skipped++; // The first row is allowed to be a header.
  });
  return { questions, skipped };
}
