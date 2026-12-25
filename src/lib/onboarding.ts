/**
 * First-steps guide for brand-new accounts, shown through the Home bell:
 *   1. "wallet": no wallet address yet. Bell ripples + dot and shows WALLET message until an
 *      address is saved; after the bell was opened once, the Settings tab ripples too.
 *   2. "contact": address saved. Home tab ripples until tapped; bell ripples + dot and shows the
 *      CONTACT message until the first contact is saved; once the bell was opened, Add Contact
 *      ripples until the first contact is saved.
 *   3. "transaction": first contact saved, no entry yet. Home tab ripples again until tapped; bell
 *      ripples + dot and shows the TRANSACTION message until the first transaction or payment;
 *      once the bell was opened, Add Transaction and the Pay button ripple until then.
 * The bell ripples (and wiggles) only until it is opened for the current message; its dot stays
 * until that step is done.
 * Progress is kept per user in localStorage. Accounts created before ONBOARDING_START never see it.
 */

/** Accounts created before this moment are existing users: no guide. */
export const ONBOARDING_START = Date.parse("2026-12-20T00:00:00+05:30");

export interface OnboardingProgress {
  /** The bell was opened while the wallet message showed (starts the Settings-tab ripple). */
  walletBellOpened: boolean;
  /** The Home tab was tapped after the address was saved (stops the Home-tab ripple). */
  homeTapped: boolean;
  /** The bell was opened while the contact message showed (starts the Add Contact ripple). */
  contactSeen: boolean;
  /** Add Contact on Home was tapped (kept for older saved progress; the ripple now stays until a contact is saved). */
  addContactTapped: boolean;
  /** The Home tab was tapped after the first contact was saved (stops the second Home-tab ripple). */
  homeTappedAfterContact: boolean;
  /** The bell was opened while the transaction message showed (starts the Add Transaction / Pay ripple). */
  transactionSeen: boolean;
  /** The wallet address info box was opened automatically once (Settings → Profile, step 1). */
  walletInfoShown: boolean;
}

const EMPTY: OnboardingProgress = { walletBellOpened: false, homeTapped: false, contactSeen: false, addContactTapped: false, homeTappedAfterContact: false, transactionSeen: false, walletInfoShown: false };

const key = (userId: string) => `bk_onboarding_${userId}`;

export function loadOnboarding(userId: string | undefined): OnboardingProgress {
  if (!userId) return EMPTY;
  try {
    const raw = localStorage.getItem(key(userId));
    return raw ? { ...EMPTY, ...JSON.parse(raw) } : EMPTY;
  } catch {
    return EMPTY;
  }
}

export function saveOnboarding(userId: string | undefined, progress: OnboardingProgress): void {
  if (!userId) return;
  try {
    localStorage.setItem(key(userId), JSON.stringify(progress));
  } catch {
    // Storage blocked: progress lasts for this visit only.
  }
}

export function isBrandNewAccount(createdAt: string | undefined): boolean {
  const t = createdAt ? Date.parse(createdAt) : NaN;
  return !isNaN(t) && t >= ONBOARDING_START;
}

export type OnboardingMessage = "wallet" | "contact" | "transaction" | null;
