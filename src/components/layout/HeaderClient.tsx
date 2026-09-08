"use client";
import { BrandLockup } from "@/components/ui/Brand";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

const noopSubscribe = () => () => {};

// Navigation publique (étape "PASSE PRODUCT CREDIBILITY / PRO", point 10) : Accueil / Fonctionnalités
// / Portfolio / Catalogue / Aide / Contact — "Projets" retiré (route protégée, pas un lien public
// pertinent pour un visiteur non connecté ; reste accessible via "Mon espace"/CTA une fois connecté).
const NAV_LINKS = [
  { href: "/", label: "Accueil" },
  { href: "/#pipeline", label: "Fonctionnalités" },
  { href: "/portfolio", label: "Portfolio" },
  { href: "/catalogue", label: "Catalogue" },
  { href: "/aide", label: "Aide" },
  { href: "/contact", label: "Contact" },
];

// isAuthenticated fourni par Header.tsx (Server Component, getSession()) : aucune vérification de
// session ici — ce composant ne fait que présenter l'état déjà résolu côté serveur, jamais un
// second appel réseau pour la deviner côté client.
export function HeaderClient({ isAuthenticated, isAdmin = false }: { isAuthenticated: boolean; isAdmin?: boolean }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  // Ferme le panneau mobile à chaque changement de route (retour arrière, clic sur un lien) :
  // ajustement d'état pendant le rendu (pattern React recommandé), pas dans un effet — pathname
  // est déjà la donnée synchronisée par le routeur, inutile de la resynchroniser après coup.
  const [previousPathname, setPreviousPathname] = useState(pathname);
  if (pathname !== previousPathname) { setPreviousPathname(pathname); setOpen(false); }

  useEffect(() => {
    if (!open) return;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = ""; };
  }, [open]);

  // Le panneau mobile est téléporté à la racine du document (portail) plutôt que rendu comme
  // enfant de <header> : <header> porte un backdrop-filter (pour le flou du bandeau desktop), et un
  // backdrop-filter sur un ancêtre transforme tout descendant `position: fixed` en un élément
  // positionné par rapport à CET ancêtre au lieu du viewport — le panneau se retrouvait alors
  // confiné à la bande de 74px du header au lieu de couvrir l'écran (bug réel constaté sur mobile,
  // pas une simple histoire d'opacité). Le portail supprime la relation d'ancêtre : plus aucun
  // risque lié au stacking/containing-block du header, quel que soit son style futur.
  // Pattern React recommandé pour détecter le montage côté client sans setState dans un effet
  // (règle react-hooks/set-state-in-effect) : useSyncExternalStore rend `false` pendant le SSR et
  // l'hydratation, puis `true` juste après — sans déclencher de rendu en cascade depuis un effet.
  const mounted = useSyncExternalStore(noopSubscribe, () => true, () => false);

  const isActive = (href: string) => href === "/" ? pathname === "/" : pathname.startsWith(href.split("#")[0]) && href !== "/#pipeline";

  return (
    <header className="site-header">
      <div className="container site-header-row">
        <Link href="/" className="brand brand-header" onClick={() => setOpen(false)} aria-label="Real3DRender — accueil">
          <BrandLockup width={92} priority />
        </Link>
        <nav className="site-nav-desktop" aria-label="Navigation principale">
          {NAV_LINKS.map((link) => <Link key={link.href} href={link.href} className={isActive(link.href) ? "is-active" : ""}>{link.label}</Link>)}
        </nav>
        <div className="site-header-actions">
          {isAdmin && <Link href="/admin" className="site-header-account site-header-admin">Administration</Link>}
          <Link href={isAuthenticated ? "/dashboard" : "/connexion"} className="site-header-account">{isAuthenticated ? "Mon espace" : "Connexion"}</Link>
          <Link href="/projets/nouveau" className="button button-primary">Créer un projet</Link>
        </div>
        <button type="button" className="site-burger" aria-label="Ouvrir le menu" aria-expanded={open} aria-controls="site-mobile-nav" onClick={() => setOpen(true)}>
          <span /><span /><span />
        </button>
      </div>

      {mounted && createPortal(
        <div id="site-mobile-nav" className={`site-mobile-panel${open ? " is-open" : ""}`} aria-hidden={!open} role="dialog" aria-modal="true" aria-label="Navigation mobile">
          <div className="site-mobile-panel-top">
            <Link href="/" className="brand brand-header" onClick={() => setOpen(false)} aria-label="Real3DRender — accueil">
              <BrandLockup width={84} />
            </Link>
            <button type="button" className="site-mobile-close" aria-label="Fermer le menu" onClick={() => setOpen(false)}>
              <span /><span />
            </button>
          </div>
          <nav aria-label="Liens de navigation">
            {NAV_LINKS.map((link) => <Link key={link.href} href={link.href} className={isActive(link.href) ? "is-active" : ""} onClick={() => setOpen(false)}>{link.label}</Link>)}
          </nav>
          <div className="site-mobile-actions">
            {isAdmin && <Link href="/admin" className="button button-secondary" onClick={() => setOpen(false)}>Administration</Link>}
            <Link href={isAuthenticated ? "/dashboard" : "/connexion"} className="button button-secondary" onClick={() => setOpen(false)}>{isAuthenticated ? "Mon espace" : "Connexion"}</Link>
            <Link href="/projets/nouveau" className="button button-primary" onClick={() => setOpen(false)}>Créer un projet</Link>
          </div>
        </div>,
        document.body,
      )}
    </header>
  );
}
