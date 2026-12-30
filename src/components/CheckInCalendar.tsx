import { useState } from "react";
import { X } from "lucide-react";
import type { CheckInResult } from "../types";

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["S", "M", "T", "W", "T", "F", "S"];

/** "YYYY-MM-DD" of a date in the device's own time zone (the check-in day). */
export function localDateString(d: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

interface CheckInCalendarDialogProps {
  /** This month's check-ins; null while loading or when it failed. */
  data: CheckInResult | null;
  /** The user tapped today's box: records the check-in; resolves false when it failed. */
  onCheckInToday?: () => Promise<boolean>;
  onClose: () => void;
}

/** Home calendar box: this calendar month's days, filled on the days the user checked in (tapped today). */
export function CheckInCalendarDialog({ data, onCheckInToday, onClose }: CheckInCalendarDialogProps) {
  const [checkingIn, setCheckingIn] = useState(false);
  const now = new Date();
  const [year, month] = data ? data.month.split("-").map(Number) : [now.getFullYear(), now.getMonth() + 1];
  const daysInMonth = data?.daysInMonth ?? new Date(year, month, 0).getDate();
  const firstWeekday = new Date(year, month - 1, 1).getDay();
  const todayStr = localDateString(now);
  const isCurrentMonth = todayStr.startsWith(`${year}-${String(month).padStart(2, "0")}`);
  const today = isCurrentMonth ? now.getDate() : 0;
  const checked = new Set(data?.days ?? []);
  // 7, 14, 21, 28 and the whole month (the server's list once loaded).
  const milestones = data?.milestones ?? (daysInMonth > 28 ? [7, 14, 21, 28, daysInMonth] : [7, 14, 21, 28]);
  const daysVisited = data?.daysVisited ?? 0;
  // Today waits for a tap (bounces and glows) once the month has loaded and today isn't checked yet.
  const canTapToday = !!data && today > 0 && !checked.has(today) && !checkingIn && !!onCheckInToday;
  const tapToday = async () => {
    if (!canTapToday) return;
    setCheckingIn(true);
    await onCheckInToday!();
    setCheckingIn(false);
  };

  // Same box as Add Contact / Add Transaction: closes only with the X.
  return (
    <div className="fixed inset-0 z-50 backdrop-blur-sm bg-black/40 flex items-center justify-center px-6">
      <style>{`@keyframes modal-pop { 0% { transform: scale(0.82); opacity: 0; } 70% { transform: scale(1.04); } 100% { transform: scale(1); opacity: 1; } }
@keyframes today-tap { 0%,100% { transform: translateY(0) scale(1); box-shadow: 0 0 0 0 rgba(226,114,91,0); } 50% { transform: translateY(-3px) scale(1.06); box-shadow: 0 0 10px 3px var(--tap-glow); } }`}</style>
      <div
        className="relative w-full max-w-[420px]"
        onClick={(e) => e.stopPropagation()}
        style={{ animation: "modal-pop 0.22s cubic-bezier(0.34,1.56,0.64,1) both" }}
      >
        <div
          className="bg-white dark:bg-card rounded-2xl w-full relative overflow-visible"
          style={{ boxShadow: "0 0 0 1.5px rgba(255,255,255,0.95), 0 0 28px 6px rgba(255,255,255,0.5), 0 8px 32px rgba(0,0,0,0.2)" }}
        >
          <button
            onClick={onClose}
            aria-label="Close"
            className="absolute z-20 w-8 h-8 rounded-full bg-white dark:bg-card shadow-lg border border-gray-100 dark:border-border flex items-center justify-center hover:bg-gray-50 dark:hover:bg-secondary transition-colors"
            style={{ top: "-12px", right: "-12px" }}
          >
            <X className="w-4 h-4 text-gray-500 dark:text-muted-foreground" />
          </button>

          <div className="px-5 pt-4 text-center">
            <h3 className="font-semibold text-gray-900 dark:text-foreground">Daily Check-in</h3>
          </div>
          <div className="h-px bg-gray-100 dark:bg-border mx-5 mt-3 mb-2" />

          <div className="px-5 pt-4 pb-5">
            {/* Month + progress */}
            <div className="flex items-center justify-between mb-3">
              <p className="text-sm font-semibold text-gray-900 dark:text-foreground">{MONTH_NAMES[month - 1]} {year}</p>
              <p className="text-xs text-gray-500 dark:text-muted-foreground">
                <span className="font-semibold text-gray-900 dark:text-foreground">{daysVisited}</span> / {daysInMonth} days
              </p>
            </div>

            {/* Weekday header */}
            <div className="grid grid-cols-7 gap-1.5 mb-1.5">
              {WEEKDAYS.map((w, i) => (
                <p key={i} className="text-[10px] text-center text-gray-400 dark:text-muted-foreground font-medium">{w}</p>
              ))}
            </div>

            {/* Days */}
            <div className="grid grid-cols-7 gap-1.5">
              {Array.from({ length: firstWeekday }).map((_, i) => <div key={`blank-${i}`} />)}
              {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((day) => {
                const isChecked = checked.has(day);
                const isTapTarget = day === today && canTapToday;
                const isMissed = !isChecked && isCurrentMonth && day < today;
                const boxClass = `relative aspect-square rounded-xl border flex flex-col items-center justify-center ${
                  isChecked
                    ? "border-[#E2725B]/60 dark:border-[#FF6A00]/60 bg-[#E2725B]/10 dark:bg-[#FF6A00]/10"
                    : "border-gray-200 dark:border-border bg-gray-50 dark:bg-secondary"
                } ${isMissed ? "opacity-40" : ""}`;
                const content = (
                  <>
                    <span className={`text-xs leading-none ${isChecked ? "font-bold text-[#E2725B] dark:text-[#FF6A00]" : "font-medium text-gray-700 dark:text-foreground"}`}>
                      {day}
                    </span>
                  </>
                );
                // Today, not checked in yet: a grey box like the upcoming days that bounces and glows until tapped.
                return isTapTarget ? (
                  <button
                    key={day}
                    type="button"
                    onClick={tapToday}
                    aria-label={`Check in for today, ${day}`}
                    className={`${boxClass} cursor-pointer [--tap-glow:rgba(226,114,91,0.55)] dark:[--tap-glow:rgba(255,106,0,0.6)]`}
                    style={{ animation: "today-tap 1.1s ease-in-out infinite" }}
                  >
                    {content}
                  </button>
                ) : (
                  <div key={day} className={`${boxClass} ${day === today && checkingIn ? "opacity-60" : ""}`}>
                    {content}
                  </div>
                );
              })}
            </div>

            {/* Milestones */}
            <div className="mt-4 flex items-center justify-between gap-1.5">
              {milestones.map((m) => {
                const reached = daysVisited >= m;
                return (
                  <div
                    key={m}
                    className={`flex-1 rounded-xl border py-1.5 flex flex-col items-center ${
                      reached ? "border-[#E2725B]/60 dark:border-[#FF6A00]/60 bg-[#E2725B]/10 dark:bg-[#FF6A00]/10" : "border-gray-200 dark:border-border bg-gray-50 dark:bg-secondary"
                    }`}
                  >
                    <span className={`text-xs font-semibold ${reached ? "text-[#E2725B] dark:text-[#FF6A00]" : "text-gray-700 dark:text-foreground"}`}>{m} days</span>
                    <span className={`text-[10px] ${reached ? "font-bold text-[#E2725B] dark:text-[#FF6A00]" : "text-gray-500 dark:text-muted-foreground"}`}>
                      +1 fetch
                    </span>
                  </div>
                );
              })}
            </div>
            <p className="mt-3 text-xs text-center text-gray-500 dark:text-muted-foreground">Non-Consecutive Streaks</p>
          </div>
        </div>
      </div>
    </div>
  );
}

interface CheckInRewardDialogProps {
  result: CheckInResult;
  onClose: () => void;
}

/** Celebration when a check-in reaches a milestone (earnedNow > 0). */
export function CheckInRewardDialog({ result, onClose }: CheckInRewardDialogProps) {
  const fetchWord = (n: number) => (n === 1 ? "fetch" : "fetches");
  const toNext = result.nextMilestone !== null ? result.nextMilestone - result.daysVisited : null;
  return (
    <div className="fixed inset-0 z-50 backdrop-blur-sm bg-black/40 flex items-center justify-center px-6" onClick={onClose}>
      <style>{`@keyframes modal-pop { 0% { transform: scale(0.82); opacity: 0; } 70% { transform: scale(1.04); } 100% { transform: scale(1); opacity: 1; } }
@keyframes reward-bounce { 0%,100% { transform: translateY(0) scale(1); } 50% { transform: translateY(-6px) scale(1.08); } }`}</style>
      <div
        className="relative w-full max-w-[360px]"
        onClick={(e) => e.stopPropagation()}
        style={{ animation: "modal-pop 0.3s cubic-bezier(0.34,1.56,0.64,1) both" }}
      >
        <div
          className="bg-white dark:bg-card rounded-2xl w-full px-6 pt-6 pb-5 text-center"
          style={{ boxShadow: "0 0 0 1.5px rgba(255,255,255,0.95), 0 0 28px 6px rgba(255,255,255,0.5), 0 8px 32px rgba(0,0,0,0.2)" }}
        >
          <div className="text-5xl" style={{ animation: "reward-bounce 1.2s ease-in-out infinite" }} aria-hidden="true">🎉</div>
          <h3 className="mt-3 text-lg font-semibold text-gray-900 dark:text-foreground">Congratulations!</h3>
          <p className="mt-1 text-sm text-gray-700 dark:text-foreground">
            You earned <span className="font-bold text-[#E2725B] dark:text-[#FF6A00]">{result.earnedNow} free {fetchWord(result.earnedNow)}</span>!
          </p>
          <p className="mt-2 text-xs text-gray-500 dark:text-muted-foreground leading-relaxed">
            You checked in on {result.daysVisited} days this month and have earned {result.earnedThisMonth} {fetchWord(result.earnedThisMonth)} so far.
            {toNext !== null && <> Check in on {toNext} more {toNext === 1 ? "day" : "days"} to earn the next one.</>}
          </p>
          <button
            onClick={onClose}
            className="mt-5 w-full h-11 rounded-full text-white text-sm font-semibold shadow-md"
            style={{ background: "linear-gradient(to right, #592C16, #8A532B)" }}
          >
            Awesome!
          </button>
        </div>
      </div>
    </div>
  );
}

interface CheckInLockedDialogProps {
  onClose: () => void;
}

/** Shown instead of the calendar while a brand-new account still has first steps (onboarding) left. */
export function CheckInLockedDialog({ onClose }: CheckInLockedDialogProps) {
  return (
    <div className="fixed inset-0 z-50 backdrop-blur-sm bg-black/40 flex items-center justify-center px-6" onClick={onClose}>
      <style>{`@keyframes modal-pop { 0% { transform: scale(0.82); opacity: 0; } 70% { transform: scale(1.04); } 100% { transform: scale(1); opacity: 1; } }`}</style>
      <div
        className="relative w-full max-w-[360px]"
        onClick={(e) => e.stopPropagation()}
        style={{ animation: "modal-pop 0.3s cubic-bezier(0.34,1.56,0.64,1) both" }}
      >
        <div
          className="bg-white dark:bg-card rounded-2xl w-full px-6 pt-6 pb-5 text-center"
          style={{ boxShadow: "0 0 0 1.5px rgba(255,255,255,0.95), 0 0 28px 6px rgba(255,255,255,0.5), 0 8px 32px rgba(0,0,0,0.2)" }}
        >
          <h3 className="text-lg font-semibold text-gray-900 dark:text-foreground">Daily Check-in</h3>
          <p className="mt-2 text-sm text-gray-700 dark:text-foreground leading-relaxed">
            Complete all the on-boarding steps to start your daily check-in streaks!
          </p>
          <button
            onClick={onClose}
            className="mt-5 w-full h-11 rounded-full text-white text-sm font-semibold shadow-md"
            style={{ background: "linear-gradient(to right, #592C16, #8A532B)" }}
          >
            Okay
          </button>
        </div>
      </div>
    </div>
  );
}
