import { NextRequest, NextResponse } from "next/server";
import { createSession, getSession } from "@/lib/auth/session.ts";
import { userStore } from "@/lib/auth/user-store.ts";
import { authSecurityStore } from "@/lib/auth/security-config.ts";
import { exchangeGoogleCode, resolveGoogleAccount, validGoogleTransaction } from "@/lib/auth/google-oauth.ts";
import { clearGoogleCookie, readGoogleCookie, writeGoogleCookie } from "@/lib/auth/google-cookies.ts";
import { authClientKey, consumeAuthAttempt } from "@/lib/auth/auth-abuse.ts";
import { resolveAppUrl } from "@/lib/app-url.ts";

export const runtime = "nodejs";
const go = (path: string) => {
  const response = NextResponse.redirect(new URL(path, resolveAppUrl()));
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
};
export async function GET(request: NextRequest) {
  const tx = await readGoogleCookie("transaction");
  await clearGoogleCookie("transaction");
  await clearGoogleCookie("identity");
  if (!consumeAuthAttempt("google", authClientKey(request.headers))) return go("/connexion?error=RATE_LIMITED");
  if (!validGoogleTransaction(tx, request.nextUrl.searchParams.get("state"))) return go("/connexion?error=SECURITY");
  if (request.nextUrl.searchParams.has("error")) return go("/connexion?error=GOOGLE_CANCELLED");
  const code = request.nextUrl.searchParams.get("code"), config = authSecurityStore.read();
  if (!code || code.length > 4096 || !config.googleEnabled) return go("/connexion?error=GOOGLE_UNAVAILABLE");
  try {
    const identity = await exchangeGoogleCode(code, tx, config);
    if (tx.linkUserId) {
      const session = await getSession();
      if (!session || session.userId !== tx.linkUserId || !await userStore.linkGoogle(session.userId, identity.email, identity.sub)) return go("/parametres?google=error");
      return go("/parametres?google=linked");
    }
    const result = await resolveGoogleAccount(identity, userStore, process.env.AUTH_USER_EMAIL);
    if (result.kind === "denied") return go("/connexion?error=invalid");
    if (result.kind === "link-required") return go("/connexion?error=GOOGLE_LINK_REQUIRED");
    if (result.kind === "login") {
      await createSession({ userId: result.account.id, email: result.account.email });
      return go(await userStore.isEmailVerified(result.account.id) ? "/dashboard" : "/verification-requise");
    }
    await writeGoogleCookie("identity", identity);
    return go("/inscription?google=1");
  } catch {
    // Provider responses can contain tokens and personal data. Never log them.
    return go("/connexion?error=GOOGLE_FAILED");
  }
}
