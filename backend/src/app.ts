import { resolve } from "node:path";
import cookieParser from "cookie-parser";
import express, { type NextFunction, type Request, type Response } from "express";
import { authRouter } from "./auth/google";
import {
  corsMiddleware,
  csrfProtection,
  csrfTokenHandler,
  helmetMiddleware,
  requireAuth,
} from "./middleware";
import { apiRouter } from "./routes";

export const app = express();

// Behind a hosting proxy every visitor shares the proxy's address unless Express is told how
// many proxies to trust, and the per-address rate limits would then apply to everyone at once.
if (process.env.TRUST_PROXY) app.set("trust proxy", Number(process.env.TRUST_PROXY));

app.use(helmetMiddleware);
app.use((req, res, next) => {
  if (req.get("origin") === req.protocol + "://" + req.get("host")) return next();
  return corsMiddleware(req, res, next);
});
app.use(express.json({ limit: "1mb" }));
app.use(cookieParser());

app.get("/health", (_req, res) => { res.json({ status: "ok" }); });
app.use("/auth", authRouter);
app.get("/api/csrf", csrfTokenHandler);
app.get("/api/auth/me", requireAuth, (req, res) => {
  res.json({ user: req.user });
});
app.use("/api", csrfProtection, apiRouter);
app.use(["/api", "/auth"], (_req, res) => { res.status(404).json({ error: "Not found" }); });

// Local join links serve the compiled player pages from the API origin.
if (process.env.NODE_ENV !== "production") {
  const client = resolve(__dirname, "../../frontend/dist");
  app.use("/assets", express.static(resolve(client, "assets")));
  app.get(["/", "/join", "/rooms/:code", "/practice/:code"], (_req, res) => res.sendFile(resolve(client, "index.html")));
}

// Four arguments mark this as Express's error handler. Details stay in the log, not the response.
app.use((err: Error & { status?: number }, _req: Request, res: Response, next: NextFunction) => {
  if (res.headersSent) { next(err); return; }
  const status = err.status && err.status >= 400 && err.status < 500 ? err.status : 500;
  if (status === 500) console.error("Unhandled error:", err);
  res.status(status).json({
    error: status === 413 ? "That is too large to save." : status === 403 ? "This site may not use the API."
      : status < 500 ? "The request could not be read." : "Something went wrong. Please try again.",
  });
});
