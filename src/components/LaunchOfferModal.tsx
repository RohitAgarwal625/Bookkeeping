import { useState } from "react";
import { X, Check } from "lucide-react";

/** localStorage flag: the user ticked "Do not show again" and closed the launch offer (✕ or Stock-Up). */
const HIDE_LAUNCH_OFFER_KEY = "bk_hide_launch_offer";
export const isLaunchOfferHidden = () => {
  try { return localStorage.getItem(HIDE_LAUNCH_OFFER_KEY) === "1"; } catch { return false; }
};

interface LaunchOfferModalProps {
  /** Opens the Top-Up sheet (the offer closes first). */
  onStockUp: () => void;
  onClose: () => void;
}

/** Balloons, ribbons and a party cap drawn in the app's gold, terracotta and brown. */
function Celebration() {
  return (
    <svg viewBox="0 0 260 96" className="w-full h-24" aria-hidden="true">
      {/* Ribbons */}
      <path d="M8 22 C 30 6, 44 38, 66 20 S 100 30, 108 14" fill="none" stroke="#E9C46A" strokeWidth="3" strokeLinecap="round" />
      <path d="M152 14 C 164 34, 190 4, 206 22 S 238 10, 252 26" fill="none" stroke="#B55A38" strokeWidth="3" strokeLinecap="round" />
      <path d="M14 70 C 24 58, 36 80, 48 66" fill="none" stroke="#B55A38" strokeWidth="2.5" strokeLinecap="round" />
      <path d="M212 70 C 224 82, 234 58, 248 70" fill="none" stroke="#E9C46A" strokeWidth="2.5" strokeLinecap="round" />
      {/* Confetti */}
      <circle cx="96" cy="40" r="2.5" fill="#B55A38" />
      <circle cx="168" cy="44" r="2.5" fill="#E9C46A" />
      <circle cx="120" cy="10" r="2" fill="#8A532B" />
      <circle cx="146" cy="8" r="2" fill="#B55A38" />
      <rect x="80" y="62" width="5" height="5" rx="1" transform="rotate(25 82 64)" fill="#E9C46A" />
      <rect x="176" y="66" width="5" height="5" rx="1" transform="rotate(-20 178 68)" fill="#8A532B" />
      {/* Balloons, left */}
      <path d="M40 58 C 42 70, 36 78, 42 92" fill="none" stroke="#C9A68C" strokeWidth="1.2" />
      <ellipse cx="40" cy="40" rx="13" ry="16" fill="#B55A38" />
      <path d="M37 56 L 40 59 L 43 56 Z" fill="#B55A38" />
      <ellipse cx="35" cy="33" rx="3" ry="5" fill="#fff" opacity="0.35" />
      <path d="M66 62 C 64 74, 70 80, 64 92" fill="none" stroke="#C9A68C" strokeWidth="1.2" />
      <ellipse cx="66" cy="46" rx="11" ry="14" fill="#E9C46A" />
      <path d="M63 60 L 66 63 L 69 60 Z" fill="#E9C46A" />
      <ellipse cx="62" cy="40" rx="2.5" ry="4" fill="#fff" opacity="0.45" />
      {/* Balloons, right */}
      <path d="M220 58 C 218 70, 224 78, 218 92" fill="none" stroke="#C9A68C" strokeWidth="1.2" />
      <ellipse cx="220" cy="40" rx="13" ry="16" fill="#E9C46A" />
      <path d="M217 56 L 220 59 L 223 56 Z" fill="#E9C46A" />
      <ellipse cx="215" cy="33" rx="3" ry="5" fill="#fff" opacity="0.45" />
      <path d="M194 62 C 196 74, 190 80, 196 92" fill="none" stroke="#C9A68C" strokeWidth="1.2" />
      <ellipse cx="194" cy="46" rx="11" ry="14" fill="#8A532B" />
      <path d="M191 60 L 194 63 L 197 60 Z" fill="#8A532B" />
      <ellipse cx="190" cy="40" rx="2.5" ry="4" fill="#fff" opacity="0.3" />
      {/* Party cap */}
      <path d="M130 18 L 108 86 L 152 86 Z" fill="#592C16" />
      <path d="M122.5 41 L 137.5 41 L 140.6 50.5 L 119.4 50.5 Z" fill="#E9C46A" />
      <path d="M115.6 62 L 144.4 62 L 147.5 71.5 L 112.5 71.5 Z" fill="#B55A38" />
      <circle cx="130" cy="16" r="6" fill="#E9C46A" />
      <ellipse cx="130" cy="87" rx="24" ry="4" fill="#8A532B" />
    </svg>
  );
}

/** Confetti that bursts out of the balloons once when the offer appears, in the app's gold, terracotta and browns. */
const BURST_COLORS = ["#E9C46A", "#B55A38", "#8A532B", "#592C16", "#EFC8AC"];
const BURST_PIECES = Array.from({ length: 34 }, (_, i) => {
  const angle = (i / 34) * Math.PI * 2 + ((i * 7) % 5) * 0.06;
  const dist = 120 + ((i * 37) % 110);
  return {
    dx: Math.round(Math.cos(angle) * dist * 1.25),
    dy: Math.round(Math.sin(angle) * dist),
    rot: ((i * 83) % 540) - 270,
    color: BURST_COLORS[i % BURST_COLORS.length],
    shape: i % 3, // 0 square, 1 dot, 2 streamer
    delay: (i % 4) * 35,
    duration: 1000 + ((i * 53) % 400),
  };
});

function LaunchBurst() {
  return (
    <div className="launch-burst pointer-events-none absolute left-1/2 z-30" style={{ top: "64px", width: 0, height: 0 }} aria-hidden="true">
      <span
        className="absolute rounded-full border-[3px] border-[#E9C46A]"
        style={{ left: -40, top: -40, width: 80, height: 80, animation: "launch-ring 0.6s ease-out 0.12s both" }}
      />
      {BURST_PIECES.map((b, i) => (
        <span
          key={i}
          className={`absolute ${b.shape === 1 ? "rounded-full" : "rounded-[2px]"}`}
          style={{
            left: 0,
            top: 0,
            width: b.shape === 2 ? 4 : 8,
            height: b.shape === 2 ? 14 : 8,
            background: b.color,
            ["--dx" as string]: `${b.dx}px`,
            ["--dy" as string]: `${b.dy}px`,
            ["--r" as string]: `${b.rot}deg`,
            animation: `launch-confetti ${b.duration}ms cubic-bezier(0.15, 0.7, 0.3, 1) ${120 + b.delay}ms both`,
          }}
        />
      ))}
    </div>
  );
}

/**
 * Launch offer on the Automatic screen (select-a-pioneer step). Closes only with ✕ or Stock-Up;
 * tapping outside does nothing. "Do not show again" takes effect when it is ticked and the offer closes.
 */
export function LaunchOfferModal({ onStockUp, onClose }: LaunchOfferModalProps) {
  const [hideTicked, setHideTicked] = useState(false);
  const saveChoice = () => {
    if (hideTicked) {
      try { localStorage.setItem(HIDE_LAUNCH_OFFER_KEY, "1"); } catch { /* storage blocked: just continue */ }
    }
  };

  return (
    <div className="fixed inset-0 z-[110] backdrop-blur-sm bg-black/40 flex items-center justify-center px-6">
      <style>{`@keyframes launch-pop { 0% { transform: scale(0.82); opacity: 0; } 70% { transform: scale(1.04); } 100% { transform: scale(1); opacity: 1; } }
@keyframes launch-confetti { 0% { transform: translate(-50%, -50%) scale(0.3) rotate(0deg); opacity: 1; } 65% { opacity: 1; } 100% { transform: translate(-50%, -50%) translate(var(--dx), calc(var(--dy) + 70px)) scale(1) rotate(var(--r)); opacity: 0; } }
@keyframes launch-ring { 0% { transform: scale(0.2); opacity: 0.8; } 100% { transform: scale(2.6); opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .launch-burst { display: none; } }`}</style>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Launch offer"
        className="relative w-full max-w-[420px]"
        style={{ animation: "launch-pop 0.22s cubic-bezier(0.34,1.56,0.64,1) both" }}
      >
        <div
          className="bg-white dark:bg-card rounded-2xl w-full relative overflow-visible px-6 pt-4 pb-6 text-center"
          style={{ boxShadow: "0 0 0 1.5px rgba(255,255,255,0.95), 0 0 28px 6px rgba(255,255,255,0.5), 0 8px 32px rgba(0,0,0,0.2)" }}
        >
          {/* ✕ on the top-right outer corner */}
          <button
            type="button"
            aria-label="Close"
            onClick={() => { saveChoice(); onClose(); }}
            className="absolute z-20 w-8 h-8 rounded-full bg-white dark:bg-card shadow-lg border border-gray-100 dark:border-border flex items-center justify-center hover:bg-gray-50 dark:hover:bg-secondary transition-colors"
            style={{ top: "-12px", right: "-12px" }}
          >
            <X className="w-4 h-4 text-gray-500 dark:text-muted-foreground" />
          </button>

          <Celebration />
          <LaunchBurst />

          <h3 className="mt-2 text-xl font-bold italic leading-snug text-gray-900 dark:text-foreground">Celebrate Our Launch</h3>
          <p className="mt-1 text-base font-bold leading-snug text-gray-900 dark:text-foreground">
            Score fetches credits at our lowest prices!
          </p>

          <p className="mt-4 text-sm font-bold text-[#B55A38]">The good part?</p>
          <p className="mt-1 text-sm text-gray-600 dark:text-muted-foreground" style={{ lineHeight: 1.6 }}>
            Stock up now and use them whenever you need—your credits never expire.
          </p>

          <p className="mt-4 text-sm font-bold text-[#B55A38]">The best part?</p>
          <p className="mt-1 text-sm text-gray-600 dark:text-muted-foreground" style={{ lineHeight: 1.6 }}>
            If you don&rsquo;t use any, you can request a full refund, hassle-free.
          </p>

          {/* Do not show again: saved when ticked and the offer closes (✕ or Stock-Up) */}
          <label className="mt-5 mb-4 flex items-center justify-center gap-2.5 cursor-pointer select-none">
            <input type="checkbox" checked={hideTicked} onChange={(e) => setHideTicked(e.target.checked)} className="sr-only" />
            <span
              aria-hidden="true"
              className={`w-5 h-5 rounded-md border-2 flex items-center justify-center flex-shrink-0 transition-colors ${hideTicked ? "border-[#B55A38] bg-[#B55A38]/10" : "border-gray-300 dark:border-border bg-white dark:bg-transparent"}`}
            >
              {hideTicked && <Check className="w-3.5 h-3.5 text-[#B55A38]" strokeWidth={3.5} />}
            </span>
            <span className="text-sm font-medium text-gray-700 dark:text-gray-300">Do not show again</span>
          </label>

          <button
            type="button"
            onClick={() => { saveChoice(); onStockUp(); }}
            className="w-full text-white"
            style={{ minHeight: "48px", borderRadius: "9999px", fontWeight: 700, background: "linear-gradient(to right, #592C16, #8A532B)", boxShadow: "0 6px 24px rgba(89,44,22,0.35)" }}
          >
            Stock-Up
          </button>
        </div>
      </div>
    </div>
  );
}
