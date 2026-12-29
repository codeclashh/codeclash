import type { Ctx, Mode } from "../types";

const columns = (n: number, label: string) => Array.from({ length: n }, (_, i) => ({ id: String(i), label: label + " " + (i + 1) }));

// Pebble Mine and Egg Hunt: a hidden field of finds, with numbers that hint at the good ones.
export interface FieldSkin { id: string; name: string; unit: string; about: string; prize: string; face: string; trap: string; group: Mode["group"] }
const SIZE = 5;
const near = (a: number, b: number) => Math.abs(a % SIZE - b % SIZE) <= 1 && Math.abs(Math.floor(a / SIZE) - Math.floor(b / SIZE)) <= 1;
function lay(ctx: Ctx) {
  const cells = Array<number>(SIZE * SIZE).fill(0);
  for (const value of [2, 2, 2, 2, 2, 2, -1, -1, -1]) {
    let at = ctx.int(0, cells.length - 1);
    while (cells[at]) at = (at + 1) % cells.length;
    cells[at] = value;
  }
  ctx.data.cells = cells;
  ctx.data.open = [];
}
export function hiddenField(skin: FieldSkin): Mode {
  return {
    id: skin.id, name: skin.name, unit: skin.unit, group: skin.group, about: skin.about,
    init(ctx) { lay(ctx); ctx.data.found = 0; },
    correct(ctx) {
      ctx.offer({ prompt: "Pick a square.", cols: SIZE, options: ctx.data.cells.map((_: number, i: number) =>
        ({ id: String(i), label: "Square " + (i + 1), cell: i, disabled: ctx.data.open.includes(i) })) });
    },
    choose(ctx, option) {
      const at = Number(option);
      ctx.data.open.push(at);
      const value = ctx.data.cells[at];
      if (value > 0) { ctx.data.found++; const n = ctx.int(3, 8) * 5; ctx.gain(n); ctx.say("A " + skin.prize + "! +" + n); }
      else if (value < 0) { ctx.gain(-15); ctx.say("A " + skin.trap + "! −15"); }
      else { ctx.gain(3); ctx.say("Nothing here. +3 for digging."); }
      if (ctx.data.cells.every((v: number, i: number) => v <= 0 || ctx.data.open.includes(i))) { lay(ctx); ctx.say("Field cleared! A fresh one appears."); }
    },
    view: data => ({ cols: SIZE, cells: data.cells.map((value: number, i: number) => {
      if (!data.open.includes(i)) return { face: "", label: "Unopened", tone: "dim" as const };
      if (value > 0) return { face: skin.face, label: skin.prize, tone: "gold" as const };
      if (value < 0) return { face: "✕", label: skin.trap, tone: "bad" as const };
      const count = data.cells.filter((v: number, j: number) => v > 0 && near(i, j)).length;
      return { face: String(count), label: count + " " + skin.prize + "s nearby" };
    }) }),
    stats: data => [{ label: skin.prize[0].toUpperCase() + skin.prize.slice(1) + "s found", value: data.found }],
  };
}

const COLORS = ["●", "▲", "■", "★"];
const POP = 5;
export const capsulePop: Mode = {
  id: "pop", name: "Capsule Pop", unit: "point", group: "Puzzle and aim",
  about: "Pop groups of matching capsules. Bigger groups are worth far more.",
  init(ctx) { ctx.data.grid = Array.from({ length: POP * POP }, () => ctx.int(0, 3)); },
  correct(ctx) {
    ctx.offer({ prompt: "Pop a capsule. Touching twins go with it.", cols: POP, options: ctx.data.grid.map((c: number, i: number) =>
      ({ id: String(i), label: ["Circle", "Triangle", "Square", "Star"][c] + " " + (i + 1), cell: i })) });
  },
  choose(ctx, option) {
    const grid: number[] = ctx.data.grid;
    const start = Number(option), color = grid[start];
    const group = new Set([start]);
    for (const i of group) {
      for (const j of [i - POP, i + POP, i % POP ? i - 1 : -1, i % POP < POP - 1 ? i + 1 : -1]) {
        if (j >= 0 && j < grid.length && grid[j] === color) group.add(j);
      }
    }
    // Capsules above fall into the gaps and new ones drop from the top.
    for (let x = 0; x < POP; x++) {
      const kept = [];
      for (let y = 0; y < POP; y++) if (!group.has(y * POP + x)) kept.push(grid[y * POP + x]);
      while (kept.length < POP) kept.unshift(ctx.int(0, 3));
      kept.forEach((c, y) => { grid[y * POP + x] = c; });
    }
    const points = group.size * group.size * 5;
    ctx.gain(points);
    ctx.say("Popped " + group.size + "! +" + points);
  },
  view: data => ({ cols: POP, cells: data.grid.map((c: number) => ({ face: COLORS[c], label: ["Circle", "Triangle", "Square", "Star"][c] })) }),
};

const WIDE = 5, TALL = 5;
export const brickBurst: Mode = {
  id: "bricks", name: "Brick Burst", unit: "point", group: "Puzzle and aim",
  about: "Launch your ball up a column and smash bricks before the wall reaches you.",
  init(ctx) {
    ctx.data.wall = Array.from({ length: WIDE * TALL }, (_, i) => i < WIDE * 2 ? ctx.int(1, 3) : 0);
    ctx.data.power = 2; ctx.data.shots = 0;
  },
  correct(ctx) { ctx.offer({ prompt: "Launch up which column?", cols: WIDE, options: columns(WIDE, "Column") }); },
  choose(ctx, option) {
    const wall: number[] = ctx.data.wall;
    const x = Number(option);
    let power = ctx.data.power, broken = 0;
    for (let y = TALL - 1; y >= 0 && power > 0; y--) {
      const i = y * WIDE + x;
      const hit = Math.min(power, wall[i]);
      wall[i] -= hit; power -= hit;
      if (hit && !wall[i]) broken++;
    }
    ctx.gain(broken * 20 + 2);
    ctx.say(broken ? "Smashed " + broken + "!" : "Chipped it.");
    if (++ctx.data.shots % 8 === 0) ctx.data.power++;
    // Every third shot the wall drops a row. Bricks that fall off the bottom cost you.
    if (ctx.data.shots % 3 === 0) {
      const landed = wall.splice(-WIDE).some(Boolean);
      wall.unshift(...Array.from({ length: WIDE }, () => ctx.int(1, 3)));
      if (landed) { ctx.gain(-50); ctx.say("The wall reached you! −50"); }
    }
  },
  view: data => ({ cols: WIDE, cells: data.wall.map((hp: number) =>
    hp ? { face: String(hp), label: "Brick with " + hp + " strength", tone: hp > 2 ? "bad" as const : "gold" as const }
      : { face: "", label: "Empty", tone: "dim" as const }) }),
  stats: data => [{ label: "Ball power", value: data.power }],
};

export const harborPool: Mode = {
  id: "pool", name: "Harbor Pool", unit: "doubloon", group: "Puzzle and aim",
  about: "Flick your striker down a lane and pocket the coins. Gold coins are worth five.",
  init(ctx) { ctx.data.lanes = Array.from({ length: 4 }, () => Array.from({ length: ctx.int(1, 4) }, () => ctx.random() < 0.15 ? 5 : 1)); },
  correct(ctx) {
    ctx.offer({ prompt: "Choose a lane to strike.", cols: 4, options: columns(4, "Lane") });
  },
  choose(ctx, option) {
    const lane: number[] = ctx.data.lanes[Number(option)];
    const reach = ctx.int(1, 4);
    const sunk = lane.splice(0, reach).reduce((sum, c) => sum + c, 0);
    // Too hard a flick sinks the striker.
    if (reach === 4 && ctx.random() < 0.3) { ctx.gain(-2); ctx.say("Striker sunk! −2"); }
    else { ctx.gain(sunk * 10); ctx.say(sunk ? "Pocketed " + sunk * 10 + "!" : "Empty lane."); }
    for (const l of ctx.data.lanes) if (ctx.random() < 0.4 && l.length < 4) l.push(ctx.random() < 0.15 ? 5 : 1);
  },
  stats: data => data.lanes.map((l: number[], i: number) => ({ label: "Lane " + (i + 1), value: l.map(c => c > 1 ? "★" : "●").join(" ") || "empty" })),
};

export const puzzle: Mode[] = [
  hiddenField({ id: "mine", name: "Pebble Mine", unit: "ore", prize: "gem", face: "◆", trap: "cave-in", group: "Puzzle and aim",
    about: "Dig for gems. The numbers tell you how many are hiding nearby." }),
  capsulePop, brickBurst, harborPool,
];
