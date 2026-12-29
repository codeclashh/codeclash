import { rateLimit } from "express-rate-limit";

export const MAX_PLAYERS = 300;

// Players at one event often share an address, so successful joins get a generous allowance
// and only failures, such as guessed codes, are tightly limited.
export const guessLimit = rateLimit({
  windowMs: 60_000, limit: 20, skipSuccessfulRequests: true, standardHeaders: true, legacyHeaders: false,
  message: { error: "Too many failed tries. Wait a minute and try again." },
});

export const floodLimit = rateLimit({
  windowMs: 60_000, limit: 400, standardHeaders: true, legacyHeaders: false,
  message: { error: "Too many players joined from this network. Wait a minute and try again." },
});
