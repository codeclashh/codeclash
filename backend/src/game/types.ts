// The contract between the timed-match engine and each game's rules.
export interface Option {
  id: string; label: string; hint?: string;
  // The option needs a rival; the player chooses one before it is sent.
  target?: boolean;
  disabled?: boolean;
  // Set when clicking that square of the board chooses this option.
  cell?: number;
}
export interface Pick { prompt: string; options: Option[]; cols?: number }
export interface Cell { face: string; label: string; tone?: "good" | "bad" | "gold" | "dim" }
export interface Board { cols: number; cells: Cell[] }
export interface Stat { label: string; value: string | number }

export interface PlayerState {
  n: number; at: number; endsAt: number; streak: number; correct: number; board: number; lastTick: number;
  frozenUntil: number; fogUntil: number; shrinkUntil: number; shields: number;
  last?: { text: string; options: string[]; picked: number | null; answerIndex: number; correct: boolean; points: number };
  pick?: Pick; message: string; feed: string[];
  data: Record<string, any>;
}
export interface Actor { id: string; name: string; score: number; state: PlayerState; changed?: boolean }

export interface Ctx {
  me: Actor;
  // Everyone this player may act against: empty in solo and homework, the other team in team games.
  rivals: Actor[];
  // Team mates, not including the player.
  mates: Actor[];
  data: Record<string, any>;
  now: number;
  powerups: boolean;
  random(): number;
  int(min: number, max: number): number;
  one<T>(items: readonly T[]): T;
  gain(points: number): void;
  say(message: string): void;
  offer(pick: Pick): void;
  tell(target: Actor, message: string): void;
  // False when the target's shield took the hit.
  attack(target: Actor): boolean;
  steal(target: Actor, points: number): number;
  freeze(target: Actor, seconds?: number): boolean;
  distract(target: Actor, kind: "fog" | "shrink", seconds?: number): boolean;
}

export interface Mode {
  id: string; name: string; about: string; unit: string;
  group: "Head to head" | "Build and grow" | "Puzzle and aim" | "Seasonal" | "Practice";
  teams?: "optional" | "always";
  // No 15-second limit and no scoreboard pressure.
  untimed?: boolean;
  init?(ctx: Ctx): void;
  // fast is 0..1, how quickly the answer came in.
  correct(ctx: Ctx, fast: number): void;
  wrong?(ctx: Ctx): void;
  choose?(ctx: Ctx, option: string, target?: Actor): void;
  // Passive income, called with the seconds since the last call.
  tick?(ctx: Ctx, seconds: number): void;
  stats?(data: Record<string, any>, me: Actor): Stat[];
  view?(data: Record<string, any>): Board;
}
