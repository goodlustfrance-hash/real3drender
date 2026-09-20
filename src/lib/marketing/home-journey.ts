// Le récit de la homepage : Plan 2D → Modèle 3D → Aménagement → Rendu photoréaliste.
//
// Source unique des étapes montrées par le hero (HeroJourney.tsx, trois temps en lecture
// automatique) et par la section « transformation » (TransformationStory.tsx, quatre temps pilotés
// par le défilement). Les visuels `premium/` sont des VISUELS D'ILLUSTRATION fournis pour la
// vitrine (voir MEDIA-SOURCES.md) : ils racontent le parcours, ils ne sont jamais présentés comme
// une sortie du produit — la mention « Visuels d'illustration » accompagne chaque séquence.
const PREMIUM = "/media/home/premium";

export interface HeroJourneyStep {
  id: "plan" | "model" | "render";
  /** Libellé court du sélecteur d'étapes. */
  label: string;
  caption: string;
  /** Titre du hero pendant cette étape : deux lignes, la seconde accentuée. */
  headline: [string, string];
  copy: string;
  image: string;
  alt: string;
  primaryCta: string;
  secondary: { label: string; href: string };
}

export const HERO_JOURNEY: HeroJourneyStep[] = [
  {
    id: "plan",
    label: "Plan 2D",
    caption: "Votre plan, tel qu'il est.",
    headline: ["Tout part", "d'un plan."],
    copy: "PDF, image, DXF, DWG ou IFC : importez le plan de votre projet tel qu'il existe. Le studio en lit les murs, les pièces et les niveaux.",
    image: `${PREMIUM}/plan-2d.webp`,
    alt: "Plan d'architecte d'une villa avec piscine posé sur une table, entouré d'échantillons de pierre et de bois",
    primaryCta: "Importer mon plan",
    secondary: { label: "Formats acceptés", href: "#formats" },
  },
  {
    id: "model",
    label: "Modèle 3D",
    caption: "Le plan prend du volume.",
    headline: ["Il prend", "du volume."],
    copy: "Le plan devient un espace à l'échelle, pièce par pièce. Vous l'explorez, vous l'aménagez : mobilier, matériaux, lumière.",
    image: `${PREMIUM}/scene-3d.webp`,
    alt: "Vue axonométrique en 3D d'une villa meublée, toit ouvert, avec piscine et jardin",
    primaryCta: "Construire ma scène 3D",
    secondary: { label: "Voir la transformation", href: "#transformation" },
  },
  {
    id: "render",
    label: "Rendu photoréaliste",
    caption: "L'image qui fait signer.",
    headline: ["Il existe,", "avant d'exister."],
    copy: "La scène devient une image photoréaliste, prête à présenter à un client, à publier ou à animer en vidéo.",
    image: `${PREMIUM}/render-exterior.webp`,
    alt: "Villa contemporaine en pierre au coucher du soleil, terrasse et piscine à débordement face à la mer",
    primaryCta: "Obtenir mon rendu",
    secondary: { label: "Voir l'univers visuel", href: "#univers" },
  },
];

export interface StoryBeat {
  id: "plan" | "model" | "interior" | "render";
  /** AVANT / ÉTAPE / APRÈS : la place du temps dans la transformation. */
  phase: "Avant" | "Étape" | "Après";
  title: string;
  copy: string;
  image: string;
  alt: string;
}

export const TRANSFORMATION_STORY: StoryBeat[] = [
  { id: "plan", phase: "Avant", title: "Plan 2D", copy: "Un plan à plat : des traits, des cotes, des pièces nommées. C'est le seul point de départ nécessaire.", image: `${PREMIUM}/plan-2d.webp`, alt: "Plan d'architecte d'une villa, vu de dessus sur une table de travail" },
  { id: "model", phase: "Étape", title: "Modèle 3D", copy: "Les murs montent, les pièces se ferment, le terrain se dessine. Le plan devient un volume que l'on peut parcourir.", image: `${PREMIUM}/scene-3d.webp`, alt: "Modèle 3D axonométrique de la villa, pièces meublées visibles toit ouvert" },
  { id: "interior", phase: "Étape", title: "Aménagement", copy: "Mobilier, matières, lumière : chaque pièce se compose à votre goût, sans jargon technique.", image: `${PREMIUM}/render-interior.webp`, alt: "Salon contemporain aménagé, canapé clair et table en travertin, ouvert sur une terrasse" },
  { id: "render", phase: "Après", title: "Rendu photoréaliste", copy: "L'image finale : celle que l'on présente, que l'on partage, et qui donne envie de signer.", image: `${PREMIUM}/render-exterior-alt.webp`, alt: "Rendu photoréaliste de la villa et de son jardin en fin de journée" },
];

/** Couvertures PREMIUM des cartes « Projets démo » de la homepage, par slug. La page détail
 *  /demo/[slug] garde ses propres médias : elle raconte le parcours réel du produit. */
export const HOME_DEMO_COVERS: Record<string, string> = {
  "appartement-contemporain": `${PREMIUM}/render-interior.webp`,
  "villa-exterieur": `${PREMIUM}/render-exterior-alt.webp`,
  "salon-photo-studio": `${PREMIUM}/render-interior-dark.webp`,
  "cabinet-architecture": `${PREMIUM}/plan-2d.webp`,
  "vendeur-mobilier": `${PREMIUM}/portfolio-mobilier.webp`,
  "designer-imagine": `${PREMIUM}/portfolio-rendu.webp`,
};

/** Durée d'une étape du hero en lecture automatique (la barre de progression CSS en est l'horloge). */
export const HERO_STEP_SECONDS = 6.5;

/** Étape suivante / précédente, en boucle. */
export function cycleStep(current: number, delta: number, count: number): number {
  if (count <= 0) return 0;
  return (((current + delta) % count) + count) % count;
}

/** Un glisser horizontal franc (≥ 48 px et plus horizontal que vertical) change d'étape ; tout le
 *  reste — dont le défilement vertical de la page — est ignoré. */
export function swipeDelta(dx: number, dy: number): -1 | 0 | 1 {
  if (Math.abs(dx) < 48 || Math.abs(dx) <= Math.abs(dy) * 1.2) return 0;
  return dx < 0 ? 1 : -1;
}

/** Position du récit piloté par le défilement. `progress` ∈ [0, 1] sur toute la section ; pour le
 *  temps `index` : `enter` va de 0 (pas encore là) à 1 (installé), `exit` de 0 à 1 quand le temps
 *  suivant le recouvre. `active` est le temps dominant. */
export function storyFrame(progress: number, count: number): { active: number; layers: Array<{ enter: number; exit: number }> } {
  const clamped = Math.min(1, Math.max(0, Number.isFinite(progress) ? progress : 0));
  const position = clamped * Math.max(0, count - 1);
  const ease = (value: number) => { const t = Math.min(1, Math.max(0, value)); return t * t * (3 - 2 * t); };
  const layers = Array.from({ length: count }, (_, index) => {
    const distance = position - index;
    // Chaque passage occupe le DERNIER 60 % de l'intervalle : le temps courant reste posé un moment
    // avant de céder la place, au lieu de glisser en continu.
    return { enter: index === 0 ? 1 : ease((distance + 0.6) / 0.6), exit: ease((distance - 0.4) / 0.6) };
  });
  return { active: Math.min(count - 1, Math.max(0, Math.round(position))), layers };
}
