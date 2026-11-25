"use client";
import { WorkspaceHelp } from "@/components/workspace/WorkspaceHelp";
import skin from "./WorkspaceSkin.module.css";
import { LanguageSwitcher } from "@/components/i18n/LanguageSwitcher";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { BrandTile } from "@/components/ui/Brand";
import { Icon, type IconName } from "@/components/ui/Icon";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

const ADMIN_NAV: Array<{ href: string; label: string; icon: IconName }> = [
  { href: "/admin", label: "Vue d’ensemble", icon: "workspace" },
  { href: "/admin/utilisateurs", label: "Utilisateurs", icon: "user" },
  { href: "/admin/licences", label: "Licences Premium", icon: "key" },
  { href: "/admin/projets", label: "Projets", icon: "projects" },
  { href: "/admin/catalogue", label: "Catalogue", icon: "library" },
  { href: "/admin/mediatheque", label: "Médiathèque", icon: "photo" },
  { href: "/admin/portfolio", label: "Portfolio", icon: "render" },
  { href: "/admin/testimonials", label: "Témoignages", icon: "help" },
  { href: "/admin/providers", label: "Fournisseurs IA", icon: "key" },
  { href: "/admin/usage-ia", label: "Usage IA", icon: "sparkle" },
  { href: "/admin/credits", label: "Crédits", icon: "product" },
  { href: "/admin/facturation", label: "Facturation", icon: "save" },
  { href: "/admin/systeme", label: "Système", icon: "settings" },
];

/** Sorties de la console : l'espace de travail de l'utilisateur et la liste des projets, d'où l'on
 *  ouvre un Studio. Ce sont des liens RÉELS — sortir de l'administration ne doit jamais dépendre du
 *  bouton retour du navigateur. */
const WORKSPACE_HREF = "/dashboard";
const STUDIO_HREF = "/projets";

function isActive(pathname: string, href: string) { return href === "/admin" ? pathname === "/admin" : pathname.startsWith(href); }

/** Espace Super Admin (étape "PASSE PRODUCT CREDIBILITY / PRO", point 3) : navigation ENTIÈREMENT
 *  séparée de l'espace public (Header/Footer) ET de l'espace Studio (AppShell) — jamais mélangées.
 *  La protection RÉELLE reste requireAdmin() côté serveur (voir admin/layout.tsx) : ce composant
 *  n'est qu'une présentation, jamais un contrôle d'accès — masquer un lien n'a jamais été la
 *  sécurité.
 *
 *  Mobile (ticket « MOBILE SUPER ADMIN — NAVIGATION ») : `.sidebar` est masquée sous 700 px (voir
 *  globals.css). La console perdait donc, d'un coup, TOUTE sa navigation : plus de sections admin,
 *  plus de retour au Studio, plus de déconnexion — il ne restait que le bouton retour du
 *  navigateur. La barre et le tiroir ci-dessous comblent exactement ce trou, et n'existent QUE sur
 *  mobile : sur desktop la colonne latérale reste la source unique de ces actions. */
export function AdminShell({ children }: { children: React.ReactNode }) {
  const ui = useTranslations();

  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  // Le tiroir se ferme sur le clic du lien lui-même (voir `closeOnNavigate` plus bas) plutôt que
  // par un effet sur `pathname` : l'App Router ne démonte pas ce composant en changeant de page,
  // et fermer depuis un effet déclencherait un rendu en cascade à chaque navigation.
  // Échap ferme le tiroir, et le corps ne défile plus derrière lui tant qu'il est ouvert.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = previous; };
  }, [open]);

  const closeOnNavigate = () => setOpen(false);

  return (
    <div className={`app-shell studio-shell admin-shell ${skin.shell}`}>
      <aside className="sidebar">
        {/* Le nom écrit à côté du logo faisait doublon : le lockup contient déjà « Real3DRender ». */}
        <Link href="/admin" className="sidebar-brand" aria-label={ui("Real3DRender — console d'administration")}>
          <BrandTile size={43} /><span className="studio-brand-name">Real3D<span>ADMINISTRATION</span></span>
        </Link>
        <p className="side-label" style={{ margin: "0 13px 18px" }}>{ui("Console Admin")}</p>
        <nav className="side-nav" aria-label={ui("Navigation de l’administration")}>
          <div className="side-group">
            {ADMIN_NAV.map((item) => (
              <Link className={`side-item ${isActive(pathname, item.href) ? "active" : ""}`} href={item.href} key={item.href} aria-current={isActive(pathname, item.href) ? "page" : undefined}>
                <span className="nav-icon"><Icon name={item.icon} size={17} /></span>{ui(item.label)}
              </Link>
            ))}
          </div>
        </nav>
        <Link href={WORKSPACE_HREF} className="sidebar-bottom">
          <span className="user-dot" aria-hidden><Icon name="user" size={17} /></span>
          <span><strong>{ui("Retour au Studio")}</strong><br />{ui("Quitter la console admin")}</span>
        </Link>
        <form method="post" action="/api/auth/logout" className="sidebar-logout">
          <button type="submit" className="side-item"><span className="nav-icon" aria-hidden><Icon name="logout" size={17} /></span>{ui("Déconnexion")}</button>
        </form>
      </aside>

      <main className="app-main">
        {/* Barre mobile : burger, logo compact, accueil, sortie vers le Studio. Masquée sur desktop. */}
        <header className="admin-mobile-bar">
          <button type="button" className="admin-burger" aria-label={ui("Ouvrir le menu d'administration")} aria-expanded={open} aria-controls="admin-drawer" onClick={() => setOpen(true)}>
            <span aria-hidden="true" />
          </button>
          <Link href="/admin" className="admin-mobile-brand" aria-label={ui("Real3DRender — console d'administration")}><BrandTile size={34} /></Link>
          <div className="admin-mobile-actions"><LanguageSwitcher /><WorkspaceHelp admin />
            <Link href={WORKSPACE_HREF} className="admin-mobile-icon" aria-label={ui("Accueil — espace de travail")}><Icon name="workspace" size={17} /></Link>
            <Link href={STUDIO_HREF} className="admin-mobile-exit">{ui("Studio")}</Link>
          </div>
        </header>

        <header className="app-topbar"><div className="studio-breadcrumb"><span>{ui("Administration")}</span><span aria-hidden="true">/</span><strong>{ui(ADMIN_NAV.find(item => isActive(pathname, item.href))?.label ?? "Vue d’ensemble")}</strong></div><div className="app-topbar-actions"><LanguageSwitcher /><WorkspaceHelp admin /><Link href={WORKSPACE_HREF} className="button button-secondary">{ui("Ouvrir mon studio")} <Icon name="arrow-right" size={16} /></Link></div></header>
        <div className="app-content">{children}</div>

        {/* `hidden` plutôt qu'un démontage : l'état actif reste lisible et le tiroir garde sa
           transition. `inert` empêche le focus d'y entrer quand il est fermé. */}
        <div className={`admin-drawer-backdrop${open ? " is-open" : ""}`} hidden={!open} onClick={() => setOpen(false)} />
        <aside id="admin-drawer" className={`admin-drawer${open ? " is-open" : ""}`} role="dialog" aria-modal="true" aria-label={ui("Navigation de l'administration")} aria-hidden={!open} inert={!open}>
          <div className="admin-drawer-head">
            <p className="side-label" style={{ margin: 0 }}>{ui("Console Admin")}</p>
            <button type="button" className="admin-drawer-close" aria-label={ui("Fermer le menu")} onClick={() => setOpen(false)}>✕</button>
          </div>
          <nav className="side-nav" aria-label={ui("Navigation de l’administration")}>
            <div className="side-group">
              {ADMIN_NAV.map((item) => (
                <Link className={`side-item ${isActive(pathname, item.href) ? "active" : ""}`} href={item.href} key={item.href} onClick={closeOnNavigate} aria-current={isActive(pathname, item.href) ? "page" : undefined}>
                  <span className="nav-icon"><Icon name={item.icon} size={17} /></span>{ui(item.label)}
                </Link>
              ))}
            </div>
          </nav>
          <div className="admin-drawer-foot">
            <Link href={WORKSPACE_HREF} className="side-item" data-exit="workspace" onClick={closeOnNavigate}><span className="nav-icon" aria-hidden><Icon name="workspace" size={16} /></span>{ui("Accueil — espace de travail")}</Link>
            <Link href={STUDIO_HREF} className="side-item" data-exit="studio" onClick={closeOnNavigate}><span className="nav-icon" aria-hidden><Icon name="projects" size={16} /></span>{ui("Retour au Studio")}</Link>
            <form method="post" action="/api/auth/logout">
              <button type="submit" className="side-item"><span className="nav-icon" aria-hidden><Icon name="logout" size={16} /></span>{ui("Déconnexion")}</button>
            </form>
          </div>
        </aside>
      </main>
    </div>
  );
}
