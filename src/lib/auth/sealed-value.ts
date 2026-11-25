import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

function key(secret: string, purpose: string) {
  if (secret.length < 32) throw new Error("AUTH_SECRET_REQUIRED");
  return createHash("sha256").update(`real3drender:${purpose}:`).update(secret).digest();
}
export function seal(value: unknown, secret: string, purpose: string): string {
  const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", key(secret, purpose), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
}
export function unseal<T>(value: string | undefined, secret: string, purpose: string): T | null {
  try {
    if (!value || value.length > 16000) return null;
    const bytes = Buffer.from(value, "base64url"), decipher = createDecipheriv("aes-256-gcm", key(secret, purpose), bytes.subarray(0, 12));
    decipher.setAuthTag(bytes.subarray(12, 28));
    return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8")) as T;
  } catch { return null; }
}
