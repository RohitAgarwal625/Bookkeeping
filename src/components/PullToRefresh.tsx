import { useEffect, useRef, useState, type MutableRefObject } from "react";
import { RefreshCw } from "lucide-react";

interface PullToRefreshProps {
  /** The current screen's refresh action; null turns pull-to-refresh off (login screen, guest). */
  refreshRef: MutableRefObject<(() => Promise<void>) | null>;
}

/** Pull distance (after resistance) that triggers a refresh, and the most the indicator moves. */
const TRIGGER_PX = 60;
const MAX_PX = 90;
/** Keep the spinner up at least this long so a fast reload doesn't just flicker. */
const MIN_SPIN_MS = 600;

/** True when nothing between the touched element and the page is scrolled down. */
function isAtTop(target: EventTarget | null): boolean {
  if ((window.scrollY || document.documentElement.scrollTop) > 0) return false;
  let el = target instanceof Element ? target : null;
  while (el && el !== document.body) {
    const style = window.getComputedStyle(el);
    // Pop-ups, sheets and the bottom bar are fixed: pulling inside them is not a page pull.
    if (style.position === "fixed") return false;
    if (el.scrollTop > 0 && /(auto|scroll)/.test(style.overflowY)) return false;
    el = el.parentElement;
  }
  return true;
}

/**
 * Pull the screen down from the top to reload its data. Listens on the whole document, so it
 * works on every screen without changing their layouts, and shows a small spinner at the top.
 */
export function PullToRefresh({ refreshRef }: PullToRefreshProps) {
  const [pull, setPull] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const start = useRef<{ x: number; y: number } | null>(null);
  const pullRef = useRef(0);
  const refreshingRef = useRef(false);

  useEffect(() => {
    const setPullBoth = (v: number) => { pullRef.current = v; setPull(v); };

    const onStart = (e: TouchEvent) => {
      if (refreshingRef.current || !refreshRef.current || e.touches.length !== 1) return;
      start.current = isAtTop(e.target) ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
    };
    const onMove = (e: TouchEvent) => {
      if (!start.current) return;
      const dy = e.touches[0].clientY - start.current.y;
      const dx = e.touches[0].clientX - start.current.x;
      // Scrolling up or swiping sideways: not a pull.
      if (dy <= 0 || Math.abs(dx) > dy) {
        if (pullRef.current) setPullBoth(0);
        if (dy < 0) start.current = null;
        return;
      }
      setPullBoth(Math.min(MAX_PX, dy * 0.5));
    };
    const onEnd = async () => {
      if (!start.current) return;
      start.current = null;
      const refresh = refreshRef.current;
      if (pullRef.current < TRIGGER_PX || !refresh) {
        setPullBoth(0);
        return;
      }
      refreshingRef.current = true;
      setRefreshing(true);
      setPullBoth(TRIGGER_PX);
      const started = Date.now();
      try {
        await refresh();
      } catch {
        /* each screen keeps showing what it had; nothing to undo */
      }
      const wait = MIN_SPIN_MS - (Date.now() - started);
      if (wait > 0) await new Promise((r) => window.setTimeout(r, wait));
      refreshingRef.current = false;
      setRefreshing(false);
      setPullBoth(0);
    };

    document.addEventListener("touchstart", onStart, { passive: true });
    document.addEventListener("touchmove", onMove, { passive: true });
    document.addEventListener("touchend", onEnd);
    document.addEventListener("touchcancel", onEnd);
    return () => {
      document.removeEventListener("touchstart", onStart);
      document.removeEventListener("touchmove", onMove);
      document.removeEventListener("touchend", onEnd);
      document.removeEventListener("touchcancel", onEnd);
    };
  }, [refreshRef]);

  if (pull <= 0 && !refreshing) return null;
  return (
    <div
      aria-live="polite"
      aria-label={refreshing ? "Refreshing" : "Pull to refresh"}
      className="fixed left-0 right-0 flex justify-center pointer-events-none"
      style={{ top: 0, zIndex: 250, transform: `translateY(${pull - 30}px)`, transition: start.current ? "none" : "transform 0.2s ease-out" }}
    >
      <div className="w-10 h-10 rounded-full bg-white dark:bg-card shadow-lg dark:border dark:border-border flex items-center justify-center">
        <RefreshCw
          className={`w-5 h-5 text-[#592C16] dark:text-[#EFC8AC] ${refreshing ? "animate-spin" : ""}`}
          style={refreshing ? undefined : { transform: `rotate(${pull * 4}deg)`, opacity: Math.min(1, pull / TRIGGER_PX) }}
        />
      </div>
    </div>
  );
}
