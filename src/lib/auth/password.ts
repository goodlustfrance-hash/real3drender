import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

const SALT_BYTES = 16;
const KEY_LENGTH = 64;

// Format de stockage volontairement simple ("sel:hachage" en hexadécimal) : aucune dépendance
// externe (bcrypt/argon2) n'est nécessaire, scrypt fait partie du runtime Node.
export function hashPassword(password: string): string {
  const salt = randomBytes(SALT_BYTES);
  const derived = scryptSync(password, salt, KEY_LENGTH);
  return `${salt.toString("hex")}:${derived.toString("hex")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const separatorIndex = stored.indexOf(":");
  if (separatorIndex <= 0) return false;
  const salt = Buffer.from(stored.slice(0, separatorIndex), "hex");
  const expected = Buffer.from(stored.slice(separatorIndex + 1), "hex");
  if (salt.length === 0 || expected.length === 0) return false;
  const derived = scryptSync(password, salt, expected.length);
  return timingSafeEqual(derived, expected);
}
