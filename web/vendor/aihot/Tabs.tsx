import { useLayoutEffect, useRef, type ReactNode } from "react";
import { useEntrance } from "./hydration.js";
import { reducedMotion } from "./appearance.js";

/** Where each switch's thumb sat when it last left, relative to its track. */
const thumbs = new Map<string, { left: number; width: number; at: number }>();

function placeOf(el: HTMLElement) {
  const tab = el.parentElement!.getBoundingClientRect();
  const track = el.closest("[data-pill-track]")?.getBoundingClientRect();
  return { left: tab.left - (track?.left ?? 0), width: tab.width, at: Date.now() };
}

/**
 * The white thumb inside the chosen option. It is rendered in place (so it is right without
 * JavaScript) and, when the choice moves, glides over from where the previous thumb was.
 */
function Thumb({ id }: { id: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const entrance = useEntrance();
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const now = placeOf(el);
    const prev = thumbs.get(id);
    if (entrance && !reducedMotion() && document.documentElement.dataset.motion !== "paused" && prev && now.at - prev.at < 1000 && (prev.left !== now.left || prev.width !== now.width) && el.animate) {
      el.animate(
        [{ transform: `translateX(${prev.left - now.left}px)`, width: `${prev.width}px` }, { transform: "translateX(0)", width: `${now.width}px` }],
        { duration: 300, easing: "cubic-bezier(0.25, 1, 0.5, 1)" },
      );
    }
    return () => {
      thumbs.set(id, placeOf(el));
    };
  }, [id, entrance]);
  return <span ref={ref} className="pill-thumb" />;
}

export interface TabItem {
  key: string;
  label: ReactNode;
  count?: number | null;
}

/**
 * The site's one switch control: a grey pill track with a white thumb that glides to the chosen
 * option. Boards, categories, sources, report kinds, page sections and language all use it, so every
 * switch looks and moves the same. Scrolls sideways when it runs out of room; `fill` spreads the
 * options evenly across the available width.
 */
export function PillTabs({ items, active, onSelect, layoutId, label, fill = false, className = "" }: {
  items: TabItem[];
  active: string;
  onSelect(key: string): void;
  layoutId: string;
  label: string;
  fill?: boolean;
  className?: string;
}) {
  return <div className={`pill-tabs-scroll ${className}`}>
    <div data-pill-track="" role="group" aria-label={label} className={`pill-track ${fill ? "fill" : ""}`}>
      {items.map((t, i) => <button key={t.key} type="button" aria-pressed={t.key === active} onClick={() => onSelect(t.key)}
        onKeyDown={(event) => {
          if (event.key !== "ArrowRight" && event.key !== "ArrowLeft" && event.key !== "Home" && event.key !== "End") return;
          event.preventDefault();
          const index = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : (i + (event.key === "ArrowRight" ? 1 : -1) + items.length) % items.length;
          onSelect(items[index]!.key);
          (event.currentTarget.parentElement!.children[index] as HTMLElement).focus();
        }}>
        {t.key === active && <Thumb id={layoutId} />}
        <span className="pill-tab-label">{t.label}{t.count != null && <small>{t.count}</small>}</span>
      </button>)}
    </div>
  </div>;
}
