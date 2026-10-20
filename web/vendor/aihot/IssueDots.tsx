// Adapted from AIHOT IssueDots (MIT): the supplied cells are local tool decisions.
// The upstream dot layout, entrance, hover and hit-testing are retained; a select offers keyboard access.
import { useEffect, useRef } from "react";
import { watchAppearance, reducedMotion } from "./appearance.js";

export interface IssueDot {
  key: string;
  label: string;
  state: "issue" | "current" | "none" | "pad";
  decision?: string | null;
}
export interface IssueGrid { cells: IssueDot[]; columns: number }

const ROW = 20;
const TAU = Math.PI * 2;
const INTRO_MS = 700;
const easeOutBack = (p: number) => 1 + 2.2 * (p - 1) ** 3 + 1.2 * (p - 1) ** 2;

export function IssueDots({ grid, onSelect, paused = false, className = "" }: {
  grid: IssueGrid;
  onSelect(key: string): void;
  paused?: boolean;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rows = Math.ceil(grid.cells.length / grid.columns);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const { cells, columns } = grid;
    const still = paused || reducedMotion();
    let width = 0;
    let cw = 0;
    let hovered = -1;
    let started = 0;
    let frame = 0;
    let disposed = false;
    let colors = { ink: "#000", accent: "#000", idle: "#ccc", hot: "#000", amber: "#000" };

    const readColors = () => {
      const root = getComputedStyle(document.documentElement);
      colors = {
        ink: root.getPropertyValue("--ink").trim() || "#000",
        accent: root.getPropertyValue("--accent").trim() || "#000",
        idle: root.getPropertyValue("--line-strong").trim() || "#ccc",
        hot: root.getPropertyValue("--hot").trim(),
        amber: root.getPropertyValue("--amber").trim(),
      };
    };
    const size = () => {
      width = canvas.clientWidth;
      if (!width) {
        if (frame) cancelAnimationFrame(frame);
        frame = 0;
        return;
      }
      cw = width / columns;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(rows * ROW * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const draw = (now: number) => {
      frame = 0;
      if (disposed || !width) return;
      const t = still ? 1 : Math.min(1, (now - started) / INTRO_MS);
      ctx.clearRect(0, 0, width, rows * ROW);
      const unit = Math.min(cw, ROW);
      cells.forEach((c, i) => {
        if (c.state === "pad") return;
        const p = Math.min(1, Math.max(0, t * 1.6 - (i / cells.length) * 0.6));
        if (p <= 0) return;
        const grow = easeOutBack(p) * (i === hovered ? 1.4 : 1);
        const x = ((i % columns) + 0.5) * cw;
        const y = (Math.floor(i / columns) + 0.5) * ROW;
        const r = (c.state === "current" ? 0.26 : c.state === "issue" ? 0.17 : 0.08) * unit * grow;
        ctx.fillStyle = c.state === "current" ? colors.accent : c.state === "issue" ? (c.decision === "deny" ? colors.hot : c.decision === "ask" ? colors.amber : colors.ink) : colors.idle;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, TAU);
        ctx.fill();
        if (c.state === "current") {
          ctx.globalAlpha = 0.4;
          ctx.strokeStyle = colors.accent;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(x, y, unit * 0.42 * easeOutBack(p), 0, TAU);
          ctx.stroke();
          ctx.globalAlpha = 1;
        }
      });
      if (t < 1) frame = requestAnimationFrame(draw);
    };
    const redraw = () => {
      if (width && !frame) frame = requestAnimationFrame(draw);
    };

    const cellAt = (e: PointerEvent | MouseEvent) => {
      const box = canvas.getBoundingClientRect();
      const col = Math.floor((e.clientX - box.left) / cw);
      const row = Math.floor((e.clientY - box.top) / ROW);
      const i = row * columns + col;
      return col >= 0 && col < columns && i >= 0 && i < cells.length ? i : -1;
    };
    const onMove = (e: PointerEvent) => {
      const i = cellAt(e);
      const c = cells[i];
      const open = !!c && c.state === "issue";
      canvas.style.cursor = open ? "pointer" : "default";
      canvas.title = c && c.state !== "pad" ? c.label : "";
      const next = c && c.state !== "none" && c.state !== "pad" ? i : -1;
      if (next !== hovered) {
        hovered = next;
        redraw();
      }
    };
    const onLeave = () => {
      hovered = -1;
      canvas.title = "";
      redraw();
    };
    const onClick = (e: MouseEvent) => {
      const c = cells[cellAt(e)];
      if (c?.key && c.state === "issue") onSelect(c.key);
    };

    const resize = new ResizeObserver(() => {
      size();
      redraw();
    });
    const recolour = () => {
      readColors();
      redraw();
    };

    readColors();
    size();
    started = performance.now();
    redraw();
    resize.observe(canvas);
    const unwatch = watchAppearance((change) => change === "theme" && recolour());
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerleave", onLeave);
    canvas.addEventListener("click", onClick);
    return () => {
      disposed = true;
      if (frame) cancelAnimationFrame(frame);
      resize.disconnect();
      unwatch();
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("click", onClick);
    };
  }, [grid, rows, onSelect, paused]);

  return (
    <canvas ref={canvasRef} aria-hidden="true" className={`issue-dots ${className}`} style={{ height: rows * ROW }} />
  );
}
