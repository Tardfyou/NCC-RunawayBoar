import { type ReactNode } from "react";
import { IconMonitor, IconMoon, IconSun } from "./icons.js";
import { reducedMotion } from "./appearance.js";

export type Choice = "dark" | "system" | "light";

const OPTIONS: Array<{ key: Choice; label: string; icon: ReactNode }> = [
  { key: "dark", label: "深色", icon: <IconMoon size={14} /> },
  { key: "system", label: "跟随系统", icon: <IconMonitor size={14} /> },
  { key: "light", label: "浅色", icon: <IconSun size={14} /> },
];

export function transitionAppearance(apply: () => void, paused: boolean) {
  const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
  if (doc.startViewTransition && !paused && !reducedMotion()) {
    delete doc.documentElement.dataset.vt;
    doc.startViewTransition(apply);
  } else apply();
}

/** AIHOT's sliding appearance thumb and native document cross-fade, with local state callbacks. */
export function ThemeSwitch({ value, onChange, paused }: { value: string; onChange(value: Choice): void; paused: boolean }) {
  const current: Choice = value === "dark" || value === "light" ? value : "system";
  const index = OPTIONS.findIndex(o => o.key === current);
  const choose = (key: Choice) => { if (key !== current) transitionAppearance(() => onChange(key), paused); };
  return (
    <div role="radiogroup" aria-label="外观" className="theme-switch">
      <span
        aria-hidden="true"
        className="theme-thumb"
        style={{ transform: `translateX(${index * 100}%)` }}
      />
      {OPTIONS.map((o) => (
        <button
          key={o.key}
          type="button"
          role="radio"
          aria-checked={current === o.key}
          aria-label={o.label}
          title={o.label}
          onClick={() => choose(o.key)}
          className="theme-choice"
        >
          {o.icon}
          <span className="sr-only">{o.label}</span>
        </button>
      ))}
    </div>
  );
}
