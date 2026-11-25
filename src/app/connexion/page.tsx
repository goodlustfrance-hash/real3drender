import Image from "next/image";
import { getTranslations } from "@/lib/i18n/server";
import { BrandLockup } from "@/components/ui/Brand";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { PasswordInput } from "@/components/auth/PasswordInput";
import { AuthProtection } from "@/components/auth/AuthProtection";
import { GoogleSignIn } from "@/components/auth/GoogleSignIn";
import { AUTH_ERRORS } from "@/components/auth/auth-errors";
import { authFormToken } from "@/lib/auth/auth-form.ts";
import { publicAuthSecurity } from "@/lib/auth/security-config.ts";
import { login } from "./actions.ts";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; reset?: string }> }) {
  const ui = await getTranslations();

  const { error, reset } = await searchParams;
  const config = publicAuthSecurity();
  const token = await authFormToken("login");
  return <div className="auth-page"><div className="auth-visual auth-visual-premium"><div className="auth-premium-media" aria-hidden="true"><Image src="/media/premium/auth-villa-premium-v1.webp" alt="" fill sizes="(max-width: 800px) 100vw, 50vw" loading="eager" fetchPriority="high" className="auth-premium-image" /></div><Link href="/" className="brand brand-auth" aria-label={ui("Real3DRender — accueil")}><BrandLockup width={188} priority /></Link><div><h1>{ui("Les espaces prennent une autre dimension.")}</h1><p>{ui("Votre studio de visualisation architecturale.")}</p></div></div><div className="auth-panel"><div style={{ width: "100%", maxWidth: 390 }}><GoogleSignIn /><form className="auth-form" action={login}><p className="eyebrow">{ui("Bienvenue à nouveau")}</p><h1>{ui("Se connecter")}</h1><p>{ui("Retrouvez vos projets et poursuivez votre exploration.")}</p>{error && <p className="upload-error" role="alert">{ui(AUTH_ERRORS[error] || AUTH_ERRORS.invalid)}</p>}<AuthProtection token={token} siteKey={config.turnstileSiteKey} purpose="login" />{reset === "ok" && <p className="auth-success" role="status">{ui("Mot de passe mis à jour. Connectez-vous avec votre nouveau mot de passe.")}</p>}<div className="field"><label htmlFor="email">{ui("ADRESSE EMAIL")}</label><input id="email" name="email" type="email" autoComplete="email" maxLength={254} required placeholder={ui("vous@entreprise.fr")} /></div><div className="field"><label htmlFor="password">{ui("MOT DE PASSE")}</label><PasswordInput id="password" name="password" autoComplete="current-password" maxLength={128} required placeholder="••••••••" /></div><Button type="submit">{ui("Accéder à mon espace ↗")}</Button><p className="auth-footer"><Link href="/mot-de-passe-oublie">{ui("Mot de passe oublié ?")}</Link></p><p className="auth-footer">{ui("Pas encore de compte ? ")}<Link href="/inscription">{ui("Créer un compte")}</Link></p></form></div></div></div>;
}