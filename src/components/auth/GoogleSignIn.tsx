import { getTranslations } from "@/lib/i18n/server";
import { startGoogle } from "@/app/connexion/google-actions.ts";
import { authFormToken } from "@/lib/auth/auth-form.ts";
import { publicAuthSecurity } from "@/lib/auth/security-config.ts";
import { AuthProtection } from "./AuthProtection";
import styles from "./auth-fields.module.css";

export async function GoogleSignIn({ link = false }: { link?: boolean }) {
  const ui = await getTranslations();
  const config = publicAuthSecurity();
  if (!config.googleEnabled) return null;
  return <form action={startGoogle} className={styles.google}>
    {link && <input type="hidden" name="link" value="1" />}
    <AuthProtection token={await authFormToken("google")} siteKey={config.turnstileSiteKey} purpose="google" />
    <button type="submit"><svg aria-hidden="true" width="20" height="20" viewBox="0 0 48 48"><path fill="#4285F4" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11c-.5 2.5-1.9 4.7-4 6.1v5.1h6.5c3.8-3.5 6.1-8.6 6.1-14.9Z"/><path fill="#34A853" d="M24 44c5.4 0 10-1.8 13.5-4.6L31 34.3c-1.8 1.2-4.1 1.9-7 1.9-5.2 0-9.7-3.5-11.3-8.1H6v5.2A20 20 0 0 0 24 44Z"/><path fill="#FBBC05" d="M12.7 28.1a12 12 0 0 1 0-8.2v-5.2H6a20 20 0 0 0 0 18.6Z"/><path fill="#EA4335" d="M24 11.8c3 0 5.7 1 7.8 3l5.8-5.8A19.6 19.6 0 0 0 24 4 20 20 0 0 0 6 14.7l6.7 5.2A12 12 0 0 1 24 11.8Z"/></svg>{ui(link ? "Associer mon compte Google" : "Continuer avec Google")}</button>
    {!link && <span className={styles.divider}>{ui("ou avec votre email")}</span>}
  </form>;
}
