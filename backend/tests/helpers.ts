// Test helpers. Assumes the shared contract: JWT payload { sub, name, role },
// signed HS256 with JWT_SECRET, sent as "Authorization: Bearer <token>".
import jwt from "jsonwebtoken";

process.env.JWT_SECRET ??= "test-secret-not-real";
process.env.FRONTEND_ORIGIN ??= "http://localhost:5173";
process.env.REDIS_URL ??= "redis://localhost:6379";

export const tokenFor = (role: "user" | "admin", name = "tester") =>
  jwt.sign({ sub: `${role}-1`, name, role }, process.env.JWT_SECRET!, { expiresIn: "15m" });

export const bearer = (role: "user" | "admin") => `Bearer ${tokenFor(role)}`;
