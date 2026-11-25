"use client";
import { WorkspaceHelp } from "@/components/workspace/WorkspaceHelp";
import skin from "./WorkspaceSkin.module.css";
import { LanguageSwitcher } from "@/components/i18n/LanguageSwitcher";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import type { NavGroup } from "@/config/navigation";
import { isAppNavigationActive, primaryMobileNavigation } from "@/config/navigation";
import { BrandTile } from "@/components/ui/Brand";
import { Icon } from "@/components/ui/Icon";

// Partie interactive (usePathname) de AppShell — voir AppShell.tsx (Server Component), qui calcule
// `navGroups` à partir du statut RÉEL des capacités (feature-status.ts) et le transmet ici en prop :
// un Client Component ne peut jamais lire process.env côté serveur de façon fiable/sûre.
//
// Barre latérale reprise à l'étape "REFONTE VISUELLE" (point 9) : mot-symbole nettement plus grand
// et lisible (BrandLockup, cadré sur le lettrage du fichier fourni), navigation plus compacte,
// icônes SVG réelles à la place des glyphes Unicode dont plusieurs ne s'affichaient pas, état actif
// marqué par un liseré cuivré plutôt qu'un simple fond, et compte en bas de colonne.
export function AppShellClient({ children, navGroups }: { children: React.ReactNode; navGroups: NavGroup[] }) {
  const ui = useTranslations();

  const pathname = usePathname();
  const search = useSearchParams();
  const isActive = (href: string) => isAppNavigationActive(pathname, href, search);
  const activePage = navGroups.flatMap((group) => group.items).find((item) => isActive(item.href));
  return (
    <div className={`app-shell studio-shell ${skin.shell}`}>
      <a href="#studio-content" className="studio-skip">{ui("Aller au contenu")}</a>
      <aside className="sidebar">
        <Link href="/" className="sidebar-brand" aria-label={ui("Real3DRender — accueil")}><BrandTile size={43} /><span className="studio-brand-name">{ui("Real3D")}<span>{ui("RENDER STUDIO")}</span></span></Link>
        <Link href="/projets/nouveau" className="studio-new-project"><Icon name="plus" size={18} /> {ui(" Nouveau projet")}</Link>
        <nav className="side-nav" aria-label={ui("Navigation principale")}>
          {navGroups.map((group) => (
            <div className="side-group" key={group.label}>
              <p className="side-label">{ui(group.label)}</p>
              {group.items.map((item) => (
                <Link className={`side-item ${isActive(item.href) ? "active" : ""}`} aria-current={isActive(item.href) ? "page" : undefined} href={item.href} key={item.label}>
                  <span className="nav-icon"><Icon name={item.icon} size={17} /></span>{ui(item.label)}
                </Link>
              ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-foot">
          <Link href="/parametres" className="sidebar-bottom">
            <span className="user-dot" aria-hidden><Icon name="user" size={15} /></span>
            <span><strong>{ui("Mon compte")}</strong><br />{ui("Paramètres & profil")}</span>
          </Link>
          {/* Finalisation "onboarding propre" : la route POST /api/auth/logout existait déjà
             (voir src/app/api/auth/logout/route.ts) mais n'était accessible depuis AUCUN bouton —
             un utilisateur connecté n'avait aucun moyen de se déconnecter depuis l'interface.
             <form> natif volontaire : fonctionne sans JavaScript, aucun état client requis. */}
          <form method="post" action="/api/auth/logout" className="sidebar-logout">
            <button type="submit" className="side-item">
              <span className="nav-icon" aria-hidden><Icon name="logout" size={17} /></span>{ui("Déconnexion")}</button>
          </form>
        </div>
      </aside>
      <main className="app-main">
        {/* Sur mobile, .sidebar est entièrement masquée (voir globals.css) — avec elle disparaissaient
           le SEUL lien retour vers la homepage publique ET le SEUL bouton de déconnexion (le
           <form> de .sidebar-logout ci-dessus). app-topbar-brand/app-topbar-logout ne sont visibles
           qu'en mobile (media query dédiée) pour combler ce trou, jamais dupliqués visuellement sur
           desktop où la sidebar reste la source unique de ces deux actions. */}
        <header className="app-topbar">
          <Link href="/" className="app-topbar-brand" aria-label={ui("Retour à l'accueil Real3DRender")}>
            <BrandTile size={36} />
          </Link>
          <div className="studio-breadcrumb"><span>{ui("Mon studio")}</span><span aria-hidden="true">/</span><strong>{ui(activePage?.label ?? (pathname === "/projets/nouveau" ? "Nouveau projet" : "Mon projet"))}</strong></div>
          <div className="app-topbar-actions"><LanguageSwitcher />
            <WorkspaceHelp />
            <Link href="/parametres" className="user-dot" aria-label={ui("Mon compte")}><Icon name="user" size={15} /></Link>
            <form method="post" action="/api/auth/logout">
              <button type="submit" className="app-topbar-logout" aria-label={ui("Déconnexion")}><Icon name="logout" size={17} /></button>
            </form>
          </div>
        </header>
        <div className="app-content" id="studio-content" tabIndex={-1}>{children}</div>
        <nav className="mobile-nav" aria-label={ui("Navigation mobile")}>
          {primaryMobileNavigation.map((item) => (
            <Link key={item.href} href={item.href} className={isActive(item.href) ? "active" : ""} aria-current={isActive(item.href) ? "page" : undefined}>
              <span><Icon name={item.icon} size={19} /></span>{ui(item.label)}
            </Link>
          ))}
        </nav>
      </main>
    </div>
  );
}
