import { expect, it } from "vitest";
import { importQuestions } from "../../frontend/src/importQuestions";

it("reads a spreadsheet with a header, quotes and commas", () => {
  const csv = 'Question,Option 1,Option 2,Option 3,Option 4,Correct\r\n"Which is ""red"", exactly?",Red,Blue,Green,Gold,1\n' +
    "Pick B,w,x,y,z,b\nPick by text,one,two,three,four,three\nBroken,only,two,,,1\n";
  const { questions, skipped } = importQuestions(csv);
  expect(questions.map(q => [q.text, q.answerIndex])).toEqual([['Which is "red", exactly?', 0], ["Pick B", 1], ["Pick by text", 2]]);
  expect(skipped).toBe(1);
});

it("turns a Quizlet export into four-choice questions", () => {
  const { questions } = importQuestions("cat\tchat\ndog\tchien\nbird\toiseau\nfish\tpoisson\nhorse\tcheval");
  expect(questions).toHaveLength(5);
  for (const [i, q] of questions.entries()) {
    expect(q.options[q.answerIndex]).toBe(["chat", "chien", "oiseau", "poisson", "cheval"][i]);
    expect(new Set(q.options).size).toBe(4);
  }
  expect(() => importQuestions("a\t1\nb\t2")).toThrow(/at least four/);
});
