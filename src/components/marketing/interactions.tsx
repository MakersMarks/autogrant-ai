import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";

/**
 * A button label whose letters roll up to a copy of themselves on hover or
 * keyboard focus. Put it inside a trigger with the `ag-roll-trigger` class and
 * give that trigger an aria-label or a visually hidden label.
 */
export function RollingLabel({ text }: { text: string }) {
  let order = 0;
  return (
    <span className="ag-roll" aria-hidden="true">
      {Array.from(text).map((letter, index) => {
        const step = order++;
        if (letter === " ") {
          return (
            <span key={index} className="ag-roll-space">
              {" "}
            </span>
          );
        }
        return (
          <span
            key={index}
            className="ag-roll-letter"
            data-char={letter}
            style={{ "--ag-i": step } as CSSProperties}
          >
            <span>{letter}</span>
          </span>
        );
      })}
    </span>
  );
}

/**
 * A thin brass ring that trails the pointer inside its wrapper and grows over
 * links and controls. It stays off on touch screens, for keyboard-only use,
 * and when the visitor asks for reduced motion. The native cursor stays visible.
 */
export function CursorRing({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const ringRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    const ring = ringRef.current;
    if (!host || !ring) return;

    const fine = window.matchMedia("(hover: hover) and (pointer: fine)");
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    let raf = 0;
    let enabled = false;
    let active = false;
    let x = 0;
    let y = 0;
    let targetX = 0;
    let targetY = 0;
    let scale = 1;
    let targetScale = 1;

    const tick = () => {
      x += (targetX - x) * 0.2;
      y += (targetY - y) * 0.2;
      scale += (targetScale - scale) * 0.22;
      ring.style.transform = `translate3d(${(x - 14).toFixed(2)}px, ${(y - 14).toFixed(2)}px, 0) scale(${scale.toFixed(3)})`;
      if (
        Math.abs(targetX - x) > 0.1 ||
        Math.abs(targetY - y) > 0.1 ||
        Math.abs(targetScale - scale) > 0.01
      ) {
        raf = requestAnimationFrame(tick);
      } else {
        raf = 0;
      }
    };

    const kick = () => {
      if (!raf) raf = requestAnimationFrame(tick);
    };

    const stop = () => {
      active = false;
      ring.style.opacity = "0";
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    };

    const onMove = (event: PointerEvent) => {
      if (!enabled || event.pointerType !== "mouse") {
        stop();
        return;
      }
      const rect = host.getBoundingClientRect();
      targetX = event.clientX - rect.left;
      targetY = event.clientY - rect.top;
      const target = event.target instanceof Element ? event.target : null;
      targetScale = target?.closest("a, button, select, input, summary, [role='button']")
        ? 1.65
        : 1;
      if (!active) {
        active = true;
        x = targetX;
        y = targetY;
        ring.style.opacity = "1";
      }
      kick();
    };

    const onLeave = () => stop();
    const onDown = () => {
      if (active) ring.style.opacity = "0.55";
    };
    const onUp = () => {
      if (active) ring.style.opacity = "1";
    };

    const sync = () => {
      enabled = fine.matches && !reduce.matches;
      if (!enabled) stop();
    };

    sync();
    fine.addEventListener("change", sync);
    reduce.addEventListener("change", sync);
    host.addEventListener("pointermove", onMove);
    host.addEventListener("pointerleave", onLeave);
    host.addEventListener("pointerdown", onDown);
    host.addEventListener("pointerup", onUp);
    return () => {
      stop();
      fine.removeEventListener("change", sync);
      reduce.removeEventListener("change", sync);
      host.removeEventListener("pointermove", onMove);
      host.removeEventListener("pointerleave", onLeave);
      host.removeEventListener("pointerdown", onDown);
      host.removeEventListener("pointerup", onUp);
    };
  }, []);

  return (
    <div ref={hostRef} className={`relative ${className}`}>
      {children}
      <span
        ref={ringRef}
        aria-hidden="true"
        className="pointer-events-none absolute left-0 top-0 z-30 h-7 w-7 rounded-full border border-[#C59B27] opacity-0 transition-opacity duration-200 will-change-transform"
      />
    </div>
  );
}
