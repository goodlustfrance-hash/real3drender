import { BrandLockup } from "@/components/ui/Brand";
import Link from "next/link";
import { SignupForm } from "@/components/auth/SignupForm";

// Finalisation "FINAL LAUNCH BLOCKERS" puis "MASTER PRODUCT PASS" (point 12) : l'inscription
// demande maintenant réellement l'usage (Particulier/Professionnel) et, pour un Pro, le profil +
// quelques champs entreprise — tous réellement persistés (voir actions.ts, updateProfile). Toute
// l'interactivité progressive (affichage conditionnel) vit dans SignupForm (Client Component) ;
// cette page reste un Server Component qui ne fait que lire l'erreur de query.
export default async function SignupPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return <div className="auth-page"><div className="auth-visual" style={{ ["--auth-visual" as string]: "url('/media/tools/interieur.webp')" } as React.CSSProperties}><Link href="/" className="brand brand-auth" aria-label="Real3DRender — accueil"><BrandLockup width={188} priority /></Link><div><h1>Construisez la suite de votre espace.</h1><p>Une première version, prête à devenir votre studio.</p></div></div><div className="auth-panel"><SignupForm error={error} /></div></div>;
}
