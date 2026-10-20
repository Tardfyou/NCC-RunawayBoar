// The phone's bottom sheet: slides up over a dimmed page, follows the finger down from its handle (or
// from its content once that is scrolled to the top) and closes when let go far or fast enough. While
// open the page behind does not scroll, focus stays inside, and Escape or the backdrop closes it.
import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Presence } from "./Presence.js";
import { IconClose } from "./icons.js";
import { useModal } from "./modal.js";
import { reducedMotion } from "./appearance.js";

const CLOSE_DISTANCE = 110;
const CLOSE_VELOCITY = 0.6; // px per ms

export function Sheet({ open, onClose, title, children, label, centered = false, wide = false }: {
  open: boolean;
  onClose: () => void;
  /** From sm up, a dialog in the middle of the screen instead (the share poster). */
  centered?: boolean;
  wide?: boolean;
  title?: ReactNode;
  children: ReactNode;
  /** Accessible name when there is no visible title. */
  label?: string;
}) {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const handle = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useModal({ open, panel, onClose });
  useEffect(() => {
    if (!open) return;
    const el = panel.current;
    if (el) el.style.transform = "";
  }, [open]);

  // Dragging down: from the handle and header at any time, from the content when it is at its top.
  useEffect(() => {
    if (!open) return;
    const el = panel.current;
    const content = body.current;
    const grip = handle.current;
    if (!el || !grip) return;
    let drag: { y0: number; y: number; t: number; v: number } | null = null;
    let gripDragging = false;
    const begin = (y: number) => {
      drag = { y0: y, y, t: performance.now(), v: 0 };
      el.style.transition = "none";
    };
    const follow = (y: number) => {
      if (!drag) return;
      const now = performance.now();
      drag.v = (y - drag.y) / Math.max(1, now - drag.t);
      drag.y = y;
      drag.t = now;
      el.style.transform = `translateY(${Math.max(0, y - drag.y0)}px)`;
    };
    const release = (cancelled = false) => {
      if (!drag) return;
      const moved = drag.y - drag.y0;
      const fast = drag.v > CLOSE_VELOCITY && performance.now() - drag.t < 100;
      drag = null;
      el.style.transition = "transform 260ms cubic-bezier(0.22, 1, 0.36, 1)";
      if (!cancelled && (moved > CLOSE_DISTANCE || (fast && moved > 12))) close.current();
      else el.style.transform = "";
    };
    const onGripUp = (e: PointerEvent) => { if (e.isPrimary && gripDragging) { gripDragging = false; release(); } };
    const cancel = () => { gripDragging = false; release(true); };
    const onGripDown = (e: PointerEvent) => {
      if (!e.isPrimary) return cancel();
      if (e.pointerType === "mouse" && e.button !== 0) return;
      if (e.target instanceof Element && e.target.closest("button, a")) return;
      grip.setPointerCapture(e.pointerId);
      gripDragging = true;
      begin(e.clientY);
    };
    const onGripMove = (e: PointerEvent) => { if (e.isPrimary && gripDragging) follow(e.clientY); };
    grip.addEventListener("pointerdown", onGripDown);
    // Track the active drag after it leaves the handle as well as under pointer capture.
    window.addEventListener("pointermove", onGripMove);
    window.addEventListener("pointerup", onGripUp);
    window.addEventListener("pointercancel", cancel);

    let touchY: number | null = null;
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return onTouchCancel();
      touchY = content && content.scrollTop <= 0 ? e.touches[0]!.clientY : null;
    };
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length !== 1) return onTouchCancel();
      if (touchY === null) return;
      const y = e.touches[0]!.clientY;
      if (!drag) {
        if (y - touchY < 6) {
          if (y < touchY) touchY = null; // scrolling the content up: leave it to the browser
          return;
        }
        begin(touchY);
      }
      e.preventDefault();
      follow(y);
    };
    const onTouchEnd = () => {
      touchY = null;
      release();
    };
    const onTouchCancel = () => {
      touchY = null;
      cancel();
    };
    content?.addEventListener("touchstart", onTouchStart, { passive: true });
    content?.addEventListener("touchmove", onTouchMove, { passive: false });
    content?.addEventListener("touchend", onTouchEnd);
    content?.addEventListener("touchcancel", onTouchCancel);
    return () => {
      grip.removeEventListener("pointerdown", onGripDown);
      window.removeEventListener("pointermove", onGripMove);
      window.removeEventListener("pointerup", onGripUp);
      window.removeEventListener("pointercancel", cancel);
      content?.removeEventListener("touchstart", onTouchStart);
      content?.removeEventListener("touchmove", onTouchMove);
      content?.removeEventListener("touchend", onTouchEnd);
      content?.removeEventListener("touchcancel", onTouchCancel);
    };
  }, [open]);

  if (typeof document === "undefined") return null;
  return createPortal(
    <Presence show={open} enter="anim-fade-in" exit="anim-fade-out" duration={reducedMotion() || document.documentElement.dataset.motion === "paused" ? 0 : 220}>
      <div className={`sheet-layer ${centered ? "centered" : ""} ${wide ? "wide" : ""}`}>
        <button type="button" aria-label="关闭面板" tabIndex={-1} onClick={onClose} className="sheet-backdrop" />
        <div
          ref={panel}
          role="dialog"
          aria-modal="true"
          aria-labelledby={title ? titleId : undefined}
          aria-label={title ? undefined : label}
          tabIndex={-1}
          className="sheet-panel anim-sheet-in"
        >
          <div ref={handle} className="sheet-grip">
            <span aria-hidden="true" className="sheet-handle" />
            {title && (
              <div className="sheet-heading">
                <h2 id={titleId} className="sheet-title">
                  {title}
                </h2>
                <button type="button" aria-label="关闭" onClick={onClose} className="sheet-close">
                  <span className="sheet-close-icon">
                    <IconClose size={15} strokeWidth={2} />
                  </span>
                </button>
              </div>
            )}
          </div>
          <div ref={body} className="sheet-body">
            {children}
          </div>
        </div>
      </div>
    </Presence>,
    document.body,
  );
}
