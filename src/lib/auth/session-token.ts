import { createHmac, timingSafeEqual } from "node:crypto";

export interface SessionPayload { userId: string; email: string; issuedAt: number; expiresAt: number; }

function base64UrlEncode(input: string): string { return Buffer.from(input, "utf8").toString("base64url"); }

function sign(body: string, secret: string): string { return createHmac("sha256", secret).update(body).digest("base64url"); }

export function signSessionToken(payload: SessionPayload, secret: string): string {
  const body = base64UrlEncode(JSON.stringify(payload));
  return `${body}.${sign(body, secret)}`;
}

function isSessionPayload(value: unknown): value is SessionPayload {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return typeof candidate.userId === "string" && typeof candidate.email === "string" && typeof candidate.issuedAt === "number" && typeof candidate.expiresAt === "number";
}

// Un jeton falsifié ou expiré est traité exactement comme une absence de session : aucune
// distinction n'est faite pour éviter de renseigner un attaquant sur la cause du rejet.
export function verifySessionToken(token: string, secret: string, now: number = Date.now()): SessionPayload | null {
  const separatorIndex = token.indexOf(".");
  if (separatorIndex <= 0) return null;
  const body = token.slice(0, separatorIndex);
  const signature = token.slice(separatorIndex + 1);
  const expectedSignature = sign(body, secret);
  const expectedBuffer = Buffer.from(expectedSignature, "base64url");
  const signatureBuffer = Buffer.from(signature, "base64url");
  if (expectedBuffer.length !== signatureBuffer.length || !timingSafeEqual(expectedBuffer, signatureBuffer)) return null;
  let payload: unknown;
  try { payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")); }
  catch { return null; }
  if (!isSessionPayload(payload) || payload.expiresAt <= now) return null;
  return payload;
}
