import { Check, X } from "lucide-react";
import type { CheckInResult } from "../types";

const MILESTONES_FALLBACK = [7, 14, 21, 28, 30];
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
  onClose: () => void;
}

/** Home calendar box: this calendar month's days, ticked on the days the user opened the app. */
export function CheckInCalendarDialog({ data, onClose }: CheckInCalendarDialogProps) {
  const now = new Date();
  const [year, month] = data ? data.month.split("-").map(Number) : [now.getFullYear(), now.getMonth() + 1];
  const daysInMonth = data?.daysInMonth ?? new Date(year, month, 0).getDate();
  const firstWeekday = new Date(year, month - 1, 1).getDay();
  const todayStr = localDateString(now);
  const isCurrentMonth = todayStr.startsWith(`${year}-${String(month).padStart(2, "0")}`);
  const today = isCurrentMonth ? now.getDate() : 0;
  const checked = new Set(data?.days ?? []);
  const milestones = (data?.milestones ?? MILESTONES_FALLBACK).filter((m) => m <= daysInMonth);
  const daysVisited = data?.daysVisited ?? 0;
  const earned = data?.earnedThisMonth ?? 0;

  // Same box as Add Contact / Add Transaction: closes only with the X.
  return (
    <div className="fixed inset-0 z-50 backdrop-blur-sm bg-black/40 flex items-center justify-center px-6">
      <style>{`@keyframes modal-pop { 0% { transform: scale(0.82); opacity: 0; } 70% { transform: scale(1.04); } 100% { transform: scale(1); opacity: 1; } }`}</style>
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
          <p className="text-xs text-gray-500 dark:text-muted-foreground text-center px-5">
            Open the app on any {milestones.join(", ").replace(/, (\d+)$/, " & $1")} days this month to earn free fetches!
          </p>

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
                const isToday = day === today;
                const isMissed = !isChecked && isCurrentMonth && day < today;
                return (
                  <div
                    key={day}
                    className={`relative aspect-square rounded-xl border flex flex-col items-center justify-center ${
                      isToday
                        ? "border-[#592C16] dark:border-[#8A532B] bg-[#F5EDE6] dark:bg-[#592C16]/30"
                        : "border-gray-200 dark:border-border bg-gray-50 dark:bg-secondary"
                    } ${isMissed ? "opacity-40" : ""}`}
                  >
                    <span className={`text-[10px] leading-none ${isChecked ? "absolute top-1 left-1.5 text-gray-500 dark:text-muted-foreground" : "text-xs font-medium text-gray-700 dark:text-foreground"}`}>
                      {day}
                    </span>
                    {isChecked && <Check className="w-5 h-5 mt-1 text-[#E2725B] dark:text-[#FF6A00]" strokeWidth={3} />}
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
                    <span className="text-[10px] text-gray-500 dark:text-muted-foreground flex items-center gap-0.5">
                      {reached && <Check className="w-3 h-3 text-[#E2725B] dark:text-[#FF6A00]" strokeWidth={3} />}+1 fetch
                    </span>
                  </div>
                );
              })}
            </div>
            <p className="mt-3 text-xs text-center text-gray-500 dark:text-muted-foreground">
              {data ? (
                <>Fetches earned this month: <span className="font-semibold text-gray-900 dark:text-foreground">{earned} of {milestones.length}</span></>
              ) : (
                "Loading your check-ins…"
              )}
            </p>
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
