import { describe, it, expect, beforeEach, vi } from "vitest";
import express from "express";
import cookieParser from "cookie-parser";
import request from "supertest";
import { bearer } from "./helpers";

const mockGetToken = vi.fn();
const mockVerifyIdToken = vi.fn();
const mockGenerateAuthUrl = vi.fn();

vi.mock("google-auth-library", () => {
  return {
    CodeChallengeMethod: { S256: "S256" },
    OAuth2Client: class MockOAuth2Client {
      generateAuthUrl(opts: Record<string, unknown>) {
        return mockGenerateAuthUrl(opts);
      }
      getToken(opts: Record<string, unknown>) {
        return mockGetToken(opts);
      }
      verifyIdToken(opts: Record<string, unknown>) {
        return mockVerifyIdToken(opts);
      }
    },
  };
});

import { resolveRole, signAccessToken, verifyAccessToken } from "../src/auth/jwt";
import {
  clearRefreshStore,
  issueRefreshToken,
  rotateRefreshToken,
} from "../src/auth/refreshStore";
import { authRouter } from "../src/auth/google";
import { requireAuth, requireRole } from "../src/middleware/auth";
import { corsMiddleware, helmetMiddleware } from "../src/middleware/security";
import { csrfProtection, csrfTokenHandler } from "../src/middleware/csrf";
import { app as realApp } from "../src/app";

function createTestApp() {
  const app = express();
  app.use(helmetMiddleware);
  app.use(corsMiddleware);
  app.use(express.json());
  app.use(cookieParser());
  app.use("/auth", authRouter);
  app.get("/api/csrf", csrfTokenHandler);
  app.get("/api/auth/me", requireAuth, (req, res) => {
    res.json({ user: req.user });
  });
  app.post("/api/protected", csrfProtection, requireAuth, requireRole("admin"), (_req, res) => {
    res.json({ ok: true });
  });
  return app;
}

describe("JWT & ADMIN_EMAILS role resolution", () => {
  it("signs and verifies a 15m token with { sub, name, email, picture, role }", () => {
    const token = signAccessToken({
      sub: "google-123",
      name: "Alice",
      email: "alice@example.com",
      picture: "https://example.com/a.png",
      role: "user",
    });
    const payload = verifyAccessToken(token);
    expect(payload).toEqual({
      sub: "google-123",
      name: "Alice",
      email: "alice@example.com",
      picture: "https://example.com/a.png",
      role: "user",
    });
  });

  it("rejects tampered JWT tokens", () => {
    expect(() => verifyAccessToken("not.a.valid.jwt")).toThrow();
  });

  it("grants admin only to allowlisted verified emails", () => {
    process.env.ADMIN_EMAILS = "boss@example.com, Alice@Example.com ";
    expect(resolveRole("alice@example.com", true)).toBe("admin");
    expect(resolveRole("alice@example.com", false)).toBe("user");
    expect(resolveRole("bob@example.com", true)).toBe("user");
  });
});

describe("Google OAuth2 / OIDC login & callback", () => {
  beforeEach(() => {
    clearRefreshStore();
    vi.clearAllMocks();
    process.env.GOOGLE_CLIENT_ID = "test-google-client-id";
    process.env.GOOGLE_CLIENT_SECRET = "test-google-client-secret";
    process.env.GOOGLE_CALLBACK_URL = "http://localhost:4000/auth/callback";
    process.env.ADMIN_EMAILS = "admin@example.com";
    mockGenerateAuthUrl.mockImplementation((opts: Record<string, unknown>) => {
      const params = new URLSearchParams({
        scope: Array.isArray(opts.scope) ? opts.scope.join(" ") : "",
        state: String(opts.state),
        nonce: String(opts.nonce),
        code_challenge: String(opts.code_challenge),
        code_challenge_method: String(opts.code_challenge_method),
      });
      return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
    });
  });

  it("GET /auth/google sets oauth_tx cookie and redirects with PKCE, state, nonce, and OIDC scopes", async () => {
    const app = createTestApp();
    const res = await request(app).get("/auth/google");

    expect(res.status).toBe(302);
    expect(res.headers.location).toContain("https://accounts.google.com/o/oauth2/v2/auth");
    expect(res.headers.location).toContain("scope=openid+email+profile");
    expect(res.headers.location).toContain("code_challenge_method=S256");

    const cookies = res.headers["set-cookie"] as unknown as string[];
    expect(cookies.some((c) => c.startsWith("oauth_tx=") && c.includes("HttpOnly"))).toBe(true);
  });

  it("rejects callback with invalid or missing state", async () => {
    const app = createTestApp();
    await request(app).get("/auth/callback?code=abc&state=wrong").expect(400);
  });

  it("rejects callback when Google ID token verification fails", async () => {
    const app = createTestApp();
    const startRes = await request(app).get("/auth/google");
    const txCookie = (startRes.headers["set-cookie"] as unknown as string[])[0];
    const url = new URL(startRes.headers.location);
    const state = url.searchParams.get("state")!;

    mockGetToken.mockResolvedValue({ tokens: { id_token: "bad-token" } });
    mockVerifyIdToken.mockRejectedValue(new Error("Invalid token"));

    await request(app)
      .get(`/auth/callback?code=good-code&state=${state}`)
      .set("Cookie", [txCookie])
      .expect(401);
  });

  it("rejects callback when OIDC nonce mismatches", async () => {
    const app = createTestApp();
    const startRes = await request(app).get("/auth/google");
    const txCookie = (startRes.headers["set-cookie"] as unknown as string[])[0];
    const url = new URL(startRes.headers.location);
    const state = url.searchParams.get("state")!;

    mockGetToken.mockResolvedValue({ tokens: { id_token: "id-tok" } });
    mockVerifyIdToken.mockResolvedValue({
      getPayload: () => ({
        sub: "g-1",
        iss: "https://accounts.google.com",
        nonce: "wrong-nonce",
        email: "user@example.com",
        email_verified: true,
        name: "User",
      }),
    });

    await request(app)
      .get(`/auth/callback?code=good-code&state=${state}`)
      .set("Cookie", [txCookie])
      .expect(401);
  });

  it("rejects callback when Google email is unverified", async () => {
    const app = createTestApp();
    const startRes = await request(app).get("/auth/google");
    const txCookie = (startRes.headers["set-cookie"] as unknown as string[])[0];
    const url = new URL(startRes.headers.location);
    const state = url.searchParams.get("state")!;
    const nonce = url.searchParams.get("nonce")!;

    mockGetToken.mockResolvedValue({ tokens: { id_token: "id-tok" } });
    mockVerifyIdToken.mockResolvedValue({
      getPayload: () => ({
        sub: "g-2",
        iss: "https://accounts.google.com",
        nonce,
        email: "admin@example.com",
        email_verified: false,
        name: "Unverified Admin",
      }),
    });

    await request(app)
      .get(`/auth/callback?code=good-code&state=${state}`)
      .set("Cookie", [txCookie])
      .expect(403);
  });

  it("completes login, sets HttpOnly refresh cookie, omits token from redirect, and assigns roles", async () => {
    const app = createTestApp();
    const startRes = await request(app).get("/auth/google");
    const txCookie = (startRes.headers["set-cookie"] as unknown as string[])[0];
    const url = new URL(startRes.headers.location);
    const state = url.searchParams.get("state")!;
    const nonce = url.searchParams.get("nonce")!;

    mockGetToken.mockResolvedValue({ tokens: { id_token: "valid-id-token" } });
    mockVerifyIdToken.mockResolvedValue({
      getPayload: () => ({
        sub: "g-admin-1",
        iss: "https://accounts.google.com",
        nonce,
        email: "admin@example.com",
        email_verified: true,
        name: "Admin User",
        picture: "https://example.com/pic.png",
      }),
    });

    const cbRes = await request(app)
      .get(`/auth/callback?code=good-code&state=${state}`)
      .set("Cookie", [txCookie]);

    expect(cbRes.status).toBe(302);
    expect(cbRes.headers.location).toBe("http://localhost:5173/");
    expect(cbRes.headers.location).not.toContain("token");

    const cookies = cbRes.headers["set-cookie"] as unknown as string[];
    const refreshCookie = cookies.find((c) => c.startsWith("refresh_token="));
    expect(refreshCookie).toBeDefined();
    expect(refreshCookie).toContain("HttpOnly");

    const refreshRes = await request(app)
      .post("/auth/refresh")
      .set("Cookie", [refreshCookie!])
      .expect(200);

    expect(refreshRes.body.accessToken).toBeTypeOf("string");
    expect(refreshRes.body.user).toEqual({
      sub: "g-admin-1",
      name: "Admin User",
      email: "admin@example.com",
      picture: "https://example.com/pic.png",
      role: "admin",
    });
  });
});

describe("Refresh rotation, reuse detection, and logout", () => {
  beforeEach(() => {
    clearRefreshStore();
  });

  it("rotates refresh token and revokes family on reuse", async () => {
    const user = { sub: "1", name: "Alice", email: "alice@example.com", role: "user" as const };
    const t1 = await issueRefreshToken(user);
    const rotated = await rotateRefreshToken(t1);
    expect(rotated).not.toBeNull();
    expect(rotated!.token).not.toBe(t1);

    expect(await rotateRefreshToken(t1)).toBeNull();
    expect(await rotateRefreshToken(rotated!.token)).toBeNull();
  });

  it("POST /auth/logout revokes the session", async () => {
    const app = createTestApp();
    const user = { sub: "7", name: "Bob", email: "bob@example.com", role: "user" as const };
    const t1 = await issueRefreshToken(user);

    const logoutRes = await request(app)
      .post("/auth/logout")
      .set("Cookie", [`refresh_token=${t1}`]);
    expect(logoutRes.status).toBe(204);

    await request(app)
      .post("/auth/refresh")
      .set("Cookie", [`refresh_token=${t1}`])
      .expect(401);
  });
});

describe("Auth, /api/auth/me, Role, CSRF & CORS", () => {
  it("GET /api/auth/me returns 401 without JWT and 200 with JWT", async () => {
    await request(realApp).get("/api/auth/me").expect(401);

    const res = await request(realApp)
      .get("/api/auth/me")
      .set("Authorization", bearer("user"))
      .expect(200);
    expect(res.body.user.role).toBe("user");
  });

  it("enforces requireAuth and requireRole", async () => {
    const app = createTestApp();
    await request(app).post("/api/protected").expect(401);
    await request(app)
      .post("/api/protected")
      .set("Authorization", bearer("user"))
      .expect(403);
    await request(app)
      .post("/api/protected")
      .set("Authorization", bearer("admin"))
      .expect(200);
  });

  it("issues and validates CSRF token on state-changing requests", async () => {
    const app = createTestApp();
    const csrfRes = await request(app).get("/api/csrf").expect(200);
    const { csrfToken } = csrfRes.body;
    const cookies = csrfRes.headers["set-cookie"] as unknown as string[];

    await request(app)
      .post("/api/protected")
      .set("Cookie", cookies)
      .set("Authorization", bearer("admin"))
      .expect(403);

    await request(app)
      .post("/api/protected")
      .set("Cookie", cookies)
      .set("X-CSRF-Token", csrfToken)
      .set("Authorization", bearer("admin"))
      .expect(200);
  });

  it("allows FRONTEND_ORIGIN in CORS and blocks other origins", async () => {
    const app = createTestApp();
    const okRes = await request(app)
      .get("/api/auth/me")
      .set("Origin", "http://localhost:5173")
      .set("Authorization", bearer("user"));
    expect(okRes.status).toBe(200);
    expect(okRes.headers["access-control-allow-origin"]).toBe("http://localhost:5173");

    const badRes = await request(app)
      .get("/api/auth/me")
      .set("Origin", "https://evil.example.com")
      .set("Authorization", bearer("user"));
    expect(badRes.status).toBe(403);
    expect(badRes.headers["access-control-allow-origin"]).toBeUndefined();
  });
});
