import Image from "next/image";
import Link from "next/link";
import { getSession } from "@/lib/auth/session";
import { authFormToken } from "@/lib/auth/auth-form";
import { publicAuthSecurity } from "@/lib/auth/security-config";
import { SignupForm } from "@/components/auth/SignupForm";
import { GoogleSignIn } from "@/components/auth/GoogleSignIn";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { getTranslations } from "@/lib/i18n/server";

/** SERVER ONLY. The content factory is invoked after resolving a live account, so no catalogue
 * data is fetched or serialized for a guest. APIs enforce membership independently.
 * @param {{renderContent: () => Promise<import('react').ReactNode>}} props
 */
export async function CatalogueGuard({ renderContent }) {
  const user = await getSession();
  if (user) return renderContent();
  const ui = await getTranslations();
  const security = publicAuthSecurity(),
    token = await authFormToken("signup");
  return (
    <div className="shell couture-public">
      <Header />
      <main id="main-content" className="catalogue-gateway">
        <div className="catalogue-gateway-backdrop" aria-hidden="true">
          <Image
            src="/media/home/premium/portfolio-mobilier.webp"
            alt=""
            fill
            sizes="100vw"
            priority
          />
        </div>
        <div className="catalogue-gateway-inner">
          <div className="catalogue-gateway-copy">
            <span className="catalogue-lock" aria-hidden="true">
              ◇
            </span>
            <p className="eyebrow">{ui("La collection privée")}</p>
            <h1>
              {ui("Les belles pièces")}
              <br />
              <em>{ui("vous attendent.")}</em>
            </h1>
            <p>
              {ui(
                "Rejoignez le Catalogue Privé Real3DRender — Accès réservé aux membres inscrits.",
              )}
            </p>
            <p>
              {ui(
                "Mobilier, luminaires, matières. Une sélection à explorer et à intégrer à vos projets.",
              )}
            </p>
            <Link
              href="/connexion?from=/catalogue"
              className="couture-text-link"
            >
              {ui("Déjà membre ? Se connecter")} ↗
            </Link>
          </div>
          <div className="catalogue-gateway-form">
            <GoogleSignIn />
            <SignupForm
              token={token}
              siteKey={security.turnstileSiteKey}
              compact
            />
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}
