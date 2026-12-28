import crypto from "node:crypto";
import { Router, type CookieOptions, type Request, type Response } from "express";
import { CodeChallengeMethod, OAuth2Client } from "google-auth-library";
import { database } from "../database";
import { csrfProtection } from "../middleware/csrf";
import { authRateLimiter, sessionRateLimiter } from "../middleware/security";
import { resolveRole, signAccessToken, type TokenPayload } from "./jwt";
import {
  issueRefreshToken,
  revokeRefreshToken,
  rotateRefreshToken,
} from "./refreshStore";

export const authRouter = Router();
authRouter.use(sessionRateLimiter);

const VALID_ISSUERS = new Set([
  "https://accounts.google.com",
  "accounts.google.com",
]);

const isProd = () => process.env.NODE_ENV === "production";

// Frontend (Vercel) and backend (Render) are different sites in production,
// so the refresh cookie must be SameSite=None; Secure or the browser will
// not send it on the cross-site POST /auth/refresh and login will loop
// back to /login.
const isCrossSiteFrontend = () =>
  isProd() || (process.env.FRONTEND_ORIGIN || "").startsWith("https://");

const refreshCookieOptions = (): CookieOptions => ({
  httpOnly: true,
  sameSite: isCrossSiteFrontend() ? "none" : "lax",
  secure: isCrossSiteFrontend(),
  path: "/auth",
  maxAge: 7 * 24 * 60 * 60 * 1000,
});

const txCookieOptions = (): CookieOptions => ({
  httpOnly: true,
  sameSite: "lax",
  secure: isProd(),
  path: "/auth",
  maxAge: 10 * 60 * 1000,
});

function getFrontendOrigin(): string {
  return (process.env.FRONTEND_ORIGIN || "http://localhost:5173").replace(/\/$/, "");
}

function getCallbackUrl(req: Request): string {
  return (
    process.env.GOOGLE_CALLBACK_URL ||
    `${req.protocol}://${req.get("host")}/auth/callback`
  );
}

function createGoogleClient(redirectUri: string): OAuth2Client {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error("Google OAuth credentials are not configured");
  }
  return new OAuth2Client(clientId, clientSecret, redirectUri);
}

interface OAuthTxCookie {
  state: string;
  nonce: string;
  codeVerifier: string;
}

function localPreviewAvailable(req: Request) {
  return process.env.LOCAL_TEACHER_PREVIEW === "true" && !isProd() &&
    ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress || "");
}

authRouter.get("/options", (req, res) => {
  res.json({ localPreview: localPreviewAvailable(req) });
});

authRouter.post("/preview", authRateLimiter, csrfProtection, async (req, res) => {
  if (!localPreviewAvailable(req)) { res.sendStatus(404); return; }
  const user: TokenPayload = { sub: "preview-" + crypto.randomUUID(), name: "Preview host", role: "user" };
  try {
    const token = await issueRefreshToken(user);
    const sample = [
      { text: "Which planet is closest to the Sun?", options: ["Earth", "Mercury", "Mars", "Venus"], answerIndex: 1 },
      { text: "Which planet is famous for its bright rings?", options: ["Saturn", "Mars", "Earth", "Venus"], answerIndex: 0 },
    ];
    database().prepare("INSERT INTO quizzes (id, owner, title, questions, status) VALUES (?, ?, ?, ?, 'published')")
      .run(crypto.randomUUID(), user.sub, "Solar system warm-up", JSON.stringify(sample));
    res.cookie("refresh_token", token, refreshCookieOptions());
    res.json({ accessToken: signAccessToken(user) });
  } catch { res.status(503).json({ error: "Preview could not start. Check that Redis is running and try again." }); }
});

function loginFailure(req: Request, res: Response, status: number, error: string) {
  if (req.headers.accept?.includes("text/html")) {
    res.redirect(getFrontendOrigin() + "/login?error=" + encodeURIComponent(error + ". Please try signing in again."));
  } else {
    res.status(status).json({ error });
  }
}

authRouter.get("/google", authRateLimiter, (req, res) => {
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    loginFailure(req, res, 500, "Google OAuth is not configured");
    return;
  }

  const state = crypto.randomBytes(16).toString("hex");
  const nonce = crypto.randomBytes(16).toString("hex");
  const codeVerifier = crypto.randomBytes(32).toString("base64url");
  const codeChallenge = crypto
    .createHash("sha256")
    .update(codeVerifier)
    .digest("base64url");

  const tx: OAuthTxCookie = { state, nonce, codeVerifier };
  res.cookie("oauth_tx", JSON.stringify(tx), txCookieOptions());

  const client = createGoogleClient(getCallbackUrl(req));
  const authUrl = client.generateAuthUrl({
    access_type: "online",
    scope: ["openid", "email", "profile"],
    state,
    nonce,
    code_challenge: codeChallenge,
    code_challenge_method: CodeChallengeMethod.S256,
    prompt: "select_account",
  });

  res.redirect(authUrl);
});

authRouter.get("/callback", authRateLimiter, async (req, res) => {
  const code = typeof req.query.code === "string" ? req.query.code : "";
  const state = typeof req.query.state === "string" ? req.query.state : "";
  const rawTx = req.cookies?.oauth_tx;

  res.clearCookie("oauth_tx", { path: "/auth" });

  let tx: OAuthTxCookie | null = null;
  if (typeof rawTx === "string") {
    try {
      const parsed = JSON.parse(rawTx) as Partial<OAuthTxCookie>;
      if (
        typeof parsed.state === "string" &&
        typeof parsed.nonce === "string" &&
        typeof parsed.codeVerifier === "string"
      ) {
        tx = {
          state: parsed.state,
          nonce: parsed.nonce,
          codeVerifier: parsed.codeVerifier,
        };
      }
    } catch {
      tx = null;
    }
  }

  if (!code || !state || !tx || state !== tx.state) {
    loginFailure(req, res, 400, "Invalid OAuth state or code");
    return;
  }

  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    loginFailure(req, res, 500, "Google OAuth is not configured");
    return;
  }

  try {
    const redirectUri = getCallbackUrl(req);
    const client = createGoogleClient(redirectUri);
    const { tokens } = await client.getToken({
      code,
      codeVerifier: tx.codeVerifier,
      redirect_uri: redirectUri,
    });

    if (!tokens.id_token) {
      loginFailure(req, res, 401, "Missing Google ID token");
      return;
    }

    const ticket = await client.verifyIdToken({
      idToken: tokens.id_token,
      audience: clientId,
    });

    const payload = ticket.getPayload();
    if (
      !payload ||
      !payload.sub ||
      !payload.iss ||
      !VALID_ISSUERS.has(payload.iss) ||
      payload.nonce !== tx.nonce
    ) {
      loginFailure(req, res, 401, "Invalid Google ID token claims");
      return;
    }

    if (!payload.email || payload.email_verified !== true) {
      loginFailure(req, res, 403, "Verified Google email is required");
      return;
    }

    const user: TokenPayload = {
      sub: payload.sub,
      name: payload.name || payload.email,
      email: payload.email,
      ...(payload.picture ? { picture: payload.picture } : {}),
      role: resolveRole(payload.email, payload.email_verified),
    };

    const refreshToken = await issueRefreshToken(user);
    res.cookie("refresh_token", refreshToken, refreshCookieOptions());

    // Secure session handoff: redirect to frontend without exposing any access token
    // in URL query/fragment. The frontend calls POST /auth/refresh (with credentials)
    // on load to receive the short-lived 15-minute JWT access token in memory.
    res.redirect(`${getFrontendOrigin()}/`);
  } catch {
    loginFailure(req, res, 401, "Google authentication failed");
  }
});

authRouter.post("/refresh", async (req, res) => {
  const currentToken = req.cookies?.refresh_token;
  if (typeof currentToken !== "string" || !currentToken) {
    res.status(401).json({ error: "Missing refresh token" });
    return;
  }

  let rotated;
  try {
    rotated = await rotateRefreshToken(currentToken);
  } catch (err) {
    // Keep the cookie: the session is still good once Redis is back.
    console.error("Could not refresh a session:", err);
    res.status(503).json({ error: "Sign-in is unavailable right now. Try again shortly." });
    return;
  }
  if (!rotated) {
    res.clearCookie("refresh_token", { path: "/auth" });
    res.status(401).json({ error: "Invalid or expired refresh token" });
    return;
  }

  const accessToken = signAccessToken(rotated.user);
  res.cookie("refresh_token", rotated.token, refreshCookieOptions());
  res.json({ accessToken, user: rotated.user });
});

authRouter.post("/logout", async (req, res) => {
  const currentToken = req.cookies?.refresh_token;
  if (typeof currentToken === "string" && currentToken) {
    try {
      await revokeRefreshToken(currentToken);
    } catch (err) {
      console.error("Could not revoke a session:", err);
    }
  }
  res.clearCookie("refresh_token", { path: "/auth" });
  res.status(204).end();
});
