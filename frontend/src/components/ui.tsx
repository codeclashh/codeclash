import { Check, Copy, X, Zap } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";

export const LETTERS = ["A", "B", "C", "D"] as const;

export function plural(count: number, one: string, many = one + "s"): string {
  return count.toLocaleString() + " " + (count === 1 ? one : many);
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function usePageTitle(title?: string): void {
  useEffect(() => {
    document.title = title ? title + " · Trivia Showdown" : "Trivia Showdown";
  }, [title]);
}

export function Brand() {
  return <Link to="/" className="brand">
    <span className="brand-icon" aria-hidden="true"><Zap size={18} fill="currentColor" /></span>
    <span>Trivia Showdown</span>
  </Link>;
}

// Players may have no account, so their pages carry the brand and nothing else.
export function PlayerShell({ children }: { children: ReactNode }) {
  return <div className="app-shell">
    <header className="topbar"><div className="topbar-inner"><Brand /></div></header>
    {children}
  </div>;
}

interface AnswerTilesProps {
  options: string[];
  onPick?: (index: number) => void;
  disabled?: boolean;
  picked?: number | null;
  answerIndex?: number;
  counts?: number[];
}

// The four answers. Each letter keeps its colour everywhere; green and red only ever mean right and wrong.
export function AnswerTiles({ options, onPick, disabled, picked, answerIndex, counts }: AnswerTilesProps) {
  const chosen = picked ?? undefined;
  const revealed = answerIndex !== undefined;
  return <div className="options-grid">{options.map((option, i) => {
    const right = i === answerIndex;
    const mine = i === chosen;
    const state = revealed ? (right ? "selected-correct" : mine ? "selected-wrong" : "dimmed")
      : chosen !== undefined ? (mine ? "picked" : "dimmed") : "";
    return <button key={i} type="button" className={`option-btn tile-${i} ${state}`}
      disabled={disabled || revealed || !onPick} onClick={() => onPick?.(i)}>
      <span className="option-keycap">{LETTERS[i]}</span>
      <span className="option-text">{option}{mine && <small className="option-pick">Your pick</small>}</span>
      {revealed && (right || mine || counts) && <span className="option-result">
        {right && <Check size={20} aria-label="Correct answer" />}
        {mine && !right && <X size={20} aria-label="Wrong" />}
        {counts && plural(counts[i], "pick")}
      </span>}
    </button>;
  })}</div>;
}

export function CopyField({ label, value }: { label: string; value: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [note, setNote] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setNote("Copied");
    } catch {
      // Browsers only allow copying on secure pages. Select the text so the player can copy it.
      input.current?.select();
      setNote("Press Ctrl+C or ⌘C to copy");
    }
  }
  return <div className="field">
    <label htmlFor="copy-field">{label}</label>
    <div className="copy-row">
      <input id="copy-field" ref={input} className="input" readOnly value={value} onFocus={e => e.target.select()} />
      <button type="button" className="btn btn-primary" onClick={() => void copy()}><Copy size={16} aria-hidden="true" />Copy link</button>
    </div>
    <small role="status">{note}</small>
  </div>;
}
