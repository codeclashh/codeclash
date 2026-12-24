import jwt from "jsonwebtoken";

export type Role = "user" | "admin";

export interface TokenPayload {
  sub: string;
  name: string;
  email?: string;
  picture?: string;
  role: Role;
}

function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error("JWT_SECRET environment variable is required");
  }
  return secret;
}

export function resolveRole(email: string, emailVerified: boolean): Role {
  if (!emailVerified) {
    return "user";
  }
  const admins = (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return admins.includes(email.trim().toLowerCase()) ? "admin" : "user";
}

export function signAccessToken(payload: TokenPayload): string {
  const claims: TokenPayload = {
    sub: payload.sub,
    name: payload.name,
    role: payload.role,
    ...(payload.email ? { email: payload.email } : {}),
    ...(payload.picture ? { picture: payload.picture } : {}),
  };

  return jwt.sign(claims, getJwtSecret(), {
    algorithm: "HS256",
    expiresIn: "15m",
  });
}

export function verifyAccessToken(token: string): TokenPayload {
  const decoded = jwt.verify(token, getJwtSecret(), {
    algorithms: ["HS256"],
  });

  if (
    typeof decoded !== "object" ||
    decoded === null ||
    typeof decoded.sub !== "string" ||
    typeof decoded.name !== "string" ||
    (decoded.role !== "user" && decoded.role !== "admin") ||
    (decoded.email !== undefined && typeof decoded.email !== "string") ||
    (decoded.picture !== undefined && typeof decoded.picture !== "string")
  ) {
    throw new Error("Invalid token payload");
  }

  return {
    sub: decoded.sub,
    name: decoded.name,
    role: decoded.role,
    ...(decoded.email ? { email: decoded.email } : {}),
    ...(decoded.picture ? { picture: decoded.picture } : {}),
  };
}
