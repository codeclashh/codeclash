// ASSUMED CONTRACT: backend/src/routes/answer.ts exports
//   computeScore(correct: boolean, timeTakenMs: number): number
// Adjust the import/name if Member 2 exports it differently.
import { describe, it, expect } from "vitest";
import { computeScore } from "../src/routes/answer";

describe("computeScore", () => {
  it("scores a fast correct answer higher than a slow one", () => {
    expect(computeScore(true, 1_000)).toBeGreaterThan(computeScore(true, 20_000));
  });
  it("scores a wrong answer 0, however fast", () => {
    expect(computeScore(false, 500)).toBe(0);
  });
  it("never returns a negative score", () => {
    expect(computeScore(true, 10_000_000)).toBeGreaterThanOrEqual(0);
  });
});
