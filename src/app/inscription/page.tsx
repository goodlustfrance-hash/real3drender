import Image from "next/image";
import { getTranslations } from "@/lib/i18n/server";
import { BrandLockup } from "@/components/ui/Brand";
import Link from "next/link";
import { GoogleSignIn } from "@/components/auth/GoogleSignIn";
import { authFormToken } from "@/lib/auth/auth-form.ts";
import { publicAuthSecurity } from "@/lib/auth/security-config.ts";
import { readGoogleCookie } from "@/lib/auth/google-cookies.ts";
import { SignupForm } from "@/components/auth/SignupForm";

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ error?: string; google?: string }> }) {
  const ui = await getTranslations();

  const { error, google: googleRequested } = await searchParams;
  const config = publicAuthSecurity();
  const identity = googleRequested === "1" && config.googleEnabled ? await readGoogleCookie("identity") : null;
  const google = identity ? { email: identity.email, firstName: identity.firstName, lastName: identity.lastName } : undefined;
  const token = await authFormToken("signup");
  return <div className="auth-page"><div className="auth-visual auth-visual-premium"><div className="auth-premium-media" aria-hidden="true"><Image src="/media/premium/auth-interior-premium-v1.webp" alt="" fill sizes="(max-width: 800px) 100vw, 50vw" loading="eager" fetchPriority="high" className="auth-premium-image" /></div><Link href="/" className="brand brand-auth" aria-label={ui("Real3DRender — accueil")}><BrandLockup width={188} priority /></Link><div><h1>{ui("Construisez la suite de votre espace.")}</h1><p>{ui("Une première version, prête à devenir votre studio.")}</p></div></div><div className="auth-panel"><div style={{ width: "100%", maxWidth: 390 }}>{!google && <GoogleSignIn />}<SignupForm error={googleRequested === "1" && !google ? "SECURITY" : error} token={token} siteKey={config.turnstileSiteKey} google={google} /></div></div></div>;
}
