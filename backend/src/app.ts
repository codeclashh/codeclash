import { resolve } from "node:path";
import cookieParser from "cookie-parser";
import express from "express";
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

app.use(helmetMiddleware);
app.use((req, res, next) => {
  if (req.get("origin") === req.protocol + "://" + req.get("host")) return next();
  return corsMiddleware(req, res, next);
});
app.use(express.json());
app.use(cookieParser());

app.use("/auth", authRouter);
app.get("/api/csrf", csrfTokenHandler);
app.get("/api/auth/me", requireAuth, (req, res) => {
  res.json({ user: req.user });
});
app.use("/api", csrfProtection, apiRouter);

// Local classroom links serve the compiled student interface from the API origin.
if (process.env.NODE_ENV !== "production") {
  const client = resolve(__dirname, "../../frontend/dist");
  app.use("/assets", express.static(resolve(client, "assets")));
  app.get(["/join", "/rooms/:code", "/practice/:code"], (_req, res) => res.sendFile(resolve(client, "index.html")));
}
