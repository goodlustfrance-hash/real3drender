import { BrandLockup } from "@/components/ui/Brand";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { submitReset } from "./actions.ts";

const ERROR_MESSAGES: Record<string, string> = {
  INVALID: "Ce lien de réinitialisation est invalide ou a déjà été utilisé.",
  EXPIRED: "Ce lien de réinitialisation a expiré. Demandez-en un nouveau.",
  WEAK_PASSWORD: "Le mot de passe doit contenir au moins 8 caractères.",
};

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string; error?: string }> }) {
  const { token, error } = await searchParams;
  return (
    <div className="auth-page">
      <div className="auth-visual" style={{ ["--auth-visual" as string]: "url('/media/tools/piscine-terrasse.webp')" } as React.CSSProperties}>
        <Link href="/" className="brand brand-auth" aria-label="Real3DRender — accueil"><BrandLockup width={188} priority /></Link>
        <div><h1>Un nouveau départ.</h1><p>Choisissez un mot de passe pour retrouver votre espace.</p></div>
      </div>
      <div className="auth-panel">
        {token ? (
          <form className="auth-form" action={submitReset}>
            <p className="eyebrow">Nouveau mot de passe</p>
            <h1>Réinitialiser</h1>
            <p>Choisissez un nouveau mot de passe pour votre compte.</p>
            {error && <p className="upload-error" role="alert">{ERROR_MESSAGES[error] ?? "Une erreur est survenue."}</p>}
            <input type="hidden" name="token" value={token} />
            <div className="field"><label htmlFor="reset-password">NOUVEAU MOT DE PASSE</label><input id="reset-password" name="password" type="password" required minLength={8} placeholder="8 caractères minimum" /></div>
            <Button type="submit">Réinitialiser mon mot de passe ↗</Button>
          </form>
        ) : (
          <div className="auth-form">
            <p className="eyebrow">Lien manquant</p>
            <h1>Lien invalide</h1>
            <p>Ce lien de réinitialisation est incomplet. Redemandez-en un depuis la page dédiée.</p>
            <p className="auth-footer" style={{ marginTop: 24 }}><Link href="/mot-de-passe-oublie">Mot de passe oublié</Link></p>
          </div>
        )}
      </div>
    </div>
  );
}
