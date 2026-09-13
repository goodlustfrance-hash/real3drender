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
export default async function ForgotPasswordPage({ searchParams }: { searchParams: Promise<{ sent?: string }> }) {
  const { sent } = await searchParams;
  const emailConfigured = isEmailProviderConfigured();
  return (
    <div className="auth-page">
      <div className="auth-visual" style={{ ["--auth-visual" as string]: "url('/media/tools/paysagisme.webp')" } as React.CSSProperties}>
        <Link href="/" className="brand brand-auth" aria-label="Real3DRender — accueil"><BrandLockup width={188} priority /></Link>
        <div><h1>Ça arrive à tout le monde.</h1><p>Réinitialisez votre mot de passe en toute sécurité.</p></div>
      </div>
      <div className="auth-panel">
        {sent ? (
          <div className="auth-form">
            <p className="eyebrow">Vérifiez votre boîte mail</p>
            <h1>Email envoyé</h1>
            <p>Si un compte existe avec cette adresse, un email de réinitialisation vient de lui être envoyé.</p>
            <p className="auth-footer" style={{ marginTop: 24 }}><Link href="/connexion">Retour à la connexion</Link></p>
          </div>
        ) : (
          <form className="auth-form" action={requestReset}>
            <p className="eyebrow">Mot de passe oublié</p>
            <h1>Réinitialiser</h1>
            <p>Recevez un lien pour choisir un nouveau mot de passe.</p>
            <div className="field"><label htmlFor="reset-email">ADRESSE EMAIL</label><input id="reset-email" name="email" type="email" required placeholder="vous@entreprise.fr" /></div>
            <Button type="submit">Envoyer le lien ↗</Button>
            {!emailConfigured && <p className="upload-error" role="status" style={{ color: "var(--text-muted)" }}>L&apos;envoi d&apos;emails n&apos;est pas encore configuré en production : cette fonctionnalité sera pleinement active dès qu&apos;un fournisseur d&apos;email sera connecté.</p>}
            <p className="auth-footer">Vous vous souvenez ? <Link href="/connexion">Se connecter</Link></p>
          </form>
        )}
      </div>
    </div>
  );
}
