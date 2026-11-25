import type { FeatureStatus } from "@/lib/feature-status";
import type { IconName } from "@/components/ui/Icon";
import type { AccountMode } from "../lib/auth/account-mode.ts";
import { PROFESSION_WORKSPACES } from "../lib/auth/profession-access.ts";

// `icon` nomme une icône du jeu SVG de l'application (voir src/components/ui/Icon.tsx), jamais un
// glyphe Unicode : plusieurs des glyphes géométriques utilisés jusqu'ici (⌗ ◨ ◪ ✧) n'existent pas
// dans les polices chargées et retombaient sur un rectangle vide dans la barre latérale.
export type NavItem = { href: string; label: string; icon: IconName; disabled?: boolean };
export type NavGroup = { label: string; items: NavItem[] };

// Étape "MASTER PRODUCT PASS", point 1/15 : une entrée désactivée n'est plus jamais AFFICHÉE en
// gris avec un badge "Bientôt" (AppShellClient ne sait plus rendre `disabled` — voir plus bas) —
// elle est simplement ABSENTE de la navigation tant que status.<capacité> n'est pas réellement
// vrai (feature-status.ts, lecture serveur des providers configurés).
//
// Étape "CONSOLIDATION PRODUIT", point 30 : la navigation nomme désormais les PARCOURS
// ("Plan Studio", "Photo Studio", "Produit → Pièce", "Rendus", "Vidéos", "Inspirations") plutôt que
// les routes techniques. Chaque entrée reste liée à une destination RÉELLE : Plan Studio et Photo
// Studio commencent tous deux par la création d'un projet (/projets/nouveau, où le type est
// choisi), Rendus et Vidéos ont maintenant leurs propres pages d'agrégation (/rendus, /videos, voir
// recent-media.ts), Inspirations réutilise le portfolio et les projets démo réellement publiés.
// Aucune entrée ne pointe vers une page qui n'existe pas.
export function getAppNavigation(status: FeatureStatus, isAdmin = false, mode: AccountMode = "individual"): NavGroup[] {
  const groups: NavGroup[] = [
    {
      label: "Accueil",
      items: [
        { href: "/dashboard", label: "Espace de travail", icon: "workspace" },
        { href: "/projets", label: "Mes projets", icon: "projects" },
      ],
    },
    {
      label: "Créer",
      items: [
        status.planStudio ? { href: "/projets/nouveau?type=plan", label: "Plan Studio", icon: "plan" } : null,
        status.photoStudio ? { href: "/projets/nouveau?type=photo", label: "Photo Studio", icon: "photo" } : null,
        status.photoStudio ? { href: "/projets/nouveau?type=photo&action=product", label: "Produit → Pièce", icon: "product" } : null,
        { href: "/bibliotheque/atelier", label: "Atelier d’objets 3D", icon: "product" },
        { href: "/outils", label: "Tous les outils", icon: "tools" },
      ].filter((item): item is NavItem => item !== null),
    },
    {
      label: "Mes créations",
      items: [
        status.renders ? { href: "/rendus", label: "Rendus", icon: "render" } : null,
        status.videoStudio ? { href: "/videos", label: "Vidéos", icon: "video" } : null,
        mode === "architecture" ? { href: "/cabinet", label: "Cabinet d'architecture", icon: "plan" } : null,
        { href: "/livrables", label: PROFESSION_WORKSPACES[mode], icon: "plan" },
      ].filter((item): item is NavItem => item !== null),
    },
    {
      label: "Explorer",
      items: [
        // /bibliotheque (privé, gestion de son catalogue de mobilier ET de matériaux + insertion
        // dans les projets) — distinct de /catalogue (public/marketing). Le catalogue matériaux
        // vit dans les mêmes CatalogProduct (catégories pierre/carrelage/peinture/bois/béton...),
        // jamais une seconde route dédiée qui dupliquerait la gestion.
        { href: "/bibliotheque", label: "Bibliothèque", icon: "library" },
        { href: "/inspirations", label: "Inspirations", icon: "inspiration" },
      ],
    },
    {
      label: "Compte",
      items: [
        { href: "/parametres", label: "Paramètres", icon: "settings" },
        { href: "/aide", label: "Aide", icon: "help" },
        isAdmin ? { href: "/admin", label: "Administration", icon: "admin" } : null,
      ].filter((item): item is NavItem => item !== null),
    },
  ];
  return groups.filter((group) => group.items.length > 0);
}

export const primaryMobileNavigation: NavItem[] = [
  { href: "/dashboard", label: "Accueil", icon: "workspace" },
  { href: "/projets", label: "Projets", icon: "projects" },
  { href: "/projets/nouveau", label: "Créer", icon: "plus" },
  { href: "/outils", label: "Outils", icon: "tools" },
  { href: "/bibliotheque", label: "Objets", icon: "library" },
];

/** Creation routes share a pathname, but represent distinct actions. Only the chosen studio
 * is active; the mobile "Créer" entry intentionally covers all three. */
export function isAppNavigationActive(pathname: string, href: string, search: Pick<URLSearchParams, "get">): boolean {
  const [path, query] = href.split("?");
  if (path === "/projets") return pathname === path || (pathname.startsWith(`${path}/`) && pathname !== "/projets/nouveau");
  if (pathname !== path) return false;
  if (!query) return true;
  const target = new URLSearchParams(query);
  if (search.get("type") !== target.get("type")) return false;
  return (search.get("action") === "product") === (target.get("action") === "product");
}
