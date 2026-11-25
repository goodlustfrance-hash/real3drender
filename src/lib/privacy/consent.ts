export const CONSENT_STORAGE_KEY = "real3d-cookie-consent";
export const CONSENT_MAX_AGE_MS = 180 * 24 * 60 * 60 * 1000;
export type ConsentChoice = "accepted" | "rejected";

export interface ConsentRecord {
  version: 1;
  policy: string;
  choice: ConsentChoice;
  savedAt: number;
  expiresAt: number;
}

export function makeConsent(choice: ConsentChoice, policy: string, now = Date.now()): ConsentRecord {
  return { version: 1, policy, choice, savedAt: now, expiresAt: now + CONSENT_MAX_AGE_MS };
}

/** Missing, outdated, malformed or expired preferences always deny optional tracking. */
export function readConsent(raw: string | null, policy: string, now = Date.now()): ConsentRecord | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<ConsentRecord> | null;
    if (!value || value.version !== 1 || value.policy !== policy ||
        !["accepted", "rejected"].includes(value.choice ?? "") ||
        typeof value.savedAt !== "number" || !Number.isFinite(value.savedAt) || value.savedAt > now ||
        typeof value.expiresAt !== "number" || !Number.isFinite(value.expiresAt) ||
        value.expiresAt <= now || value.expiresAt <= value.savedAt ||
        value.expiresAt - value.savedAt > CONSENT_MAX_AGE_MS) return null;
    return value as ConsentRecord;
  } catch { return null; }
}
