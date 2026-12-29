import type { Ctx, Mode, Option } from "../types";

interface Ware { id: string; label: string; cost: number; rate: number }
// Shared by the games where money or honey keeps arriving: buy producers, then let them work.
function producers(spec: { id: string; name: string; unit: string; about: string; wares: Ware[];
  work: { label: string; hint: string; min: number; max: number }; mishap?: string }): Mode {
  const rate = (data: Record<string, any>) => spec.wares.reduce((sum, w) => sum + w.rate * (data.owned[w.id] || 0), 0);
  const price = (data: Record<string, any>, w: Ware) => Math.round(w.cost * 1.5 ** (data.owned[w.id] || 0));
  return {
    id: spec.id, name: spec.name, unit: spec.unit, about: spec.about, group: "Build and grow",
    init(ctx) { ctx.data.purse = 0; ctx.data.owned = {}; ctx.data.spare = 0; },
    tick(ctx, seconds) {
      ctx.data.spare += rate(ctx.data) * seconds;
      const whole = Math.floor(ctx.data.spare);
      ctx.data.spare -= whole;
      ctx.data.purse += whole;
      ctx.gain(whole);
    },
    correct(ctx) {
      ctx.offer({ prompt: "Spend your turn.", options: [
        { id: "work", label: spec.work.label, hint: spec.work.hint },
        ...spec.wares.map((w): Option => ({ id: w.id, label: w.label, disabled: ctx.data.purse < price(ctx.data, w),
          hint: "Costs " + price(ctx.data, w) + ", earns " + w.rate + " a second" })),
      ] });
    },
    wrong(ctx) {
      if (!spec.mishap || !ctx.data.purse) return;
      const lost = Math.ceil(ctx.data.purse / 10);
      ctx.data.purse -= lost;
      ctx.say(spec.mishap + " You lost " + lost + " from your stores.");
    },
    choose(ctx, option) {
      if (option === "work") {
        const n = ctx.int(spec.work.min, spec.work.max);
        ctx.data.purse += n; ctx.gain(n); return ctx.say("+" + n + " " + spec.unit);
      }
      const ware = spec.wares.find(w => w.id === option)!;
      ctx.data.purse -= price(ctx.data, ware);
      ctx.data.owned[ware.id] = (ctx.data.owned[ware.id] || 0) + 1;
      ctx.say("Bought: " + ware.label);
    },
    stats: data => [{ label: "In store", value: data.purse }, { label: "Per second", value: rate(data) },
      ...spec.wares.filter(w => data.owned[w.id]).map(w => ({ label: w.label, value: "×" + data.owned[w.id] }))],
  };
}

export const gadgetWorks = producers({
  id: "works", name: "Gadget Works", unit: "coin",
  about: "Earn coins with answers, buy machines and watch your factory pay you.",
  work: { label: "Hand-build", hint: "+30 to 50 now", min: 30, max: 50 },
  wares: [{ id: "press", label: "Spring press", cost: 60, rate: 2 }, { id: "belt", label: "Conveyor", cost: 200, rate: 8 },
    { id: "robot", label: "Robot arm", cost: 600, rate: 30 }],
});
export const honeyHive = producers({
  id: "hive", name: "Honey Hive", unit: "drop",
  about: "Hire bees and grow flowers for honey. A wrong answer lets the bear in.",
  work: { label: "Harvest", hint: "+25 to 45 now", min: 25, max: 45 },
  wares: [{ id: "worker", label: "Worker bee", cost: 50, rate: 2 }, { id: "garden", label: "Flower bed", cost: 180, rate: 7 },
    { id: "queen", label: "Queen’s court", cost: 550, rate: 28 }],
  mishap: "The bear raided your hive!",
});

const DISHES = [{ id: "soup", label: "Soup", price: 15 }, { id: "noodles", label: "Noodles", price: 25 },
  { id: "cake", label: "Cake", price: 40 }];
export const nightDiner: Mode = {
  id: "diner", name: "Night Diner", unit: "tip", group: "Build and grow",
  about: "Cook dishes, serve hungry customers and upgrade your kitchen for bigger tips.",
  init(ctx) { ctx.data.stock = { soup: 2, noodles: 0, cake: 0 }; ctx.data.level = 1; ctx.data.order = "soup"; },
  correct(ctx) {
    const cost = 80 * ctx.data.level;
    const want = DISHES.find(d => d.id === ctx.data.order)!;
    ctx.offer({ prompt: "A customer wants " + want.label.toLowerCase() + ".", options: [
      { id: "serve", label: "Serve " + want.label.toLowerCase(), disabled: !ctx.data.stock[want.id],
        hint: "Earns " + want.price * ctx.data.level },
      ...DISHES.map(d => ({ id: "cook:" + d.id, label: "Cook " + d.label.toLowerCase(), hint: "Adds 3 portions" })),
      { id: "upgrade", label: "Upgrade kitchen", disabled: ctx.me.score < cost, hint: "Costs " + cost + " tips" },
    ] });
  },
  choose(ctx, option) {
    if (option === "upgrade") { ctx.gain(-80 * ctx.data.level); ctx.data.level++; return ctx.say("Kitchen level " + ctx.data.level); }
    if (option.startsWith("cook:")) { ctx.data.stock[option.slice(5)] += 3; return ctx.say("Fresh batch ready."); }
    const want = DISHES.find(d => d.id === ctx.data.order)!;
    ctx.data.stock[want.id]--;
    ctx.gain(want.price * ctx.data.level);
    ctx.say("Served! +" + want.price * ctx.data.level);
    ctx.data.order = ctx.one(DISHES).id;
  },
  stats: data => [...DISHES.map(d => ({ label: d.label, value: data.stock[d.id] })), { label: "Kitchen", value: "Level " + data.level }],
};

type Change = { gold?: number; food?: number; people?: number; cheer?: number };
const PETITIONS: { ask: string; yes: Change; no: Change }[] = [
  { ask: "A merchant offers grain for gold.", yes: { gold: -3, food: 4 }, no: { food: -1 } },
  { ask: "Farmers ask for new ploughs.", yes: { gold: -2, food: 3, cheer: 1 }, no: { cheer: -2 } },
  { ask: "The jester wants a festival.", yes: { gold: -2, food: -2, cheer: 4 }, no: { cheer: -1 } },
  { ask: "Travellers ask to settle here.", yes: { people: 3, food: -2 }, no: { cheer: -1 } },
  { ask: "The treasurer proposes a new tax.", yes: { gold: 4, cheer: -3 }, no: { gold: -1 } },
  { ask: "A dragon asks for a snack.", yes: { food: -4, gold: 4 }, no: { people: -2 } },
  { ask: "Builders want to raise a wall.", yes: { gold: -3, people: 2, cheer: 1 }, no: { people: -1 } },
  { ask: "A knight offers to hunt for the pantry.", yes: { food: 3, people: -1 }, no: { cheer: -1 } },
  { ask: "The wizard sells a rain spell.", yes: { gold: -3, food: 5 }, no: { food: -2 } },
  { ask: "Miners found a risky seam.", yes: { gold: 5, people: -2 }, no: { gold: -1 } },
];
const RESOURCES = ["gold", "food", "people", "cheer"] as const;
const crown = (ctx: Ctx) => { for (const r of RESOURCES) ctx.data[r] = 10; ctx.data.days = 0; ctx.data.petition = ctx.int(0, PETITIONS.length - 1); };
export const councilChamber: Mode = {
  id: "kingdom", name: "Council Chamber", unit: "crown", group: "Build and grow",
  about: "Rule a small kingdom. Each decision shifts gold, food, people and cheer. Keep all four above zero.",
  init: crown,
  correct(ctx) {
    ctx.offer({ prompt: PETITIONS[ctx.data.petition].ask, options: [{ id: "yes", label: "Agree" }, { id: "no", label: "Refuse" }] });
  },
  choose(ctx, option) {
    const change = PETITIONS[ctx.data.petition][option as "yes" | "no"];
    for (const r of RESOURCES) ctx.data[r] = Math.min(20, ctx.data[r] + (change[r] || 0));
    ctx.data.days++;
    const empty = RESOURCES.find(r => ctx.data[r] <= 0);
    if (empty) { const days = ctx.data.days; crown(ctx); return ctx.say("You ran out of " + empty + " after " + days + " days. A new reign begins."); }
    const points = 10 + Math.min(...RESOURCES.map(r => ctx.data[r]));
    ctx.gain(points);
    ctx.data.petition = (ctx.data.petition + ctx.int(1, PETITIONS.length - 1)) % PETITIONS.length;
    ctx.say("The realm carries on. +" + points);
  },
  stats: data => [...RESOURCES.map(r => ({ label: r[0].toUpperCase() + r.slice(1), value: data[r] })), { label: "Days", value: data.days }],
};

const FRUIT = ["Mango", "Banana", "Berry", "Coconut"];
const order = (ctx: Ctx) => [ctx.one(FRUIT), ctx.one(FRUIT), ctx.one(FRUIT)];
export const smoothieCabana: Mode = {
  id: "cabana", name: "Smoothie Cabana", unit: "shell", group: "Build and grow", teams: "always",
  about: "Two teams race to mix drinks. Every correct answer adds an ingredient to your order.",
  init(ctx) { ctx.data.need = order(ctx); ctx.data.made = 0; },
  correct(ctx) {
    ctx.offer({ prompt: "Add to the blender. Order: " + ctx.data.need.join(", "), cols: 4,
      options: FRUIT.map(f => ({ id: f, label: f })) });
  },
  choose(ctx, option) {
    const at = ctx.data.need.indexOf(option);
    if (at < 0) return ctx.say("Not in this order. Wasted!");
    ctx.data.need.splice(at, 1);
    ctx.gain(5);
    if (ctx.data.need.length) return ctx.say(option + " in. +5");
    ctx.data.made++;
    ctx.data.need = order(ctx);
    ctx.gain(20);
    for (const mate of ctx.mates) { mate.score += 10; mate.changed = true; }
    ctx.say("Drink served! Your team earns a bonus.");
  },
  stats: data => [{ label: "Order", value: data.need.join(", ") }, { label: "Drinks", value: data.made }],
};

export const build: Mode[] = [gadgetWorks, honeyHive, nightDiner, councilChamber, smoothieCabana];
