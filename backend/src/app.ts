import cors from "cors";
import express from "express";
import { apiRouter } from "./routes";

export const app = express();

app.use(
  cors({
    origin: process.env.FRONTEND_ORIGIN || "http://localhost:5173",
    credentials: true,
    exposedHeaders: ["X-Cache"],
  })
);
app.use(express.json());

app.use("/api", apiRouter);
