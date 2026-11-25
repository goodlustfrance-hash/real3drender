import type { Metadata, Viewport } from "next";
import { Cormorant_Garamond, IBM_Plex_Mono, Inter } from "next/font/google";
import "./globals.css";
import "./plan-analysis.css";
import "./studio-premium.css";
import { LanguageProvider } from "@/components/i18n/LanguageProvider";
import { getLocale } from "@/lib/i18n/server";
import { AuthLanguage } from "@/components/i18n/AuthLanguage";
import { CookieConsentProvider } from "@/components/privacy/CookieConsent";
import { ConsentTracking } from "@/components/privacy/ConsentTracking";
import "./site-premium.css";
import "./render-comparison.css";
import "./tour-review.css";
import "./guided-review.css";
import "./onyx.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

const editorial = Cormorant_Garamond({
  variable: "--font-editorial",
  subsets: ["latin"],
  display: "swap",
});

// Rôle "Numeric" du système typographique (Phase 1 — Design System) : chiffres/mesures/prix,
// jamais utilisé pour du texte courant.
const plexMono = IBM_Plex_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});

/** Les zones sûres (encoche, barre d'accueil) ne sont exposées au CSS — env(safe-area-inset-*) —
 *  que si la page les couvre. Le Studio s'en sert pour garder ses commandes hors de ces zones. */
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", interactiveWidget: "resizes-content" };

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  return locale === "en" ? {
    title: "Real3DRender — Architectural visualisation, reimagined",
    description: "Turn your plans and spaces into realistic visual experiences for property, furniture and interior architecture.",
  } : {
    title: "Real3DRender — Visualisation architecturale nouvelle génération",
    description: "Transformez vos plans et espaces en expériences visuelles réalistes pour l'immobilier, le mobilier et l'architecture intérieure.",
  };
}

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const locale = await getLocale();
  return (
    // BrandIntro sets data-intro before hydration to avoid replaying the intro on return visits.
    <html lang={locale} suppressHydrationWarning className={`${inter.variable} ${editorial.variable} ${plexMono.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col premium-site onyx-edition">
        <LanguageProvider locale={locale}>
          <CookieConsentProvider>
            {children}
            <AuthLanguage />
            <ConsentTracking />
          </CookieConsentProvider>
        </LanguageProvider>
      </body>
    </html>
  );
}
