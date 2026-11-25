import { PasswordInput } from "@/components/auth/PasswordInput";
import { getTranslations } from "@/lib/i18n/server";
import { BrandLockup } from "@/components/ui/Brand";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { submitReset } from "./actions.ts";

const ERROR_MESSAGES: Record<string, string> = {
  INVALID: "Ce lien de réinitialisation est invalide ou a déjà été utilisé.",
  EXPIRED: "Ce lien de réinitialisation a expiré. Demandez-en un nouveau.",
  WEAK_PASSWORD: "Le mot de passe doit contenir entre 8 et 128 caractères.",
};

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string; error?: string }> }) {
  const ui = await getTranslations();

  const { token, error } = await searchParams;
  return (
    <div className="auth-page">
      <div className="auth-visual" style={{ ["--auth-visual" as string]: "url('/media/tools/piscine-terrasse.webp')" } as React.CSSProperties}>
        <Link href="/" className="brand brand-auth" aria-label={ui("Real3DRender — accueil")}><BrandLockup width={188} priority /></Link>
        <div><h1>{ui("Un nouveau départ.")}</h1><p>{ui("Choisissez un mot de passe pour retrouver votre espace.")}</p></div>
      </div>
      <div className="auth-panel">
        {token ? (
          <form className="auth-form" action={submitReset}>
            <p className="eyebrow">{ui("Nouveau mot de passe")}</p>
            <h1>{ui("Réinitialiser")}</h1>
            <p>{ui("Choisissez un nouveau mot de passe pour votre compte.")}</p>
            {error && <p className="upload-error" role="alert">{ui(ERROR_MESSAGES[error] ?? "Une erreur est survenue.")}</p>}
            <input type="hidden" name="token" value={token} />
            <div className="field"><label htmlFor="reset-password">{ui("NOUVEAU MOT DE PASSE")}</label><PasswordInput id="reset-password" name="password" required minLength={8} maxLength={128} autoComplete="new-password" placeholder={ui("8 caractères minimum")} /></div>
            <Button type="submit">{ui("Réinitialiser mon mot de passe ↗")}</Button>
          </form>
        ) : (
          <div className="auth-form">
            <p className="eyebrow">{ui("Lien manquant")}</p>
            <h1>{ui("Lien invalide")}</h1>
            <p>{ui("Ce lien de réinitialisation est incomplet. Redemandez-en un depuis la page dédiée.")}</p>
            <p className="auth-footer" style={{ marginTop: 24 }}><Link href="/mot-de-passe-oublie">{ui("Mot de passe oublié")}</Link></p>
          </div>
        )}
      </div>
    </div>
  );
}
