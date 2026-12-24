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
app.use(corsMiddleware);
app.use(express.json());
app.use(cookieParser());

app.use("/auth", authRouter);
app.get("/api/csrf", csrfTokenHandler);
app.get("/api/auth/me", requireAuth, (req, res) => {
  res.json({ user: req.user });
});
app.use("/api", csrfProtection, apiRouter);
