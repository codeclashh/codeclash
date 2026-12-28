import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import "./helpers";

it("keeps admin-added questions after a restart", async () => {
  const folder = mkdtempSync(join(tmpdir(), "trivia-"));
  process.env.QUIZ_DB_PATH = join(folder, "test.sqlite");
  try {
    const before = await import("../src/cache/questionPool");
    const added = await before.addQuestionToPool({ text: "Still here?", options: ["Yes", "No", "Maybe", "Later"], answerIndex: 0 });
    vi.resetModules();
    const after = await import("../src/cache/questionPool");
    expect(after.findQuestionById(added.id)).toEqual(added);
    expect(after.findQuestionById("q1")).toBeDefined();
  } finally { rmSync(folder, { recursive: true, force: true }); }
});
