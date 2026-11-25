import { AuthProtection } from "@/components/auth/AuthProtection";
import { AUTH_ERRORS } from "@/components/auth/auth-errors";
import { authFormToken } from "@/lib/auth/auth-form.ts";
import { publicAuthSecurity } from "@/lib/auth/security-config.ts";
import { getTranslations } from "@/lib/i18n/server";
import { BrandLockup } from "@/components/ui/Brand";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { requestReset } from "./actions.ts";
import { isEmailProviderConfigured } from "@/lib/email/email-sender.ts";

// Message affiché après soumission : volontairement identique quelle que soit l'adresse saisie
// (anti-énumération, voir actions.ts). Le disclaimer ci-dessous est affiché à TOUT LE MONDE, avant
// même la soumission (il ne révèle donc rien sur une adresse en particulier), et reflète l'état RÉEL
// de la configuration email (isEmailProviderConfigured) — jamais un texte statique qui deviendrait
// faux le jour où Resend est réellement branché (voir CLAUDE.md : "ne pas générer de fausses
// fonctionnalités présentées comme fonctionnelles", dans les deux sens).
export default async function ForgotPasswordPage({ searchParams }: { searchParams: Promise<{ sent?: string; error?: string }> }) {
  const ui = await getTranslations();

  const { sent, error } = await searchParams;
  const token = await authFormToken("reset");
  const config = publicAuthSecurity();
  const emailConfigured = isEmailProviderConfigured();
  return (
    <div className="auth-page">
      <div className="auth-visual" style={{ ["--auth-visual" as string]: "url('/media/tools/paysagisme.webp')" } as React.CSSProperties}>
        <Link href="/" className="brand brand-auth" aria-label={ui("Real3DRender — accueil")}><BrandLockup width={188} priority /></Link>
        <div><h1>{ui("Ça arrive à tout le monde.")}</h1><p>{ui("Réinitialisez votre mot de passe en toute sécurité.")}</p></div>
      </div>
      <div className="auth-panel">
        {sent ? (
          <div className="auth-form">
            <p className="eyebrow">{ui("Vérifiez votre boîte mail")}</p>
            <h1>{ui("Email envoyé")}</h1>
            <p>{ui("Si un compte existe avec cette adresse, un email de réinitialisation vient de lui être envoyé.")}</p>
            <p className="auth-footer" style={{ marginTop: 24 }}><Link href="/connexion">{ui("Retour à la connexion")}</Link></p>
          </div>
        ) : (
          <form className="auth-form" action={requestReset}>
            <p className="eyebrow">{ui("Mot de passe oublié")}</p>
            <h1>{ui("Réinitialiser")}</h1>
            <p>{ui("Recevez un lien pour choisir un nouveau mot de passe.")}</p>
            <div className="field"><label htmlFor="reset-email">{ui("ADRESSE EMAIL")}</label><input id="reset-email" name="email" type="email" autoComplete="email" maxLength={254} required placeholder={ui("vous@entreprise.fr")} /></div>
            {error && <p className="upload-error" role="alert">{AUTH_ERRORS[error] || AUTH_ERRORS.SECURITY}</p>}
            <AuthProtection token={token} siteKey={config.turnstileSiteKey} purpose="reset" />
            <Button type="submit">{ui("Envoyer le lien ↗")}</Button>
            {!emailConfigured && <p className="upload-error" role="status" style={{ color: "var(--text-muted)" }}>{ui("L'envoi d'emails n'est pas encore configuré en production : cette fonctionnalité sera pleinement active dès qu'un fournisseur d'email sera connecté.")}</p>}
            <p className="auth-footer">{ui("Vous vous souvenez ? ")}<Link href="/connexion">{ui("Se connecter")}</Link></p>
          </form>
        )}
      </div>
    </div>
  );
}
