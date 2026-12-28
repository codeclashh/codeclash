import "./env";
import { app } from "./app";
import { redis } from "./cache/redis";

if (!process.env.JWT_SECRET) {
  console.error("JWT_SECRET is not set. Copy .env.example to .env and fill it in.");
  process.exit(1);
}

const port = Number(process.env.PORT) || 4000;

const server = app.listen(port, () => {
  console.log(`Trivia Showdown backend listening on http://localhost:${port}`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    redis.disconnect();
    server.close(() => process.exit(0));
    server.closeIdleConnections();
    setTimeout(() => process.exit(0), 5000).unref();
  });
}
