// ASSUMED CONTRACT: GET /api/questions/next (user) is Redis-cached (60s TTL)
// and sets header X-Cache: MISS then HIT. Needs Redis at REDIS_URL
// (`docker compose up -d redis`; CI provides a redis service).
import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import { bearer } from "./helpers";

let app: any;
beforeAll(async () => {
  app = (await import("../src/app")).app;
  // start from a cold cache so the first request is a MISS
  const { createClient } = await import("redis").catch(() => ({ createClient: null as any }));
  if (createClient) {
    const c = createClient({ url: process.env.REDIS_URL });
    await c.connect();
    await c.flushDb();
    await c.quit();
  }
});

describe("GET /api/questions/next cache", () => {
  it("first request MISS, second request HIT", async () => {
    const first = await request(app).get("/api/questions/next").set("Authorization", bearer("user"));
    expect(first.status).toBe(200);
    expect(first.headers["x-cache"]).toBe("MISS");

    const second = await request(app).get("/api/questions/next").set("Authorization", bearer("user"));
    expect(second.status).toBe(200);
    expect(second.headers["x-cache"]).toBe("HIT");
  });

  it("rejects unauthenticated requests", async () => {
    await request(app).get("/api/questions/next").expect(401);
  });
});
