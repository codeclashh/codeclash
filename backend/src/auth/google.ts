import crypto from "node:crypto";
import { Router, type CookieOptions, type Request } from "express";
import { CodeChallengeMethod, OAuth2Client } from "google-auth-library";
import { authRateLimiter } from "../middleware/security";
import { resolveRole, signAccessToken, type TokenPayload } from "./jwt";
import {
  issueRefreshToken,
  revokeRefreshToken,
  rotateRefreshToken,
} from "./refreshStore";

export const authRouter = Router();
authRouter.use(authRateLimiter);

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

authRouter.get("/google", (req, res) => {
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    res.status(500).json({ error: "Google OAuth is not configured" });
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

authRouter.get("/callback", async (req, res) => {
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
    res.status(400).json({ error: "Invalid OAuth state or code" });
    return;
  }

  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    res.status(500).json({ error: "Google OAuth is not configured" });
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
      res.status(401).json({ error: "Missing Google ID token" });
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
      res.status(401).json({ error: "Invalid Google ID token claims" });
      return;
    }

    if (!payload.email || payload.email_verified !== true) {
      res.status(403).json({ error: "Verified Google email is required" });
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
    res.status(401).json({ error: "Google authentication failed" });
  }
});

authRouter.post("/refresh", async (req, res) => {
  const currentToken = req.cookies?.refresh_token;
  if (typeof currentToken !== "string" || !currentToken) {
    res.status(401).json({ error: "Missing refresh token" });
    return;
  }

  const rotated = await rotateRefreshToken(currentToken);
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
    await revokeRefreshToken(currentToken);
  }
  res.clearCookie("refresh_token", { path: "/auth" });
  res.status(204).end();
});
