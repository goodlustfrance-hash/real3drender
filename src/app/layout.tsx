import type { Metadata, Viewport } from "next";
import { DM_Sans, IBM_Plex_Mono, Manrope } from "next/font/google";
import "./globals.css";
import "./plan-analysis.css";

const manrope = Manrope({
  variable: "--font-manrope",
  subsets: ["latin"],
});

const dmSans = DM_Sans({
  variable: "--font-dm-sans",
  subsets: ["latin"],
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

export const metadata: Metadata = {
  title: "Real3DRender — Visualisation architecturale nouvelle génération",
  description: "Transformez vos plans et espaces en expériences visuelles réalistes pour l'immobilier, le mobilier et l'architecture intérieure.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="fr" className={`${manrope.variable} ${dmSans.variable} ${plexMono.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
