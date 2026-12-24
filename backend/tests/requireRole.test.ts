// ASSUMED CONTRACT: backend/src/app.ts exports `app` (Express, no listen()).
// POST /api/admin/questions is admin-only.
import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import { bearer } from "./helpers";

let app: any;
beforeAll(async () => {
  app = (await import("../src/app")).app;
});

const body = { text: "2+2?", options: ["1", "2", "3", "4"], answer: 3 };

describe("requireRole", () => {
  it("returns 401 without a token", async () => {
    await request(app).post("/api/admin/questions").send(body).expect(401);
  });
  it("returns 403 for a user", async () => {
    await request(app)
      .post("/api/admin/questions")
      .set("Authorization", bearer("user"))
      .send(body)
      .expect(403);
  });
  it("lets an admin through", async () => {
    const res = await request(app)
      .post("/api/admin/questions")
      .set("Authorization", bearer("admin"))
      .send(body);
    expect([401, 403]).not.toContain(res.status);
  });
});
