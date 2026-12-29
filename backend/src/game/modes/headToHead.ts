import type { Actor, Ctx, Mode, Option } from "../types";

const shield: Option = { id: "shield", label: "Raise a shield", hint: "Blocks the next attack on you" };
function raise(ctx: Ctx) { ctx.me.state.shields = Math.min(2, ctx.me.state.shields + 1); ctx.say("Shield up."); }

export const timeAttack: Mode = {
  id: "sprint", name: "Time Attack", unit: "point", group: "Head to head",
  about: "Race the match clock. Questions come back reshuffled, and three in a row earns a power-up.",
  correct(ctx, fast) {
    const points = 100 + Math.round(fast * 50);
    ctx.gain(points);
    ctx.say("+" + points + " points");
    if (ctx.powerups && ctx.me.state.streak % 3 === 0) {
      ctx.offer({ prompt: "Three in a row! Choose a power-up.", options: [
        ...(ctx.rivals.length ? [
          { id: "freeze", label: "Freeze", hint: "Stop a rival for 7 seconds", target: true },
          { id: "steal", label: "Steal 100", hint: "Take points from a rival", target: true },
        ] : [{ id: "bonus", label: "Bonus 150", hint: "Extra points" }]),
        shield,
      ] });
    }
  },
  choose(ctx, option, target) {
    if (option === "shield") raise(ctx);
    else if (option === "bonus") { ctx.gain(150); ctx.say("+150 bonus"); }
    else if (option === "freeze") ctx.say(ctx.freeze(target!) ? "You froze " + target!.name + "." : target!.name + "’s shield blocked it.");
    else if (option === "steal") {
      const taken = ctx.steal(target!, 100);
      ctx.say(taken ? "You took " + taken + " from " + target!.name + "." : "Nothing to take from " + target!.name + ".");
    }
  },
};

export const roadRally: Mode = {
  id: "rally", name: "Road Rally", unit: "metre", group: "Head to head",
  about: "Each correct answer drives you forward. Use boosts, freezes and distractions; the furthest car when time ends wins.",
  correct(ctx, fast) {
    const metres = 2 + (fast > 0.6 ? 1 : 0);
    ctx.gain(metres);
    ctx.say("+" + metres + " m");
    if (ctx.powerups && ctx.me.state.streak % 2 === 0) {
      ctx.offer({ prompt: "Pit stop! Choose a power-up.", options: [
        { id: "boost", label: "Boost", hint: "+3 metres" },
        ...(ctx.rivals.length ? [
          { id: "freeze", label: "Freeze", hint: "Stop a rival for 7 seconds", target: true },
          { id: "fog", label: "Fog", hint: "Blur a rival’s screen", target: true },
          { id: "shrink", label: "Shrink", hint: "Shrink a rival’s text", target: true },
        ] : []),
        shield,
      ] });
    }
  },
  choose(ctx, option, target) {
    if (option === "shield") return raise(ctx);
    if (option === "boost") { ctx.gain(3); return ctx.say("Boost! +3 m"); }
    const landed = option === "freeze" ? ctx.freeze(target!) : ctx.distract(target!, option as "fog" | "shrink");
    ctx.say(landed ? "Got " + target!.name + "." : target!.name + "’s shield blocked it.");
  },
};

// Hearts run out, but nobody sits out: three right answers bring you back.
export const duelArena: Mode = {
  id: "duel", name: "Duel Arena", unit: "point", group: "Head to head", teams: "optional",
  about: "Zap rivals until their hearts run out. Knocked out? Three correct answers bring you back.",
  init(ctx) { ctx.data.hearts = 3; ctx.data.revive = 0; },
  correct(ctx) {
    if (!ctx.data.hearts) {
      if (++ctx.data.revive >= 3) { ctx.data.hearts = 2; ctx.data.revive = 0; return ctx.say("You’re back in the arena!"); }
      return ctx.say((3 - ctx.data.revive) + " more to get back in.");
    }
    const alive = ctx.rivals.filter(r => r.state.data.hearts > 0);
    ctx.offer({ prompt: "Make your move.", options: [
      ...(alive.length ? [{ id: "zap", label: "Zap", hint: "Take a heart from a rival", target: true }]
        : [{ id: "train", label: "Target practice", hint: "+10 points" }]),
      { id: "heal", label: "Heal", hint: "Win back one heart", disabled: ctx.data.hearts >= 3 },
      shield,
    ] });
  },
  choose(ctx, option, target) {
    if (option === "shield") return raise(ctx);
    if (option === "heal") { ctx.data.hearts++; return ctx.say("Healed."); }
    if (option === "train") { ctx.gain(10); return ctx.say("+10"); }
    if (!target!.state.data.hearts) return ctx.say(target!.name + " is already out.");
    if (!ctx.attack(target!)) return ctx.say(target!.name + "’s shield blocked it.");
    target!.state.data.hearts--;
    const out = !target!.state.data.hearts;
    ctx.gain(out ? 60 : 20);
    ctx.tell(target!, ctx.me.name + (out ? " knocked you out!" : " zapped a heart."));
    ctx.say(out ? "Knockout! +60" : "Hit! +20");
  },
  stats: data => [{ label: "Hearts", value: data.hearts ? "♥".repeat(data.hearts) : "Out" }],
};

export interface VaultSkin { id: string; name: string; unit: string; box: string; about: string; group: Mode["group"] }
export function vault(skin: VaultSkin): Mode {
  const { unit } = skin;
  return {
    id: skin.id, name: skin.name, unit, group: skin.group, about: skin.about,
    correct(ctx) {
      ctx.offer({ prompt: "Open a " + skin.box + ".", cols: 3,
        options: [1, 2, 3].map(i => ({ id: "box" + i, label: skin.box[0].toUpperCase() + skin.box.slice(1) + " " + i })) });
    },
    choose(ctx, option, target) {
      if (option === "take") {
        const taken = ctx.steal(target!, Math.ceil(target!.score / 4));
        return ctx.say(taken ? "You took " + taken + " from " + target!.name + "." : "Nothing to take from " + target!.name + ".");
      }
      if (option === "swap") {
        if (!ctx.attack(target!)) return ctx.say(target!.name + "’s shield blocked the swap.");
        [ctx.me.score, target!.score] = [target!.score, ctx.me.score];
        ctx.tell(target!, ctx.me.name + " swapped totals with you!");
        return ctx.say("Swapped with " + target!.name + ".");
      }
      if (option === "keep") return ctx.say("You walked away.");
      const roll = ctx.random();
      if (roll < 0.55) { const n = ctx.int(1, 6) * 10; ctx.gain(n); return ctx.say("+" + n + " " + unit); }
      if (roll < 0.62) { ctx.gain(ctx.me.score); return ctx.say("Doubled!"); }
      if (roll < 0.68) { ctx.gain(-Math.floor(ctx.me.score / 4)); return ctx.say("A leak! You lost a quarter."); }
      if (roll < 0.72) { ctx.me.state.shields = 1; return ctx.say("You found a shield."); }
      if (roll < 0.9 && ctx.rivals.length) {
        const swap = roll >= 0.85;
        return ctx.offer({ prompt: swap ? "Swap totals with a rival?" : "Take a quarter from a rival?", options: [
          { id: swap ? "swap" : "take", label: swap ? "Swap" : "Take", target: true }, { id: "keep", label: "Leave it" },
        ] });
      }
      if (roll < 0.95) return ctx.say("Empty!");
      ctx.gain(100); ctx.say("Jackpot! +100 " + unit);
    },
  };
}

const WORDS = ["comet", "harbor", "lantern", "meadow", "pixel", "quartz", "saddle", "thimble", "violin", "walnut"];
function decoys(ctx: Ctx, real: string) {
  const others = WORDS.filter(w => w !== real);
  const picks = [real];
  while (picks.length < 3) picks.push(...others.splice(ctx.int(0, others.length - 1), 1));
  return picks.sort();
}
export const signalHeist: Mode = {
  id: "heist", name: "Signal Heist", unit: "credit", group: "Head to head",
  about: "Mine credits from your rigs, and crack a rival’s password to take some of theirs.",
  init(ctx) { ctx.data.password = ctx.one(WORDS); },
  correct(ctx) {
    ctx.offer({ prompt: "Pick a rig to mine, or go hacking.", options: [
      { id: "safe", label: "Steady rig", hint: "+20 to 30" },
      { id: "wild", label: "Wild rig", hint: "+0 to 80" },
      ...(ctx.rivals.length ? [{ id: "hack", label: "Hack a rival", hint: "Guess their password", target: true }] : []),
    ] });
  },
  choose(ctx, option, target) {
    if (option === "safe" || option === "wild") {
      const n = option === "safe" ? ctx.int(20, 30) : ctx.int(0, 80);
      ctx.gain(n); return ctx.say("Mined " + n + " credits.");
    }
    if (option === "hack") {
      ctx.data.mark = target!.id;
      return ctx.offer({ prompt: "What is " + target!.name + "’s password?", cols: 3,
        options: decoys(ctx, target!.state.data.password).map(w => ({ id: "guess:" + w, label: w })) });
    }
    const mark = ctx.rivals.find(r => r.id === ctx.data.mark);
    if (!mark) return ctx.say("They slipped away.");
    if (option !== "guess:" + mark.state.data.password) return ctx.say("Wrong password. Nothing taken.");
    const taken = ctx.steal(mark, Math.ceil(mark.score / 3));
    mark.state.data.password = ctx.one(WORDS);
    mark.changed = true;
    ctx.say(taken ? "Cracked it! You took " + taken + "." : "Cracked it, but there was nothing to take.");
  },
  stats: data => [{ label: "Your password", value: data.password }],
};

export const trinketRaid: Mode = {
  id: "raid", name: "Trinket Raid", unit: "trinket", group: "Head to head",
  about: "Collect trinkets, raid other players’ stashes and fence off your own.",
  correct(ctx) {
    ctx.offer({ prompt: "Scavenge, raid or fence?", options: [
      { id: "scavenge", label: "Scavenge", hint: "Find 1 to 3" },
      ...(ctx.rivals.length ? [{ id: "raid", label: "Raid", hint: "Take up to 3 from a rival", target: true }] : []),
      { id: "fence", label: "Fence", hint: "Blocks the next raid" },
    ] });
  },
  choose(ctx, option, target) {
    if (option === "fence") return raise(ctx);
    if (option === "scavenge") { const n = ctx.int(1, 3); ctx.gain(n); return ctx.say("Found " + n + "."); }
    const taken = ctx.steal(target!, ctx.int(2, 3));
    ctx.say(taken ? "Grabbed " + taken + " from " + target!.name + "." : "You came back empty-handed.");
  },
};

export interface TagSkin { id: string; name: string; unit: string; about: string; shot: string; group: Mode["group"] }
export function glowTag(skin: TagSkin): Mode {
  return {
    id: skin.id, name: skin.name, unit: skin.unit, group: skin.group, about: skin.about,
    init(ctx) { ctx.data.power = 1; },
    correct(ctx) {
      ctx.offer({ prompt: "Your turn.", options: [
        ctx.rivals.length ? { id: "fire", label: skin.shot, hint: "Usually hits", target: true }
          : { id: "drill", label: "Practice " + skin.shot.toLowerCase(), hint: "+" + 10 * ctx.data.power },
        { id: "charge", label: "Charge up", hint: "Next hit counts double", disabled: ctx.data.power > 1 },
        { id: "cover", label: "Take cover", hint: "Blocks the next hit" },
      ] });
    },
    choose(ctx, option, target?: Actor) {
      if (option === "cover") return raise(ctx);
      if (option === "charge") { ctx.data.power = 2; return ctx.say("Charged."); }
      const points = 10 * ctx.data.power;
      ctx.data.power = 1;
      if (option === "drill") { ctx.gain(points); return ctx.say("+" + points); }
      if (ctx.random() < 0.2) return ctx.say("Missed " + target!.name + "!");
      if (!ctx.attack(target!)) return ctx.say(target!.name + " was in cover.");
      ctx.gain(points * 2);
      ctx.tell(target!, ctx.me.name + " tagged you.");
      ctx.say("Tagged " + target!.name + "! +" + points * 2);
    },
  };
}

export const headToHead: Mode[] = [
  timeAttack, roadRally, duelArena,
  vault({ id: "vault", name: "Vault Raiders", unit: "gold", box: "chest", group: "Head to head",
    about: "Open chests for gold. Some let you take from a rival or swap totals with them." }),
  signalHeist, trinketRaid,
  glowTag({ id: "tag", name: "Glow Tag", unit: "point", shot: "Fire", group: "Head to head",
    about: "Charge up, take cover and tag your rivals in a game of light." }),
];
