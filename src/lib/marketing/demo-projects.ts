// Projets Démo Real3DRender (étape "PRIORITÉ ABSOLUE — REFONTE VISUELLE VISIBLE", point 6) :
// source unique partagée entre la homepage (cartes) et /demo/[slug] (page détail read-only).
// Explicitement autorisés comme fixtures fictives (CLAUDE.md + demande explicite de l'utilisateur)
// — jamais présentés comme un vrai client, toujours badgés "Projet Démo Real3DRender". Les médias
// restent les mêmes ambiances Pexels réelles déjà utilisées ailleurs sur le site (voir
// MEDIA-SOURCES.md), jamais un faux résultat généré par le produit.
export interface DemoProject {
  slug: string;
  title: string;
  workflow: string;
  stages: string[];
  cover: string;
  gallery: string[];
  video?: string;
  summary: string;
}

// Étape "FINAL PRODUCT PASS" (point 6) : chaque projet Démo raconte désormais UN SEUL projet,
// du plan au rendu. Les parcours architecturaux montrent la villa de démonstration « Aurore » et
// l'appartement « Lumière » — les mêmes que dans tout le reste de l'interface — photographiés dans
// le Studio réel puis rendus. Les parcours Photo Studio montrent la sortie RÉELLE de Photo Studio.
// Plus d'assemblage « plan A + maison B + rendu C ».
export const DEMO_PROJECTS: DemoProject[] = [
  {
    slug: "appartement-contemporain",
    title: "Appartement contemporain",
    workflow: "Design intérieur",
    stages: ["Plan", "Scène 3D", "Matériaux", "Rendu"],
    cover: "/media/tools/interieur.webp",
    gallery: ["/media/tools/amenagement.webp", "/media/tools/mobilier.webp", "/media/tools/interieur.webp"],
    summary: "Un plan d'appartement importé, compris pièce par pièce, puis transformé en scène 3D aménageable : mobilier, matériaux, lumière, jusqu'au rendu photoréaliste final.",
  },
  {
    slug: "villa-exterieur",
    title: "Villa & extérieur",
    workflow: "Projet immobilier",
    stages: ["Photo extérieure", "Transformation jardin", "Rendu"],
    cover: "/media/tools/rendu-apres.webp",
    gallery: ["/media/tools/plan-2d.webp", "/media/tools/plan-vers-3d.webp", "/media/tools/paysagisme.webp", "/media/tools/rendu-apres.webp"],
    summary: "Une façade et ses volumes extérieurs, retravaillés avec de nouveaux matériaux et un nouvel aménagement paysager, pour une présentation commerciale soignée.",
  },
  {
    slug: "salon-photo-studio",
    title: "Salon — Photo Studio",
    workflow: "Mise en scène mobilier",
    stages: ["Photo originale", "Redesign", "Produit intégré"],
    cover: "/media/home/real-photo-studio-result.webp",
    gallery: ["/media/home/showcase-living.webp", "/media/home/real-photo-studio-result.webp"],
    summary: "Une photo de salon existante, retravaillée avec Photo Studio : nouvelle ambiance, nouveaux matériaux, puis un produit de référence intégré à la pièce.",
  },
  {
    slug: "cabinet-architecture",
    title: "Cabinet d'architecture",
    workflow: "Projet immobilier",
    stages: ["Plan client", "Scène 3D", "Matériaux", "Présentation"],
    cover: "/media/tools/plan-2d.webp",
    gallery: ["/media/tools/plan-2d.webp", "/media/tools/structure.webp", "/media/tools/facade.webp"],
    summary: "Un plan client scanné, transformé en scène 3D explorable en quelques minutes, prête pour une présentation commerciale sans logiciel supplémentaire.",
  },
  {
    slug: "vendeur-mobilier",
    title: "Vendeur de mobilier",
    workflow: "Mise en scène mobilier",
    stages: ["Produit", "Mise en situation", "Rendu", "Vidéo"],
    cover: "/media/home/real-photo-studio-result.webp",
    gallery: ["/media/home/seller-interior.webp", "/media/home/real-photo-studio-result.webp"],
    video: "/media/home/kitchen-interior.mp4",
    summary: "Un canapé placé dans une vraie pièce, mis en lumière, puis transformé en rendu et en courte vidéo de présentation pour un catalogue en ligne.",
  },
  {
    // Étape "CONSOLIDATION PRODUIT", point 36 : le parcours designer (Imagine → variantes →
    // résultat) manquait à la série, alors que c'est exactement le chemin d'un décorateur ou d'un
    // architecte d'intérieur qui explore plusieurs directions avant d'en retenir une.
    slug: "designer-imagine",
    title: "Designer — Imagine",
    workflow: "Design intérieur",
    stages: ["Pièce", "Imagine", "Variantes", "Résultat"],
    cover: "/media/tools/materiaux.webp",
    gallery: ["/media/tools/amenagement.webp", "/media/tools/interieur.webp", "/media/home/real-photo-studio-result.webp"],
    summary: "Une pièce décrite en une phrase, plusieurs directions de style proposées côte à côte, puis celle qui convient appliquée à la scène : matériaux, mobilier et lumière changent d'un coup, sans jamais toucher à l'architecture.",
  },
];

export function getDemoProject(slug: string): DemoProject | undefined {
  return DEMO_PROJECTS.find((project) => project.slug === slug);
}
