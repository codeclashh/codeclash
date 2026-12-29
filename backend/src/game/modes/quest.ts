import type { Ctx, Mode, Option } from "../types";

export const deepCast: Mode = {
  id: "cast", name: "Deep Cast", unit: "kilo", group: "Puzzle and aim",
  about: "Cast into shallows, reef or deep water. Deeper is riskier and far heavier.",
  init(ctx) { ctx.data.lure = 1; ctx.data.caught = 0; ctx.data.best = "nothing yet"; ctx.data.bestKg = 0; },
  correct(ctx) {
    ctx.offer({ prompt: "Where will you cast?", options: [
      { id: "shallow", label: "Shallows", hint: "Almost always bites" },
      { id: "reef", label: "Reef", hint: "Bigger fish, some misses" },
      { id: "deep", label: "Deep water", hint: "Giants, often nothing" },
    ] });
  },
  choose(ctx, option) {
    const [chance, min, max, names] = option === "shallow" ? [0.95, 1, 4, ["minnow", "perch", "sardine"]] as const
      : option === "reef" ? [0.7, 4, 12, ["snapper", "parrotfish", "grouper"]] as const
      : [0.4, 12, 40, ["tuna", "swordfish", "oarfish"]] as const;
    if (ctx.random() > chance) {
      if (ctx.rivals.length && ctx.random() < 0.3) {
        const rival = ctx.one(ctx.rivals);
        if (ctx.distract(rival, "fog")) ctx.tell(rival, "Seaweed from " + ctx.me.name + "’s line splashed your screen.");
      }
      return ctx.say("It got away.");
    }
    const kg = ctx.int(min, max) * ctx.data.lure;
    const fish = ctx.one(names);
    ctx.gain(kg);
    if (++ctx.data.caught % 5 === 0) ctx.data.lure++;
    if (kg > ctx.data.bestKg) { ctx.data.bestKg = kg; ctx.data.best = fish + ", " + kg + " kg"; }
    ctx.say("You caught a " + fish + ": " + kg + " kg!");
  },
  stats: data => [{ label: "Lure", value: "Level " + data.lure }, { label: "Catches", value: data.caught }, { label: "Biggest", value: data.best }],
};

export const digCamp: Mode = {
  id: "dig", name: "Dig Camp", unit: "fossil", group: "Head to head",
  about: "Unearth fossils. You may plant a fake to double them, but any rival can call your bluff.",
  init(ctx) { ctx.data.faking = false; },
  correct(ctx) {
    ctx.offer({ prompt: "Dig, fake or investigate?", options: [
      { id: "ridge", label: "Dig the ridge", hint: "+2 to 5" },
      { id: "canyon", label: "Dig the canyon", hint: "+0 to 10" },
      { id: "fake", label: "Plant a fake", hint: "Double your digs until caught", disabled: ctx.data.faking },
      ...(ctx.rivals.length ? [{ id: "check", label: "Investigate", hint: "Catch a faker, take half", target: true }] : []),
    ] });
  },
  choose(ctx, option, target) {
    if (option === "fake") { ctx.data.faking = true; return ctx.say("Keep a straight face."); }
    if (option === "check") {
      if (!target!.state.data.faking) return ctx.say(target!.name + " is digging honestly.");
      // A shield turns the investigator away before anything is found out.
      if (target!.state.shields && !ctx.attack(target!)) return ctx.say(target!.name + "’s shield blocked you.");
      target!.state.data.faking = false;
      const taken = ctx.steal(target!, Math.ceil(target!.score / 2));
      return ctx.say("Caught " + target!.name + " faking! You took " + taken + ".");
    }
    const n = (option === "ridge" ? ctx.int(2, 5) : ctx.int(0, 10)) * (ctx.data.faking ? 2 : 1);
    ctx.gain(n);
    ctx.say(n ? "Unearthed " + n + "." : "Just rocks.");
  },
  stats: data => [{ label: "Your digs", value: data.faking ? "Faked ×2" : "Honest" }],
};

export const nightWatch: Mode = {
  id: "watch", name: "Night Watch", unit: "point", group: "Puzzle and aim",
  about: "Level up your watchkeeper and hold off wave after wave of creatures.",
  init(ctx) { ctx.data.hp = 20; ctx.data.attack = 4; ctx.data.armor = 0; ctx.data.wave = 1; },
  correct(ctx) {
    ctx.offer({ prompt: "Wave " + ctx.data.wave + " is coming. Prepare.", options: [
      { id: "blade", label: "Sharpen", hint: "+2 attack" },
      { id: "armor", label: "Armor", hint: "+1 armor" },
      { id: "rest", label: "Rest", hint: "+8 health" },
    ] });
  },
  choose(ctx, option) {
    const d = ctx.data;
    if (option === "blade") d.attack += 2; else if (option === "armor") d.armor++; else d.hp = Math.min(30, d.hp + 8);
    const creature = ctx.one(["slime", "moth", "gloom", "root beast"]);
    const rounds = Math.ceil((5 + d.wave * 2) / d.attack);
    const hurt = Math.max(0, rounds * (1 + Math.floor(d.wave / 2)) - d.armor);
    d.hp -= hurt;
    if (d.hp <= 0) {
      const reached = d.wave;
      d.hp = 20; d.attack = 4; d.armor = 0; d.wave = 1;
      return ctx.say("The " + creature + " got you on wave " + reached + ". Back to wave 1.");
    }
    ctx.gain(d.wave * 10);
    ctx.say("You beat the " + creature + " (−" + hurt + " health). +" + d.wave * 10);
    d.wave++;
  },
  stats: data => [{ label: "Health", value: data.hp }, { label: "Attack", value: data.attack }, { label: "Armor", value: data.armor }, { label: "Wave", value: data.wave }],
};

// Both tower games: towers hit creatures on the path squares they can reach.
interface Tower { kind: "bow" | "cannon"; level: number }
function defense(spec: { id: string; name: string; about: string; cols: number; rows: number; path: number[] }): Mode {
  const { cols, rows, path } = spec;
  const spots = Array.from({ length: cols * rows }, (_, i) => i).filter(i => !path.includes(i));
  const reach = (spot: number, range: number) => path.filter(p =>
    Math.abs(p % cols - spot % cols) <= range && Math.abs(Math.floor(p / cols) - Math.floor(spot / cols)) <= range).length;
  const power = (towers: Record<string, Tower>) => Object.entries(towers).reduce((sum, [spot, t]) =>
    sum + reach(Number(spot), t.kind === "bow" ? 2 : 1) * (t.kind === "bow" ? 1 : 3) * t.level, 0);
  const reset = (ctx: Ctx) => { ctx.data.towers = {}; ctx.data.coins = 0; ctx.data.wave = 1; ctx.data.lives = 3; };
  return {
    id: spec.id, name: spec.name, unit: "point", group: "Puzzle and aim", about: spec.about,
    init: reset,
    correct(ctx) {
      ctx.data.coins += 40;
      ctx.offer({ prompt: "You have " + ctx.data.coins + " coins. Bows cost 40, cannons 80, upgrades 60.", cols, options:
        [...Array.from({ length: cols * rows }, (_, i): Option => {
          const tower: Tower | undefined = ctx.data.towers[i];
          const road = path.includes(i);
          return road ? { id: "road" + i, label: "Path", cell: i, disabled: true }
            : tower ? { id: "up:" + i, label: "Upgrade " + tower.kind + " on square " + (i + 1), cell: i, disabled: ctx.data.coins < 60 }
            : { id: "bow:" + i, label: "Build a bow on square " + (i + 1), cell: i, disabled: ctx.data.coins < 40 };
        }),
        { id: "cannon", label: "Build a cannon on the best spot", disabled: ctx.data.coins < 80 || spots.every(spot => ctx.data.towers[spot]) },
        { id: "wait", label: "Save coins" },
        ] });
    },
    choose(ctx, option) {
      const d = ctx.data;
      const [verb, at] = option.split(":");
      if (verb === "bow") { d.towers[at] = { kind: "bow", level: 1 }; d.coins -= 40; }
      else if (verb === "up") { d.towers[at].level++; d.coins -= 60; }
      else if (verb === "cannon") {
        const best = spots.filter(s => !d.towers[s]).sort((a, b) => reach(b, 1) - reach(a, 1))[0];
        d.towers[best] = { kind: "cannon", level: 1 }; d.coins -= 80;
      }
      const strength = 4 + d.wave * 3;
      if (power(d.towers) >= strength) {
        ctx.gain(d.wave * 10);
        ctx.say("Wave " + d.wave + " stopped. +" + d.wave * 10);
        d.wave++;
      } else if (--d.lives) ctx.say("Some slipped through! Lives left: " + d.lives);
      else { const reached = d.wave; reset(ctx); ctx.say("Overrun on wave " + reached + ". Rebuild."); }
    },
    view: data => ({ cols, cells: Array.from({ length: cols * rows }, (_, i) => {
      const tower: Tower | undefined = data.towers[i];
      if (path.includes(i)) return { face: "·", label: "Path", tone: "bad" as const };
      return tower ? { face: (tower.kind === "bow" ? "↟" : "●") + tower.level, label: tower.kind + " level " + tower.level, tone: "gold" as const }
        : { face: "", label: "Open ground", tone: "dim" as const };
    }) }),
    stats: data => [{ label: "Wave", value: data.wave }, { label: "Lives", value: data.lives }, { label: "Coins", value: data.coins },
      { label: "Defense", value: power(data.towers) + " / " + (4 + data.wave * 3) }],
  };
}
export const towerLine = defense({ id: "towers", name: "Tower Line",
  about: "Build towers beside a straight road and stop each wave of intruders.",
  cols: 5, rows: 3, path: [5, 6, 7, 8, 9] });
export const towerMaze = defense({ id: "maze", name: "Tower Maze",
  about: "The road winds, so placement matters. Find the corners your towers can cover.",
  cols: 5, rows: 5, path: [0, 1, 2, 7, 12, 11, 10, 15, 20, 21, 22, 23, 24] });

const PLANETS = ["Vela", "Orin", "Tasker", "Mira", "Quill", "Brume", "Ketter", "Sol Minor"];
const sector = (ctx: Ctx) => [0, 1, 2].map(i => ({ name: PLANETS[(ctx.int(0, 7) + i * 3) % 8], danger: i }));
export const cometRun: Mode = {
  id: "comet", name: "Comet Run", unit: "stardust", group: "Puzzle and aim",
  about: "Hop between planets, gather stardust and fight off raiders with a ship you upgrade.",
  init(ctx) { ctx.data.ship = 1; ctx.data.hull = 3; ctx.data.stops = sector(ctx); },
  correct(ctx) {
    ctx.offer({ prompt: "Set a course.", options: [
      ...ctx.data.stops.map((s: { name: string; danger: number }, i: number) =>
        ({ id: "go:" + i, label: s.name, hint: ["Quiet", "Contested", "Raider territory"][s.danger] })),
      { id: "refit", label: "Refit ship", hint: "Stronger guns, repaired hull" },
    ] });
  },
  choose(ctx, option) {
    const d = ctx.data;
    if (option === "refit") { d.ship++; d.hull = 3; return ctx.say("Refitted."); }
    const danger = d.stops[Number(option.slice(3))].danger;
    d.stops = sector(ctx);
    if (ctx.random() < danger * 0.35 && ctx.int(1, d.ship + 3) <= danger * 2) {
      if (--d.hull) return ctx.say("Raiders hit your hull! " + d.hull + " left.");
      d.hull = 3; d.ship = 1; ctx.gain(-Math.floor(ctx.me.score / 5));
      return ctx.say("Ship wrecked! You were towed home.");
    }
    const found = ctx.int(2, 6) * (danger + 1) * 5;
    ctx.gain(found);
    ctx.say("Gathered " + found + " stardust.");
  },
  stats: data => [{ label: "Ship", value: "Mk " + data.ship }, { label: "Hull", value: data.hull }],
};

// Plain practice: no game, no clock pressure.
export const study: Mode = {
  id: "study", name: "Study", unit: "answer", group: "Practice", untimed: true,
  about: "Just the questions, repeating until time is up. No 15-second limit.",
  correct(ctx) { ctx.gain(1); ctx.say("Correct"); },
  stats: (_, me) => [{ label: "Answered", value: me.state.n }, { label: "Right", value: me.state.correct }],
};

export const quest: Mode[] = [deepCast, digCamp, nightWatch, towerLine, towerMaze, cometRun, study];
