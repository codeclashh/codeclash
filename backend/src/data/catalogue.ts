// Sparks are the players' characters. A look is "shape-colour-eyes-hat", drawn by the app.
export const PARTS = { shape: 6, color: 8, eyes: 5, hat: 7 };

export type Rarity = "common" | "rare" | "epic" | "legendary";
export interface Spark { id: string; name: string; look: string; rarity: Rarity; pack: string }
export const SELL_PRICE: Record<Rarity, number> = { common: 4, rare: 10, epic: 30, legendary: 90 };
const WEIGHT: Record<Rarity, number> = { common: 68, rare: 24, epic: 7, legendary: 1 };
export const CUSTOM_PRICE = 120;

const spark = (pack: string, rarity: Rarity, name: string, look: string): Spark =>
  ({ id: "spark:" + name.toLowerCase(), name, look, rarity, pack });

export const PACKS = [
  { id: "meadow", name: "Meadow pack", price: 20 },
  { id: "tide", name: "Tide pack", price: 25 },
  { id: "orbit", name: "Sky pack", price: 30 },
];
export const SPARKS: Spark[] = [
  spark("meadow", "common", "Pip", "0-2-0-0"), spark("meadow", "common", "Clover", "1-3-1-0"),
  spark("meadow", "common", "Bramble", "4-1-2-0"), spark("meadow", "common", "Sunny", "0-4-3-0"),
  spark("meadow", "rare", "Acorn", "3-1-0-1"), spark("meadow", "rare", "Poppy", "2-6-1-4"),
  spark("meadow", "epic", "Thistle", "5-5-2-3"), spark("meadow", "legendary", "Elder Oak", "3-3-4-6"),
  spark("tide", "common", "Bubble", "0-0-1-0"), spark("tide", "common", "Pebble", "4-7-0-0"),
  spark("tide", "common", "Kelp", "1-3-3-0"), spark("tide", "common", "Coral", "2-6-0-0"),
  spark("tide", "rare", "Skipper", "5-0-3-2"), spark("tide", "rare", "Marina", "2-7-1-4"),
  spark("tide", "epic", "Captain Brine", "3-0-2-5"), spark("tide", "legendary", "Deep Glow", "5-7-4-6"),
  spark("orbit", "common", "Nimbus", "0-7-0-0"), spark("orbit", "common", "Comet", "4-2-3-0"),
  spark("orbit", "common", "Dusk", "1-5-2-0"), spark("orbit", "common", "Ray", "2-4-1-0"),
  spark("orbit", "rare", "Zephyr", "5-0-0-1"), spark("orbit", "rare", "Nova", "3-5-3-4"),
  spark("orbit", "epic", "Aurora", "0-3-4-3"), spark("orbit", "legendary", "Starheart", "2-4-4-6"),
];
// Every player, signed in or not, can use these.
export const STARTERS = ["0-0-0-0", "1-1-1-0", "2-2-0-0", "3-3-3-0", "4-5-1-0", "5-6-2-0"];

export const TITLES = ["Quick Thinker", "Night Owl", "Brain Sprout", "Trivia Fox", "Lucky Guess", "Bookworm",
  "Sharp Shooter", "Deep Diver", "Sky Captain", "Puzzle Boss", "Comeback Kid", "Grand Sage"];
export const BANNERS = ["Ember", "Lagoon", "Meadow", "Twilight", "Sunrise", "Glacier", "Berry", "Midnight", "Coral", "Moss"];
// Sold only during their week.
const LIMITED = [spark("limited", "legendary", "Lantern", "0-4-2-5"), spark("limited", "legendary", "Frostbite", "3-7-4-3"),
  spark("limited", "legendary", "Ember Queen", "5-1-4-5"), spark("limited", "legendary", "Jester", "2-5-3-2")];
export const ALL_SPARKS = [...SPARKS, ...LIMITED];

const WEEK_MS = 7 * 86_400_000;
export function weeklyShop(now = Date.now()) {
  // Weeks turn over on Monday, UTC. 1 January 1970 was a Thursday.
  const week = Math.floor((now + 3 * 86_400_000) / WEEK_MS);
  const rotate = <T>(list: T[], count: number, step: number) =>
    Array.from({ length: count }, (_, i) => list[(week * step + i) % list.length]);
  const limited = LIMITED[week % LIMITED.length];
  return {
    endsAt: (week + 1) * WEEK_MS - 3 * 86_400_000,
    items: [
      ...rotate(TITLES, 3, 3).map(name => ({ id: "title:" + name, name, kind: "title", price: 40, look: "" })),
      ...rotate(BANNERS, 3, 3).map(name => ({ id: "banner:" + name, name, kind: "banner", price: 60, look: "" })),
      { id: limited.id, name: limited.name, kind: "limited", price: 250, look: limited.look },
    ],
  };
}

export function drawFrom(pack: string, random = Math.random) {
  const pool = SPARKS.filter(s => s.pack === pack);
  // Pick a rarity by weight, then one of its characters.
  let roll = random() * 100;
  const rarity = (Object.keys(WEIGHT) as Rarity[]).find(r => (roll -= WEIGHT[r]) < 0) ?? "common";
  const matching = pool.filter(s => s.rarity === rarity);
  return matching[Math.floor(random() * matching.length)];
}
