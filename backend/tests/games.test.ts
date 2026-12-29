import request from "supertest";
import { afterEach, expect, it, vi } from "vitest";
import { bearer } from "./helpers";
import { app } from "../src/app";
import { deal } from "../src/game/engine";
import { MODES } from "../src/game/modes";

const api = request(app);
// Signed afresh each time, because the tests move the clock past a token's life.
const owner = () => bearer("user");
const questions = ["One?", "Two?", "Three?"].map((text, i) => ({ text, options: ["a" + i, "b" + i, "c" + i, "d" + i], answerIndex: i }));
afterEach(() => vi.useRealTimers());

async function publish() {
  return (await api.post("/api/quizzes").set("Authorization", owner()).send({ title: "Games", status: "published", questions }).expect(201)).body.id;
}
async function lobby(game: string, names: string[], extra: object = {}) {
  const quizId = await publish();
  const { code } = (await api.post("/api/rooms").set("Authorization", owner()).send({ quizId, game, minutes: 5, ...extra }).expect(201)).body;
  const tokens: string[] = [];
  for (const nickname of names) tokens.push((await api.post(`/api/rooms/${code}/join`).send({ nickname }).expect(201)).body.token);
  return { code, tokens };
}
const see = async (code: string, token: string) =>
  (await api.get(`/api/rooms/${code}/player`).set("X-Player-Token", token).expect(200)).body;
const post = (code: string, token: string, path: string, body: object) =>
  api.post(`/api/rooms/${code}/${path}`).set("X-Player-Token", token).send(body);
const host = (code: string, round: number) => api.post(`/api/rooms/${code}/advance`).set("Authorization", owner()).send({ round });
// The right button for whatever is on screen, found by the choice's text.
const rightChoice = (view: any) => {
  const q = questions.find(q => q.text === view.arcade.turn.question.text)!;
  return view.arcade.turn.question.options.indexOf(q.options[q.answerIndex]);
};
const later = (ms: number) => vi.setSystemTime(Date.now() + ms);

it("repeats the questions with reshuffled choices, never twice in a row", () => {
  const seen: string[] = [];
  let moved = false;
  for (let n = 0; n < 30; n++) {
    const q = deal("player-1", n, questions);
    expect([...q.options].sort()).toEqual([...questions[q.index].options].sort());
    expect(q.options[q.answerIndex]).toBe(questions[q.index].options[questions[q.index].answerIndex]);
    if (q.lap) moved ||= q.options.join() !== questions[q.index].options.join();
    else { expect(q.index).toBe(n); expect(q.options).toEqual(questions[n].options); }
    expect(q.text).not.toBe(seen.at(-1));
    seen.push(q.text);
    expect(deal("player-1", n, questions)).toEqual(q);
  }
  expect(moved).toBe(true);
});

it("runs a timed match past the last question until the clock stops", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const { code, tokens: [sam] } = await lobby("sprint", ["Sam"], { powerups: false });
  await host(code, -1).expect(200);
  for (let n = 0; n < 7; n++) {
    later(2500);
    const view = await see(code, sam);
    expect(view.arcade.turn.n).toBe(n);
    const answered = await post(code, sam, "answer", { round: n, choice: rightChoice(view) }).expect(200);
    expect(answered.body.arcade.turn.reveal.correct).toBe(true);
    await post(code, sam, "answer", { round: n, choice: 0 }).expect(409);
  }
  const before = await see(code, sam);
  expect(before.players[0].answered).toBe(7);
  expect(before.round).toBe(0);
  later(300_000);
  await post(code, sam, "answer", { round: 7, choice: 0 }).expect(409);
  const after = await see(code, sam);
  expect(after.round).toBe(after.total);
  const report = (await api.get(`/api/rooms/${code}/report`).set("Authorization", owner()).expect(200)).body;
  const attempts = report.questions.map((q: { attempts: number }) => q.attempts);
  expect(attempts.reduce((a: number, b: number) => a + b)).toBeGreaterThanOrEqual(7);
  expect(Math.min(...attempts)).toBeGreaterThanOrEqual(2);
  await host(code, 0).expect(409);
});

it("closes a question after fifteen seconds and lets the host end early", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const { code, tokens: [sam] } = await lobby("sprint", ["Sam"]);
  await host(code, -1).expect(200);
  later(16_000);
  const view = await see(code, sam);
  expect(view.arcade.turn).toMatchObject({ n: 1, message: "Out of time." });
  expect(view.arcade.turn.reveal.picked).toBeNull();
  expect((await host(code, 0).expect(200)).body.round).toBe(3);
});

it("freezes a rival, blocks with a shield and stops you acting while a move is open", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const { code, tokens: [sam, ana] } = await lobby("sprint", ["Sam", "Ana"]);
  await host(code, -1).expect(200);
  let view;
  for (let n = 0; n < 3; n++) {
    later(2500);
    view = await see(code, sam);
    view = (await post(code, sam, "answer", { round: n, choice: rightChoice(view) }).expect(200)).body;
  }
  expect(view.arcade.turn.pick.options.map((o: { id: string }) => o.id)).toEqual(["freeze", "steal", "shield"]);
  await post(code, sam, "answer", { round: 3, choice: 0 }).expect(409);
  await post(code, sam, "pick", { round: 3, option: "freeze" }).expect(409);
  await post(code, sam, "pick", { round: 3, option: "freeze", target: view.playerId }).expect(409);
  const rival = view.arcade.turn.rivals[0];
  await post(code, sam, "pick", { round: 3, option: "freeze", target: rival.id }).expect(200);
  const frozen = await see(code, ana);
  expect(frozen.arcade.turn.frozenMs).toBeGreaterThan(0);
  expect(frozen.arcade.turn.question).toBeNull();
  await post(code, ana, "answer", { round: 0, choice: 0 }).expect(409);
  later(8000);
  expect((await see(code, ana)).arcade.turn.question).not.toBeNull();
});

it("keeps every game playable through many turns", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  for (const mode of MODES) {
    const { code, tokens } = await lobby(mode.id, ["Ana", "Ben"], { teams: true, minutes: 60 });
    await host(code, -1).expect(200);
    for (let step = 0; step < 40; step++) {
      later(9000);
      const token = tokens[step % 2];
      let view = await see(code, token);
      expect(view.arcade.id).toBe(mode.id);
      // Finish any move left open, sometimes several in a row.
      for (let guard = 0; view.arcade.turn.pick; guard++) {
        expect(guard, mode.id).toBeLessThan(5);
        const open = view.arcade.turn.pick.options.filter((o: any) => !o.disabled && (!o.target || view.arcade.turn.rivals.length));
        // Ana leans towards attacking, so attacks land. Ben picks freely, so the other ways to score get used too.
        const attacks = open.filter((o: any) => o.target);
        const pool = step % 2 === 0 && attacks.length && Math.random() < 0.7 ? attacks : open;
        const option = pool[Math.floor(Math.random() * pool.length)];
        expect(option, mode.id + " must always offer a move").toBeTruthy();
        view = (await post(code, token, "pick", { round: view.arcade.turn.n, option: option.id, target: view.arcade.turn.rivals[0]?.id }).expect(200)).body;
      }
      later(3000);
      view = await see(code, token);
      if (view.arcade.turn.pick || !view.arcade.turn.question) continue;
      const choice = Math.random() < 0.8 ? rightChoice(view) : (rightChoice(view) + 1) % 4;
      await post(code, token, "answer", { round: view.arcade.turn.n, choice }).expect(200);
    }
    const final = (await host(code, 0).expect(200)).body;
    for (const player of final.players) {
      expect(Number.isInteger(player.score), mode.id).toBe(true);
      expect(player.score, mode.id).toBeGreaterThanOrEqual(0);
    }
    expect(final.players.some((p: { score: number }) => p.score > 0), mode.id + " scores points").toBe(true);
  }
}, 200_000);

it("runs solo games and timed homework on each player's own clock", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const quizId = await publish();
  const solo = (await api.post("/api/rooms/solo").set("Authorization", owner()).send({ quizId, game: "vault", minutes: 1 }).expect(201)).body;
  expect((await see(solo.code, solo.token)).arcade.turn.question.text).toBe("One?");
  const { code } = (await api.post("/api/rooms/practice").set("Authorization", owner())
    .send({ quizId, game: "rally", minutes: 2, days: 3 }).expect(201)).body;
  const start = () => api.post(`/api/rooms/practice/${code}/start`).send({ nickname: "Lee" });
  const first = (await start().expect(201)).body;
  expect(first.game).toBe(true);
  later(130_000);
  const done = await see(code, first.token);
  expect(done.round).toBe(done.total);
  const second = (await start().expect(201)).body.token;
  expect((await see(code, second)).arcade.turn.question).not.toBeNull();
  await api.get(`/api/rooms/${code}/report`).set("Authorization", owner()).expect(200);
  await api.get(`/api/rooms/${solo.code}/report`).set("Authorization", owner()).expect(404);
  later(4 * 86_400_000);
  await start().expect(409);
});
