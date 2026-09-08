"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { NavGroup } from "@/config/navigation";
import { primaryMobileNavigation } from "@/config/navigation";
import { BrandLockup, BrandTile } from "@/components/ui/Brand";
import { Icon } from "@/components/ui/Icon";

// "/projets" doit rester actif sur une fiche projet (/projets/<id>) mais pas sur "/projets/nouveau",
// qui a sa propre entrée de navigation — un simple startsWith activerait les deux à la fois.
function isActive(pathname: string, href: string) {
  if (href === "#") return false;
  if (pathname === href) return true;
  if (href === "/projets") return pathname.startsWith("/projets/") && pathname !== "/projets/nouveau";
  return false;
}

// Partie interactive (usePathname) de AppShell — voir AppShell.tsx (Server Component), qui calcule
// `navGroups` à partir du statut RÉEL des capacités (feature-status.ts) et le transmet ici en prop :
// un Client Component ne peut jamais lire process.env côté serveur de façon fiable/sûre.
//
// Barre latérale reprise à l'étape "REFONTE VISUELLE" (point 9) : mot-symbole nettement plus grand
// et lisible (BrandLockup, cadré sur le lettrage du fichier fourni), navigation plus compacte,
// icônes SVG réelles à la place des glyphes Unicode dont plusieurs ne s'affichaient pas, état actif
// marqué par un liseré cuivré plutôt qu'un simple fond, et compte en bas de colonne.
export function AppShellClient({ children, navGroups }: { children: React.ReactNode; navGroups: NavGroup[] }) {
  const pathname = usePathname();
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Link href="/" className="sidebar-brand" aria-label="Real3DRender — accueil"><BrandLockup width={150} priority /></Link>
        <nav className="side-nav">
          {navGroups.map((group) => (
            <div className="side-group" key={group.label}>
              <p className="side-label">{group.label}</p>
              {group.items.map((item) => (
                <Link className={`side-item ${isActive(pathname, item.href) ? "active" : ""}`} href={item.href} key={item.label}>
                  <span className="nav-icon"><Icon name={item.icon} size={17} /></span>{item.label}
                </Link>
              ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-foot">
          <Link href="/parametres" className="sidebar-bottom">
            <span className="user-dot" aria-hidden><Icon name="user" size={15} /></span>
            <span><strong>Mon compte</strong><br />Paramètres &amp; profil</span>
          </Link>
          {/* Finalisation "onboarding propre" : la route POST /api/auth/logout existait déjà
             (voir src/app/api/auth/logout/route.ts) mais n'était accessible depuis AUCUN bouton —
             un utilisateur connecté n'avait aucun moyen de se déconnecter depuis l'interface.
             <form> natif volontaire : fonctionne sans JavaScript, aucun état client requis. */}
          <form method="post" action="/api/auth/logout" className="sidebar-logout">
            <button type="submit" className="side-item">
              <span className="nav-icon" aria-hidden><Icon name="logout" size={17} /></span>Déconnexion
            </button>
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
          <Link href="/" className="app-topbar-brand" aria-label="Retour à l'accueil Real3DRender">
            <BrandTile size={36} />
          </Link>
          <span className="eyebrow app-topbar-title">Espace Studio</span>
          <div className="app-topbar-actions">
            <Link href="/parametres" className="user-dot" aria-label="Mon compte"><Icon name="user" size={15} /></Link>
            <form method="post" action="/api/auth/logout">
              <button type="submit" className="app-topbar-logout" aria-label="Déconnexion"><Icon name="logout" size={17} /></button>
            </form>
          </div>
        </header>
        <div className="app-content">{children}</div>
        <nav className="mobile-nav">
          {primaryMobileNavigation.map((item) => (
            <Link key={item.href} href={item.href} className={isActive(pathname, item.href) ? "active" : ""}>
              <span><Icon name={item.icon} size={19} /></span>{item.label}
            </Link>
          ))}
        </nav>
      </main>
    </div>
  );
}
