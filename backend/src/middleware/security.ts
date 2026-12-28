import cors from "cors";
import { rateLimit } from "express-rate-limit";
import helmet from "helmet";

export function getAllowedOrigin(): string {
  return (process.env.FRONTEND_ORIGIN || "http://localhost:5173").replace(/\/$/, "");
}

export const corsMiddleware = cors({
  origin(origin, callback) {
    const allowed = getAllowedOrigin();
    if (!origin || origin === allowed) {
      callback(null, true);
      return;
    }
    callback(Object.assign(new Error(`Origin ${origin} not allowed by CORS`), { status: 403 }));
  },
  credentials: true,
  exposedHeaders: ["X-Cache"],
});

export const helmetMiddleware = helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      objectSrc: ["'none'"],
      upgradeInsecureRequests: null,
    },
  },
});

// Every page load refreshes the session, and a whole party can share one address.
export const sessionRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 1000,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests, please try again later" },
});

export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many auth requests, please try again later" },
});

