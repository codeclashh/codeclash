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
    callback(new Error(`Origin ${origin} not allowed by CORS`));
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

export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many auth requests, please try again later" },
});

