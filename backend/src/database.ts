import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { seedStarterDecks } from "./data/starterDecks";

let connection: DatabaseSync | undefined;
export function database() {
  if (connection) return connection;
  const path = process.env.QUIZ_DB_PATH || "storage/quizzes.sqlite";
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  // Readers no longer wait for writers, and a busy match writes far fewer times to disk.
  db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL");
  db.exec(`CREATE TABLE IF NOT EXISTS quizzes (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL, title TEXT NOT NULL,
    questions TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1
  ); CREATE INDEX IF NOT EXISTS quizzes_owner ON quizzes(owner)`);
  if (!db.prepare("PRAGMA table_info(quizzes)").all().some(column => column.name === "status")) {
    db.exec("ALTER TABLE quizzes ADD COLUMN status TEXT NOT NULL DEFAULT 'draft'");
  }
  db.exec(`CREATE TABLE IF NOT EXISTS rooms (
    code TEXT PRIMARY KEY, owner TEXT NOT NULL, title TEXT NOT NULL, questions TEXT NOT NULL,
    round INTEGER NOT NULL DEFAULT -1, deadline INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS room_players (
    id TEXT PRIMARY KEY, code TEXT NOT NULL REFERENCES rooms(code), nickname TEXT NOT NULL,
    token TEXT NOT NULL UNIQUE
  );
  CREATE INDEX IF NOT EXISTS room_players_code ON room_players(code);
  CREATE TABLE IF NOT EXISTS room_answers (
    player TEXT NOT NULL REFERENCES room_players(id), round INTEGER NOT NULL,
    choice INTEGER NOT NULL, points INTEGER NOT NULL, PRIMARY KEY(player, round)
  )`);
  const roomColumns = db.prepare("PRAGMA table_info(rooms)").all();
  if (!roomColumns.some(c => c.name === "mode")) {
    db.exec("ALTER TABLE rooms ADD COLUMN mode TEXT NOT NULL DEFAULT 'live'");
  }
  if (!roomColumns.some(c => c.name === "quiz_id")) {
    db.exec("ALTER TABLE rooms ADD COLUMN quiz_id TEXT");
  }
  if (!roomColumns.some(c => c.name === "game")) {
    db.exec("ALTER TABLE rooms ADD COLUMN game TEXT NOT NULL DEFAULT 'classic'");
  }
  if (!db.prepare("PRAGMA table_info(room_answers)").all().some(c => c.name === "maneuver")) {
    db.exec("ALTER TABLE room_answers ADD COLUMN maneuver TEXT");
  }
  if (!roomColumns.some(c => c.name === "created_at")) {
    db.exec("ALTER TABLE rooms ADD COLUMN created_at INTEGER");
  }
  if (!roomColumns.some(c => c.name === "next_code")) {
    db.exec("ALTER TABLE rooms ADD COLUMN next_code TEXT");
  }
  const playerColumns = db.prepare("PRAGMA table_info(room_players)").all();
  // account and account_name are set for signed-in players; previous links a rematch seat to the old one.
  for (const column of ["account", "account_name", "previous"]) {
    if (!playerColumns.some(c => c.name === column)) db.exec(`ALTER TABLE room_players ADD COLUMN ${column} TEXT`);
  }
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS room_players_previous ON room_players(code, previous)");
  db.exec(`CREATE TABLE IF NOT EXISTS solo_questions (
    id TEXT PRIMARY KEY, category TEXT NOT NULL, text TEXT NOT NULL,
    options TEXT NOT NULL, answerIndex INTEGER NOT NULL
  )`);
  // Timed matches, shared decks and collections.
  const addColumns = (table: string, columns: Record<string, string>) => {
    const have = db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
    for (const [name, type] of Object.entries(columns)) {
      if (!have.includes(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
    }
  };
  addColumns("rooms", { duration: "INTEGER NOT NULL DEFAULT 0", settings: "TEXT NOT NULL DEFAULT '{}'" });
  addColumns("room_players", { score: "INTEGER NOT NULL DEFAULT 0", state: "TEXT", avatar: "TEXT" });
  // question is set for timed matches, where one question can be answered many times.
  addColumns("room_answers", { question: "INTEGER" });
  addColumns("quizzes", { visibility: "TEXT NOT NULL DEFAULT 'private'", folder: "TEXT NOT NULL DEFAULT ''",
    author: "TEXT NOT NULL DEFAULT ''", hidden: "INTEGER NOT NULL DEFAULT 0" });
  db.exec(`CREATE TABLE IF NOT EXISTS favorites (
      owner TEXT NOT NULL, quiz_id TEXT NOT NULL, PRIMARY KEY(owner, quiz_id));
    CREATE TABLE IF NOT EXISTS content_reports (
      id TEXT PRIMARY KEY, quiz_id TEXT NOT NULL, reporter TEXT NOT NULL, reason TEXT NOT NULL,
      created_at INTEGER NOT NULL, UNIQUE(quiz_id, reporter));
    CREATE TABLE IF NOT EXISTS media (
      id TEXT PRIMARY KEY, owner TEXT NOT NULL, type TEXT NOT NULL, data BLOB NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS wallets (
      account TEXT PRIMARY KEY, tokens INTEGER NOT NULL DEFAULT 0, avatar TEXT, title TEXT, banner TEXT,
      day TEXT NOT NULL DEFAULT '', earned INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS inventory (
      account TEXT NOT NULL, item TEXT NOT NULL, count INTEGER NOT NULL, PRIMARY KEY(account, item))`);
  seedStarterDecks(db);
  connection = db;
  return db;
}
