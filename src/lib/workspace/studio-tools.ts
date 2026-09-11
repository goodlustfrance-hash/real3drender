// LA BARRE D'OUTILS DU STUDIO, en données pures (ticket « SIMPLIFIER REAL3DRENDER », points 1 et 4).
//
// Elle vivait dans SceneActionBar.tsx, donc invérifiable autrement qu'à l'œil. C'est pourtant la
// promesse la plus visible du ticket — « BARRE SIMPLE : Structure / Décorer / Rendu / Visite 360 /
// Sources » — et celle qu'une future addition d'outil ferait silencieusement régresser. Ici, un test
// la protège.
import type { IconName } from "@/components/ui/Icon";
import type { DecorSection } from "./decor-intent.ts";

export type SceneActionId = "select" | "structure" | "decor" | "add" | "exterior" | "materials" | "camera" | "light" | "render" | "imagine" | "tour" | "sources";

export interface StudioTool { id: SceneActionId; label: string; icon: IconName; hint: string }

/** Les outils RÉELLEMENT présentés, dans l'ordre. Les cinq du ticket, plus « Sélection » (l'état par
 *  défaut, qui n'ouvre aucun panneau) et « Caméra », que le ticket autorise explicitement à garder
 *  accessible directement — le cadrage conditionne chaque rendu, l'enterrer coûterait un
 *  aller-retour à chaque essai. */
export const STUDIO_TOOLS: StudioTool[] = [
  { id: "select", label: "Sélection", icon: "cursor", hint: "Cliquer une entité de la scène pour l'inspecter et l'éditer." },
  { id: "structure", label: "Structure", icon: "structure", hint: "Murs, portes, fenêtres, niveaux et toiture." },
  { id: "decor", label: "Décorer", icon: "sparkle", hint: "Mobilier, matériaux, lumière, extérieur, végétation, ambiance et mise en situation — au même endroit." },
  { id: "render", label: "Rendu", icon: "render", hint: "Image photoréaliste depuis la vue affichée." },
  { id: "tour", label: "Visite 360°", icon: "outdoor", hint: "Poser les points de la visite interactive." },
  { id: "sources", label: "Sources", icon: "plan", hint: "Quel plan, quelle coupe, quelle façade a produit quoi." },
  { id: "camera", label: "Caméra", icon: "camera", hint: "Cadrages prêts à l'emploi et vues enregistrées." },
];

/** Les identifiants HISTORIQUES et l'onglet de DÉCORER qu'ils ouvrent désormais. Ils restent des
 *  destinations valides : le catalogue d'outils et le bandeau de workflow construisent des liens
 *  profonds `/projets/<id>?outil=materials`, et une entrée supprimée ferait atterrir l'utilisateur
 *  nulle part. Ils n'ouvrent simplement plus un panneau concurrent — « une intention utilisateur =
 *  un parcours principal » (point 4). */
export const DECOR_ALIASES: Partial<Record<SceneActionId, DecorSection>> = {
  decor: "all",
  add: "furniture",
  materials: "materials",
  exterior: "exterior",
  light: "light",
  imagine: "style",
};

export function initialStudioTool(action?: SceneActionId | null): { action: SceneActionId | null; decorSection: DecorSection } {
  const section = action ? DECOR_ALIASES[action] : undefined;
  return { action: section ? "decor" : action === "select" ? null : action ?? null, decorSection: section ?? "all" };
}

/** `true` si cet outil est celui que la barre doit montrer comme actif quand `activeAction` vaut
 *  `current`. « Décorer » reste allumé même quand l'utilisateur y est arrivé par un lien profond
 *  visant l'une de ses anciennes sous-sections. */
export function isToolActive(tool: SceneActionId, current: SceneActionId | null): boolean {
  if (tool === "select") return current === null;
  if (tool === "decor") return current !== null && current in DECOR_ALIASES;
  return current === tool;
}
