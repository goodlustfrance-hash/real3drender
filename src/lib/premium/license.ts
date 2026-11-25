export const PREMIUM_ANALYSIS_MODEL = "gpt-6-astra";
export interface PremiumLicenseTerms { label: string; expiresAt: string; monthlyAnalyses: number }
export interface PremiumLicense extends PremiumLicenseTerms { updatedAt: string; updatedBy: string; revoked: boolean }
export interface PremiumLicenseView {
  license: PremiumLicense | null;
  status: "active" | "expired" | "revoked" | "none";
  period: string;
  used: number;
  reserved: number;
  remaining: number;
}

/** Commercial access is set by the administrator, never inferred from an account's profession. */
export function validateLicenseTerms(raw: unknown, now: number): PremiumLicenseTerms | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  if (typeof value.label !== "string" || !value.label.trim() || value.label.trim().length > 80) return null;
  if (typeof value.expiresAt !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(value.expiresAt)) return null;
  const expiry = Date.parse(value.expiresAt);
  if (!Number.isFinite(expiry) || expiry <= now) return null;
  if (typeof value.monthlyAnalyses !== "number" || !Number.isInteger(value.monthlyAnalyses) || value.monthlyAnalyses < 1 || value.monthlyAnalyses > 1000) return null;
  return { label: value.label.trim(), expiresAt: new Date(expiry).toISOString(), monthlyAnalyses: value.monthlyAnalyses };
}
