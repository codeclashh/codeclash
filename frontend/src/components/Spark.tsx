// Our players' characters, drawn from a look of "shape-colour-eyes-hat".
import type { Avatar } from "../api/client";

export const SHAPES = ["Round", "Block", "Hex", "Drop", "Ghost", "Bloom"];
export const COLORS = ["#60a5fa", "#f97316", "#2dd4bf", "#a3e635", "#facc15", "#c084fc", "#f472b6", "#e2e8f0"];
export const COLOR_NAMES = ["Sky", "Ember", "Lagoon", "Lime", "Honey", "Violet", "Rose", "Frost"];
export const EYES = ["Dots", "Wide", "Wink", "Visor", "Sleepy"];
export const HATS = ["None", "Leaf", "Cap", "Antenna", "Crown", "Headphones", "Halo"];

const BODY = [
  <circle cx="32" cy="36" r="22" />,
  <rect x="11" y="15" width="42" height="42" rx="11" />,
  <path d="M32 13 52 24.5v23L32 59 12 47.5v-23Z" />,
  <path d="M32 11C43 25 53 33 53 41a21 19 0 0 1-42 0c0-8 10-16 21-30Z" />,
  <path d="M11 37a21 22 0 0 1 42 0v21l-7-5-7 5-7-5-7 5-7-5-7 5Z" />,
  <path d="M32 12c6 0 8 5 11 8s10 3 10 10-5 7-5 11 3 8-2 13-9 0-14 0-9 5-14 0-2-9-2-13-5-4-5-11 7-7 10-10 5-8 11-8Z" />,
];
const INK = "#141110";
const eye = (x: number, r = 3.5) => <circle cx={x} cy="34" r={r} fill={INK} />;
const FACES = [
  <>{eye(24)}{eye(40)}</>,
  <><circle cx="24" cy="34" r="6" fill="#fff" />{eye(25, 3)}<circle cx="40" cy="34" r="6" fill="#fff" />{eye(41, 3)}</>,
  <>{eye(24)}<path d="M36 34q4-4 8 0" fill="none" stroke={INK} strokeWidth="2.5" strokeLinecap="round" /></>,
  <><rect x="17" y="29" width="30" height="10" rx="5" fill={INK} /><rect x="21" y="32" width="8" height="3" rx="1.5" fill="#fff" /></>,
  <><path d="M20 34h8M36 34h8" stroke={INK} strokeWidth="2.5" strokeLinecap="round" /></>,
];
const HEADGEAR = [
  null,
  <path d="M32 16c0-9 7-12 13-11-1 8-6 12-13 11Z" fill="#4ade80" stroke={INK} strokeWidth="1.5" />,
  <path d="M17 19c2-13 28-13 30 0l9 2v4H17Z" fill="#ef4444" stroke={INK} strokeWidth="1.5" />,
  <><path d="M32 16V5" stroke="#cbd5e1" strokeWidth="2.5" /><circle cx="32" cy="5" r="4" fill="#f472b6" /></>,
  <path d="M18 19V6l8 7 6-10 6 10 8-7v13Z" fill="#facc15" stroke={INK} strokeWidth="1.5" />,
  <><path d="M12 34C10 8 54 8 52 34" fill="none" stroke="#cbd5e1" strokeWidth="3.5" /><rect x="6" y="29" width="9" height="15" rx="4" fill="#475569" /><rect x="49" y="29" width="9" height="15" rx="4" fill="#475569" /></>,
  <ellipse cx="32" cy="7" rx="15" ry="4" fill="none" stroke="#fde047" strokeWidth="3" />,
];

export function Spark({ look, size = 40, label }: { look?: string; size?: number; label?: string }) {
  const [shape, color, eyes, hat] = (look || "0-0-0-0").split("-").map(Number);
  return <svg className="spark" width={size} height={size} viewBox="0 0 64 64" role={label ? "img" : undefined}
    aria-label={label} aria-hidden={label ? undefined : true}>
    <g fill={COLORS[color] || COLORS[0]}>{BODY[shape] || BODY[0]}</g>
    {FACES[eyes] || FACES[0]}
    <path d="M26 45q6 5 12 0" fill="none" stroke={INK} strokeWidth="2.5" strokeLinecap="round" />
    {HEADGEAR[hat]}
  </svg>;
}

export function PlayerName({ name, avatar, size = 28 }: { name: string; avatar?: Avatar | null; size?: number }) {
  return <span className="player-name-tag">
    <Spark look={avatar?.look} size={size} />
    <span>{name}{avatar?.title && <small className="player-title">{avatar.title}</small>}</span>
  </span>;
}
