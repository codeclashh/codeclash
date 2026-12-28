import { networkInterfaces } from "node:os";

// The address players on other devices can open. In development that is this computer's network address.
export function playerOrigin(): string | undefined {
  if (process.env.STUDENT_ORIGIN) return process.env.STUDENT_ORIGIN;
  if (process.env.NODE_ENV === "production") return undefined;
  const lan = Object.values(networkInterfaces()).flat().find(n => n && !n.internal && n.family === "IPv4" &&
    /^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(n.address));
  return lan ? "http://" + lan.address + ":" + (process.env.PORT || 4000) : undefined;
}
