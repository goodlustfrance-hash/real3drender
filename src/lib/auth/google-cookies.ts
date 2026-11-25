import { cookies } from "next/headers";
import { seal, unseal } from "./sealed-value.ts";
import type { GoogleIdentity, GoogleTransaction } from "./google-oauth.ts";

const secret = () => process.env.AUTH_SESSION_SECRET || "";
const names = { transaction: "r3d-google-oauth", identity: "r3d-google-signup" } as const;
export async function readGoogleCookie<K extends keyof typeof names>(kind: K) {
  const value = unseal<K extends "identity" ? GoogleIdentity : GoogleTransaction>((await cookies()).get(names[kind])?.value, secret(), names[kind]);
  return value && value.expires > Date.now() ? value : null;
}
export async function writeGoogleCookie(kind: keyof typeof names, value: GoogleIdentity | GoogleTransaction) {
  (await cookies()).set(names[kind], seal(value, secret(), names[kind]), { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 600 });
}
export async function clearGoogleCookie(kind: keyof typeof names) { (await cookies()).delete(names[kind]); }
