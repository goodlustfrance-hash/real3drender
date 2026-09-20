// Le récit de la homepage : Plan 2D → Scène 3D → Aménagement & matériaux → Rendu réaliste.
//
// Source unique des étapes montrées par le hero (HeroJourney.tsx, quatre temps en lecture
// automatique) et par la section « transformation » (TransformationStory.tsx, quatre temps pilotés
// par le défilement). Les visuels `premium/` sont des VISUELS D'ILLUSTRATION fournis pour la
// vitrine (voir MEDIA-SOURCES.md) : ils racontent le parcours, ils ne sont jamais présentés comme
// une sortie du produit — la mention « Visuels d'illustration » accompagne chaque séquence.
//
// Les six visuels de la série « villa méditerranéenne » (même maison, même lumière dorée) portent
// leur nom de fichier d'origine, accents compris : ils sont TOUJOURS servis par next/image (AVIF
// ~100 Ko) — jamais en direct, les PNG sources pèsent 2,3 à 3 Mo.
const PREMIUM = "/media/home/premium";
export const PREMIUM_VISUALS = {
  plan: `${PREMIUM}/plan_de_villa_méditerranéenne_luxueuse.png`,
  scene3d: `${PREMIUM}/scene-3d.webp`,
  villaCoast: `${PREMIUM}/villa_moderne_au_coucher_du_soleil_côtier.png`,
  loftStudio: `${PREMIUM}/loft_studio_baigné_de_lumière_dorée.png`,
  seaLounge: `${PREMIUM}/salon_panoramique_face_à_la_mer_au_coucher_du_sole.png`,
  brightLounge: `${PREMIUM}/salon_moderne_baigné_de_lumière_naturelle.png`,
  villaDusk: `${PREMIUM}/villa_méditerranéenne_au_coucher_du_soleil.png`,
} as const;

export interface HeroJourneyStep {
  id: "plan" | "model" | "interior" | "render";
  /** Libellé court du sélecteur d'étapes. */
  label: string;
  caption: string;
  /** Titre du hero pendant cette étape : deux lignes, la seconde accentuée. */
  headline: [string, string];
  copy: string;
  image: string;
  alt: string;
  /** Durée de l'étape en lecture automatique. Le PLAN reste plus longtemps : c'est le point de
   *  départ du produit, et le seul visuel que le visiteur doit avoir le temps de LIRE. */
  seconds: number;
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
    image: PREMIUM_VISUALS.plan,
    alt: "Plan d'architecte d'une villa méditerranéenne avec piscine, posé sur une table parmi des échantillons de pierre et de bois",
    seconds: 7.5,
    primaryCta: "Importer mon plan",
    secondary: { label: "Formats acceptés", href: "#formats" },
  },
  {
    id: "model",
    label: "Scène 3D",
    caption: "Le plan prend du volume.",
    headline: ["Il prend", "du volume."],
    copy: "Le plan devient un espace à l'échelle : les murs montent, les pièces se ferment, le terrain se dessine. Vous le parcourez.",
    image: PREMIUM_VISUALS.scene3d,
    alt: "Vue axonométrique en 3D d'une villa meublée, toit ouvert, avec piscine et jardin",
    seconds: 5.5,
    primaryCta: "Construire ma scène 3D",
    secondary: { label: "Voir la transformation", href: "#transformation" },
  },
  {
    id: "interior",
    label: "Aménagement",
    caption: "Mobilier, matières, lumière.",
    headline: ["Il s'habille", "de matières."],
    copy: "Canapé, tapis, chêne, travertin : chaque pièce se compose à votre goût, avec le mobilier et les matériaux du catalogue.",
    image: PREMIUM_VISUALS.brightLounge,
    alt: "Salon vu de haut : canapé d'angle clair, fauteuils en velours vert, table basse en travertin sur un parquet de chêne",
    seconds: 5.5,
    primaryCta: "Aménager mon projet",
    secondary: { label: "Parcourir le catalogue", href: "/catalogue" },
  },
  {
    id: "render",
    label: "Rendu réaliste",
    caption: "L'image qui fait signer.",
    headline: ["Il existe,", "avant d'exister."],
    copy: "La scène devient une image photoréaliste, prête à présenter à un client, à publier ou à animer en vidéo.",
    image: PREMIUM_VISUALS.villaDusk,
    alt: "Villa méditerranéenne contemporaine au coucher du soleil, piscine à débordement éclairée face à la mer",
    seconds: 6.5,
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

// La transformation ne répète pas les images du hero (sauf le plan, qui est LE point de départ) :
// même maison, autres vues — le séjour ouvert sur la mer, puis la villa depuis la piscine.
export const TRANSFORMATION_STORY: StoryBeat[] = [
  { id: "plan", phase: "Avant", title: "Plan 2D", copy: "Un plan à plat : des traits, des cotes, des pièces nommées. C'est le seul point de départ nécessaire.", image: PREMIUM_VISUALS.plan, alt: "Plan d'architecte de la villa, vu de dessus sur une table de travail" },
  { id: "model", phase: "Étape", title: "Scène 3D", copy: "Les murs montent, les pièces se ferment, le terrain se dessine. Le plan devient un volume que l'on peut parcourir.", image: PREMIUM_VISUALS.scene3d, alt: "Scène 3D axonométrique de la villa, pièces meublées visibles toit ouvert" },
  { id: "interior", phase: "Étape", title: "Aménagement & matériaux", copy: "Mobilier, matières, lumière : chaque pièce se compose à votre goût, sans jargon technique.", image: PREMIUM_VISUALS.seaLounge, alt: "Séjour contemporain aménagé, canapés clairs et table en pierre, grande baie ouverte sur la mer au coucher du soleil" },
  { id: "render", phase: "Après", title: "Rendu réaliste", copy: "L'image finale : celle que l'on présente, que l'on partage, et qui donne envie de signer.", image: PREMIUM_VISUALS.villaCoast, alt: "Villa contemporaine en pierre claire et sa piscine à débordement, face à la mer en fin de journée" },
];

/** Couvertures PREMIUM des cartes « Projets démo » de la homepage, par slug. La page détail
 *  /demo/[slug] garde ses propres médias : elle raconte le parcours réel du produit. */
export const HOME_DEMO_COVERS: Record<string, string> = {
  "appartement-contemporain": `${PREMIUM}/render-interior.webp`,
  "villa-exterieur": `${PREMIUM}/render-exterior-alt.webp`,
  "salon-photo-studio": `${PREMIUM}/render-interior-dark.webp`,
  "cabinet-architecture": PREMIUM_VISUALS.plan,
  "vendeur-mobilier": `${PREMIUM}/portfolio-mobilier.webp`,
  "designer-imagine": `${PREMIUM}/portfolio-rendu.webp`,
};

/** Vignettes PREMIUM des cartes « … — Démo » du portfolio, SUR LA HOMEPAGE SEULEMENT, par
 *  identifiant de réalisation. Seule la VIGNETTE change : ouvrir la carte montre toujours le média
 *  réellement publié (la vraie sortie du studio, avec sa description) — un visuel d'illustration
 *  ne prend jamais la place d'une image décrite comme « produite par Real3DRender ». Un identifiant
 *  absent (réalisation retirée depuis /admin/portfolio) est simplement ignoré. */
export const HOME_PORTFOLIO_COVERS: Record<string, string> = {
  "0a9e06f0-5cce-4ccc-91e3-8ab46199855a": PREMIUM_VISUALS.villaCoast,   // Extérieur & jardin — Démo
  "4250f132-d9f6-4528-ae43-500b1a544b97": PREMIUM_VISUALS.loftStudio,   // Redesign Photo Studio — Démo
  "0179bb3f-eb2e-4c9f-93a7-811297c38eb9": PREMIUM_VISUALS.villaDusk,    // Villa & architecture — Démo
  "0659daa7-1eab-4d47-8f43-9d05152ddd2a": PREMIUM_VISUALS.brightLounge, // Sélection mobilier — Démo
  "6f998742-5450-4cc9-955c-9b1dadec018f": PREMIUM_VISUALS.seaLounge,    // Rendu photoréaliste — Démo
};

/** Durée par défaut d'une étape du hero en lecture automatique (la barre de progression CSS en est
 *  l'horloge) ; chaque étape déclare la sienne (`seconds`). */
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
