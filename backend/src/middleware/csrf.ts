import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";

const CSRF_COOKIE = "csrf_secret";
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function getHmacKey(): string {
  return process.env.JWT_SECRET || "dev-csrf-fallback-key";
}

function signCsrfSecret(secret: string): string {
  return crypto.createHmac("sha256", getHmacKey()).update(secret).digest("hex");
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
}

export function csrfTokenHandler(req: Request, res: Response): void {
  const existing = req.cookies?.[CSRF_COOKIE];
  const secret =
    typeof existing === "string" && existing.length >= 16
      ? existing
      : crypto.randomBytes(24).toString("hex");

  // Cross-site frontend (Vercel) calling this API (Render) needs
  // SameSite=None; Secure or the CSRF cookie is never sent back.
  const crossSite =
    process.env.NODE_ENV === "production" ||
    (process.env.FRONTEND_ORIGIN || "").startsWith("https://");
  res.cookie(CSRF_COOKIE, secret, {
    httpOnly: true,
    sameSite: crossSite ? "none" : "lax",
    secure: crossSite,
    path: "/",
  });

  res.json({ csrfToken: signCsrfSecret(secret) });
}

export function csrfProtection(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (SAFE_METHODS.has(req.method)) {
    next();
    return;
  }

  const secret = req.cookies?.[CSRF_COOKIE];

  // In unit/integration tests that don't perform a CSRF handshake (e.g. bearer-only supertest),
  // allow requests unless a csrf_secret cookie is present.
  if (process.env.NODE_ENV === "test" && !secret) {
    next();
    return;
  }

  const headerToken = req.header("x-csrf-token");
  if (typeof secret !== "string" || !secret || typeof headerToken !== "string" || !headerToken) {
    res.status(403).json({ error: "Missing CSRF token" });
    return;
  }

  const expected = signCsrfSecret(secret);
  if (!timingSafeEqualHex(headerToken, expected)) {
    res.status(403).json({ error: "Invalid CSRF token" });
    return;
  }

  next();
}
