import { getTranslations } from "@/lib/i18n/server";
import { BrandLockup } from "@/components/ui/Brand";
import Link from "next/link";
import { confirmEmailVerification } from "@/lib/auth/users.ts";

// Page publique (pas de session requise : le lien lui-même, signé et expirable, est la preuve
// d'identité — voir action-token.ts). La confirmation a lieu directement dans ce Server Component,
// aucune Server Action nécessaire (aucune saisie utilisateur, juste le token de l'URL).
export default async function VerifyEmailPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const ui = await getTranslations();

  const { token } = await searchParams;
  const outcome = token ? await confirmEmailVerification(token) : { ok: false as const, reason: "INVALID" as const };

  const message = outcome.ok
    ? "Votre adresse email est confirmée. Toutes les fonctionnalités de Real3DRender sont désormais disponibles."
    : outcome.reason === "EXPIRED"
      ? "Ce lien de vérification a expiré. Connectez-vous puis demandez-en un nouveau depuis l'écran de vérification."
      : "Ce lien de vérification est invalide ou a déjà été utilisé.";

  return (
    <div className="auth-page">
      <div className="auth-visual" style={{ ["--auth-visual" as string]: "url('/media/tools/facade.webp')" } as React.CSSProperties}>
        <Link href="/" className="brand brand-auth" aria-label={ui("Real3DRender — accueil")}><BrandLockup width={188} priority /></Link>
        <div><h1>{ui("Une dernière étape.")}</h1><p>{ui("La confirmation de votre email sécurise votre espace.")}</p></div>
      </div>
      <div className="auth-panel">
        <div className="auth-form">
          <p className="eyebrow">{ui("Vérification d'email")}</p>
          <h1>{ui(outcome.ok ? "Email confirmé" : "Vérification impossible")}</h1>
          <p className={outcome.ok ? "auth-success" : "upload-error"} role={outcome.ok ? undefined : "alert"}>{ui(message)}</p>
          <Link href={outcome.ok ? "/dashboard" : "/verification-requise"} className="button button-primary">{ui(outcome.ok ? "Accéder à mon espace ↗" : "Renvoyer un lien ↗")}</Link>
        </div>
      </div>
    </div>
  );
}
