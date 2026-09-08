// Jeu d'icônes de l'application (étape "REFONTE VISUELLE", point 9 : "belles icônes").
//
// Elles remplacent les glyphes Unicode géométriques (◒ ▤ ◨ ⌗ ◪ ✧ …) utilisés jusqu'ici dans la
// navigation : plusieurs d'entre eux n'existent tout simplement PAS dans les polices chargées
// (Manrope/DM Sans) et retombaient sur un rectangle vide « tofu » — défaut constaté sur la capture
// AVANT de l'espace de travail, où la moitié des entrées de la barre latérale n'avaient pas d'icône
// lisible. Des tracés SVG règlent le problème à la racine : aucune dépendance à une police, un
// rendu identique partout, et une épaisseur de trait cohérente d'une icône à l'autre.
//
// Tracés maison, style trait 1.5 px sur une grille 24 — aucune bibliothèque tierce, aucun asset à
// charger. `currentColor` partout : la couleur vient du contexte (actif, survol, désactivé).
import type { SVGProps } from "react";

export type IconName =
  | "workspace" | "projects" | "plan" | "photo" | "product" | "tools" | "render" | "video"
  | "library" | "inspiration" | "settings" | "help" | "admin" | "plus" | "logout" | "user"
  | "search" | "arrow-right" | "download" | "sparkle" | "layers" | "trash"
  // Studio 3D (point 10) : une famille cohérente pour la barre d'outils de la scène.
  | "cursor" | "structure" | "furniture" | "outdoor" | "material" | "light" | "camera" | "undo" | "redo" | "save"
  // Clés API personnelles et Render Studio (étape "FINITION RENDU + CLÉS API UTILISATEURS").
  | "key" | "check" | "shield"
  // Visite virtuelle 360° (ticket « VISITE VIRTUELLE ») : sortie de la visite et plein écran.
  | "arrow-left" | "expand" | "collapse";

const PATHS: Record<IconName, React.ReactNode> = {
  "arrow-left": <><path d="M19 12H5M11 6l-6 6 6 6" /></>,
  expand: <><path d="M9 3H3v6M15 3h6v6M9 21H3v-6M15 21h6v-6" /></>,
  collapse: <><path d="M3 9h6V3M21 9h-6V3M3 15h6v6M21 15h-6v6" /></>,
  workspace: <><rect x="3" y="3" width="8" height="8" rx="1.5" /><rect x="13" y="3" width="8" height="5" rx="1.5" /><rect x="13" y="10" width="8" height="11" rx="1.5" /><rect x="3" y="13" width="8" height="8" rx="1.5" /></>,
  projects: <><path d="M3 7.5A2 2 0 0 1 5 5.5h4l1.8 2.2H19a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></>,
  plan: <><rect x="3" y="3" width="18" height="18" rx="1.5" /><path d="M3 10h7M10 3v18M14 10h7M14 15h7" /></>,
  photo: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="m3 16 5-4 4 3 3.5-3L21 16" /><circle cx="8.5" cy="9" r="1.4" /></>,
  product: <><path d="M12 3 21 8v8l-9 5-9-5V8z" /><path d="m3 8 9 5 9-5M12 13v8" /></>,
  tools: <><path d="M4 6h16M4 12h16M4 18h10" /><circle cx="16.5" cy="18" r="2" /></>,
  render: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 15.5 8 11l4.5 4 3-2.5L21 17" /><circle cx="16" cy="8.5" r="1.6" /></>,
  video: <><rect x="3" y="5" width="13" height="14" rx="2" /><path d="m16 10 5-3v10l-5-3z" /></>,
  library: <><path d="M4 4h4v16H4zM10 4h4v16h-4z" /><path d="m16.5 5.2 3.4.9-3.6 13.6-3.4-.9z" /></>,
  inspiration: <><path d="M12 3v2M12 19v2M5 12H3M21 12h-2M6.3 6.3 4.9 4.9M19.1 19.1l-1.4-1.4M17.7 6.3l1.4-1.4M4.9 19.1l1.4-1.4" /><circle cx="12" cy="12" r="3.6" /></>,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-2.7 1.1V21a2 2 0 1 1-4 0v-.2A1.6 1.6 0 0 0 7.9 19l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.6 1.6 0 0 0 3 13.6H3a2 2 0 0 1 0-4h.2A1.6 1.6 0 0 0 4.6 7L4.5 7a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 2.7-1.1V3a2 2 0 1 1 4 0v.2a1.6 1.6 0 0 0 2.7 1.1l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0 1.1 2.7H21a2 2 0 0 1 0 4h-.2a1.6 1.6 0 0 0-1.4 1z" /></>,
  help: <><circle cx="12" cy="12" r="9" /><path d="M9.4 9.2a2.7 2.7 0 0 1 5.2.9c0 1.8-2.6 2.7-2.6 2.7" /><path d="M12 17h.01" /></>,
  admin: <><path d="M12 3 4 6.4v5.1c0 4.5 3.3 8.6 8 9.5 4.7-.9 8-5 8-9.5V6.4z" /><path d="m9 12 2.2 2.2L15.5 10" /></>,
  plus: <><path d="M12 5v14M5 12h14" /></>,
  logout: <><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3" /><path d="M10 16 6 12l4-4M6 12h11" /></>,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4.5 20a7.5 7.5 0 0 1 15 0" /></>,
  search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-3.6-3.6" /></>,
  "arrow-right": <><path d="M4 12h15M13 6l6 6-6 6" /></>,
  download: <><path d="M12 3v12M7.5 10.5 12 15l4.5-4.5" /><path d="M4 18.5V20h16v-1.5" /></>,
  sparkle: <><path d="m12 3 1.9 5.6L19.5 10l-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.4z" /><path d="m18.5 16 .8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z" /></>,
  layers: <><path d="m12 3 9 4.5-9 4.5-9-4.5z" /><path d="m3 12 9 4.5L21 12M3 16.5 12 21l9-4.5" /></>,
  trash: <><path d="M4 7h16M9.5 7V4.8h5V7M6 7l1 13h10l1-13M10.5 11v5.5M13.5 11v5.5" /></>,
  cursor: <><path d="m5 3 6.5 17 2.6-6.9L21 10.5z" /></>,
  structure: <><path d="M3 20V9.2L12 3l9 6.2V20" /><path d="M3 20h18M9.5 20v-6h5v6" /></>,
  furniture: <><path d="M4 11V8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v3" /><path d="M3 11h18v6H3zM5 17v2.5M19 17v2.5" /></>,
  outdoor: <><path d="M12 21v-5" /><path d="M12 16c-3.6 0-6-2.3-6-5.4C6 7 8.7 4 12 4s6 3 6 6.6c0 3.1-2.4 5.4-6 5.4z" /><path d="M12 16V8" /></>,
  material: <><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M3 12h18M12 3v18" /><path d="M3 3l9 9M12 12l9 9" /></>,
  light: <><circle cx="12" cy="12" r="4" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M19.1 4.9 17 7M7 17l-2.1 2.1" /></>,
  camera: <><path d="M4 8h3l1.4-2h7.2L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" /><circle cx="12" cy="13.5" r="3.6" /></>,
  undo: <><path d="M4 8h10a5 5 0 0 1 0 10H8" /><path d="m8 4-4 4 4 4" /></>,
  redo: <><path d="M20 8H10a5 5 0 0 0 0 10h6" /><path d="m16 4 4 4-4 4" /></>,
  save: <><path d="M5 4h11l3 3v13H5z" /><path d="M8 4v6h8V4M8 20v-6h8v6" /></>,
  key: <><circle cx="8" cy="12" r="4.2" /><path d="M12.2 12H21M18 12v3.2M15 12v2.4" /></>,
  check: <><path d="m4.5 12.5 5 5L19.5 7" /></>,
  shield: <><path d="M12 3 4.5 6.2v5.3c0 4.3 3.2 8.2 7.5 9.2 4.3-1 7.5-4.9 7.5-9.2V6.2z" /></>,
};

export function Icon({ name, size = 20, ...props }: { name: IconName; size?: number } & Omit<SVGProps<SVGSVGElement>, "name">) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      {PATHS[name]}
    </svg>
  );
}

/** Vrai si le nom correspond à une icône réellement définie. Sert aux données de navigation, qui
 *  transportent une chaîne : un nom inconnu ne doit jamais produire un SVG vide silencieux. */
export function isIconName(value: string): value is IconName {
  return value in PATHS;
}
