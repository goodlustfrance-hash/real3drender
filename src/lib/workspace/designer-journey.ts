// PARCOURS DESIGNER / DÉCORATEUR (ticket « PARCOURS DESIGNER / DÉCORATEUR »).
//
// Comme les autres parcours (architecte, particulier, vendeur), ce module ne crée AUCUN moteur : il
// ordonne ce qui existe — Photo Studio et ses actions, les styles d'Imagine, la bibliothèque, le
// catalogue de matières, le rendu, la vidéo, la visite — et calcule l'unique action recommandée à
// partir du contenu RÉEL des projets.
//
// Deux natures de projet, jamais confondues : un projet PHOTO (transformation visuelle d'une photo
// réelle) et un projet 3D (scène complète, matières, caméra, rendu, 360°). Leurs promesses et leurs
// boutons sont distincts — un projet photo ne propose jamais une visite 360°, un projet 3D ne
// propose jamais « choisir un style sur la photo ».
import { PHOTO_STUDIO_ACTIONS } from "../photo-redesign/photo-redesign-actions.ts";
import { INSPIRATION_STYLES } from "./inspirations.ts";

export type DesignerStepState = "done" | "current" | "todo";

export interface DesignerStep {
  id: "transformer" | "direction" | "composer" | "matieres" | "presenter";
  index: number;
  title: string;
  copy: string;
  media: string;
  href: string;
  cta: string;
  state: DesignerStepState;
  detail?: string;
}

/** Ce que contient VRAIMENT un projet du compte, réduit à ce qui décide de la suite. */
export interface DesignerProjectState {
  id: string;
  name: string;
  kind: "photo" | "3d";
  hasPhoto: boolean;
  /** Versions obtenues sur la photo. */
  versionCount: number;
  /** Demandes réellement envoyées pour ces versions : elles disent ce qui a déjà été travaillé. */
  requests: string[];
  /** Versions produites avec au moins un produit du catalogue. */
  versionsWithProducts: number;
  hasPlan: boolean;
  furnitureCount: number;
  materialCount: number;
  renderCount: number;
  videoCount: number;
  tourPointCount: number;
}

export interface DesignerNextStep { title: string; cta: string; href: string }

export interface DesignerJourney {
  steps: DesignerStep[];
  next: { label: string; href: string; copy: string };
  summary: string | null;
}

const NEW_PHOTO = "/projets/nouveau?type=photo";
const LIBRARY = "/bibliotheque";

/** Fragments de demande correspondant à une famille d'actions du Photo Studio. Ils viennent des
 *  actions RÉELLES (photo-redesign-actions.ts) : c'est le texte réellement envoyé, donc la seule
 *  trace fiable de ce qui a déjà été travaillé sur une pièce — jamais un clic mémorisé. */
const fragmentsFor = (ids: string[]): string[] =>
  PHOTO_STUDIO_ACTIONS.filter((action) => ids.includes(action.id)).map((action) => action.promptFragment.toLowerCase());

const LAYOUT_FRAGMENTS = fragmentsFor(["add-furniture", "replace-furniture", "add-decor", "add-plants", "full-redesign"]);
const SURFACE_FRAGMENTS = fragmentsFor(["floor", "walls"]);

const requestsInclude = (requests: string[], fragments: string[]): boolean =>
  requests.some((request) => fragments.some((fragment) => request.toLowerCase().includes(fragment)));

/** Les huit styles proposés en tête du parcours : exactement ceux que le Photo Studio sait cocher
 *  (le libellé est vérifié par un test dédié), chacun avec sa vraie photo d'inspiration. */
export const DESIGNER_STYLES = INSPIRATION_STYLES;

/** Les actions du Photo Studio, telles qu'elles existent — remontées ici pour être visibles depuis
 *  le tableau de bord plutôt que découvertes au fond d'un panneau. */
export const DESIGNER_PHOTO_ACTIONS = PHOTO_STUDIO_ACTIONS;

/** Les douze familles de matières, avec la texture RÉELLE du catalogue en vignette. Les vignettes
 *  sont les mêmes textures, réduites une fois pour toutes à 96 px par
 *  scripts/build-material-thumbnails.mjs : les fichiers d'origine pèsent ~1 Mo chacun, et onze
 *  conversions simultanées au chargement du tableau de bord laissaient des vignettes vides (constaté
 *  en production). `materialId` est l'identifiant réel du matériau : le moteur de matières n'est pas
 *  touché, il est seulement rendu accessible. */
export interface DesignerMaterial { id: string; label: string; materialId: string; thumbnail: string | null; swatch?: string }

export const DESIGNER_MATERIALS: DesignerMaterial[] = [
  { id: "peinture", label: "Peinture", materialId: "paint-warm-white", thumbnail: null, swatch: "#f3ede2" },
  { id: "bois", label: "Bois", materialId: "wood-oak-natural", thumbnail: "/media/materials/bois.webp" },
  { id: "parquet", label: "Parquet", materialId: "wood-oak-parquet", thumbnail: "/media/materials/parquet.webp" },
  { id: "marbre", label: "Marbre", materialId: "stone-marble-white", thumbnail: "/media/materials/marbre.webp" },
  { id: "zellige", label: "Zellige", materialId: "zellige-glazed", thumbnail: "/media/materials/zellige.webp" },
  { id: "travertin", label: "Travertin", materialId: "stone-travertine-light", thumbnail: "/media/materials/travertin.webp" },
  { id: "carrelage", label: "Carrelage", materialId: "tile-ceramic-grey", thumbnail: "/media/materials/carrelage.webp" },
  { id: "beton", label: "Béton", materialId: "concrete-raw", thumbnail: "/media/materials/beton.webp" },
  { id: "terrazzo", label: "Terrazzo", materialId: "terrazzo-classic", thumbnail: "/media/materials/terrazzo.webp" },
  { id: "onyx", label: "Onyx", materialId: "onyx-honey", thumbnail: "/media/materials/onyx.webp" },
  { id: "metal", label: "Métal", materialId: "metal-brushed-steel", thumbnail: "/media/materials/metal.webp" },
  { id: "tissu", label: "Tissu", materialId: "fabric-woven-natural", thumbnail: "/media/materials/tissu.webp" },
];

/** La prochaine étape d'UN projet, déduite de son contenu. Le vocabulaire et les promesses
 *  dépendent de sa nature : une pièce photo ne se visite pas en 360°, une scène 3D ne « change pas
 *  de style » d'un clic. */
export function nextStepForDesignProject(project: DesignerProjectState): DesignerNextStep {
  const open = `/projets/${project.id}`;
  if (project.kind === "photo") {
    if (!project.hasPhoto) return { title: "Votre projet est créé", cta: "Ajouter la photo de l'espace", href: open };
    if (project.versionCount === 0) return { title: "Photo ajoutée", cta: "Choisir un style", href: open };
    if (project.versionsWithProducts === 0 && !requestsInclude(project.requests, LAYOUT_FRAGMENTS)) {
      return { title: "Style appliqué", cta: "Ajouter mobilier et décoration", href: open };
    }
    if (!requestsInclude(project.requests, SURFACE_FRAGMENTS)) {
      return { title: "Aménagement prêt", cta: "Finaliser matières et lumière", href: open };
    }
    if (project.videoCount === 0) return { title: "Projet prêt", cta: "Créer une vidéo", href: open };
    return { title: "Vidéo créée", cta: "Continuer ce projet", href: open };
  }
  if (!project.hasPlan) return { title: "Plans importés", cta: "Créer la scène 3D", href: open };
  if (project.furnitureCount === 0) return { title: "Scène prête", cta: "Ajouter mobilier et décoration", href: `${open}?outil=add` };
  if (project.materialCount === 0) return { title: "Aménagement prêt", cta: "Finaliser matières et lumière", href: `${open}?outil=materials` };
  if (project.renderCount === 0) return { title: "Projet prêt", cta: "Créer mon rendu", href: `${open}?outil=render` };
  if (project.videoCount === 0) return { title: "Rendu prêt", cta: "Créer une vidéo", href: `${open}?outil=render` };
  if (project.tourPointCount === 0) return { title: "Vidéo créée", cta: "Créer une visite 360°", href: `${open}?outil=tour` };
  return { title: "Projet complet", cta: "Continuer ce projet", href: open };
}

/** Libellé de la NATURE d'un projet : deux promesses différentes, jamais mélangées. */
export function projectKindLabel(kind: DesignerProjectState["kind"]): string {
  return kind === "photo" ? "Projet Photo" : "Projet 3D";
}

export function buildDesignerJourney(projects: DesignerProjectState[]): DesignerJourney {
  const photo = projects.find((project) => project.kind === "photo" && project.hasPhoto) ?? null;
  const scene = projects.find((project) => project.kind === "3d" && project.hasPlan) ?? null;
  const openPhoto = photo ? `/projets/${photo.id}` : NEW_PHOTO;
  const versions = projects.reduce((total, project) => total + project.versionCount, 0);
  const renders = projects.reduce((total, project) => total + project.renderCount, 0);
  const videos = projects.reduce((total, project) => total + project.videoCount, 0);
  const requests = projects.flatMap((project) => project.requests);
  const withProducts = projects.reduce((total, project) => total + project.versionsWithProducts, 0);

  const done = {
    transformer: photo !== null || scene !== null,
    direction: versions > 0,
    composer: withProducts > 0 || (scene?.furnitureCount ?? 0) > 0 || requestsInclude(requests, LAYOUT_FRAGMENTS),
    matieres: (scene?.materialCount ?? 0) > 0 || requestsInclude(requests, SURFACE_FRAGMENTS),
    presenter: renders > 0 || videos > 0 || (scene?.tourPointCount ?? 0) > 0,
  };

  const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count > 1 ? many : one}`;
  const definitions: Array<Omit<DesignerStep, "index" | "state">> = [
    {
      id: "transformer",
      title: "Transformer un espace",
      copy: "Une photo réelle : murs, sol, mobilier et décoration changent, la pièce reste la sienne.",
      media: "/media/home/real-photo-studio-result.webp",
      href: photo ? openPhoto : NEW_PHOTO,
      cta: photo ? "Ouvrir ma pièce" : "Transformer mon premier espace",
      ...(projects.length > 0 ? { detail: plural(projects.length, "projet") } : {}),
    },
    {
      id: "direction",
      title: "Créer une direction artistique",
      copy: "Huit styles, des variantes côte à côte : la direction se choisit en la voyant.",
      media: "/media/inspirations/japandi.webp",
      href: openPhoto,
      cta: "Choisir un style",
      ...(versions > 0 ? { detail: plural(versions, "version") } : {}),
    },
    {
      id: "composer",
      title: "Composer avec des produits",
      copy: "Collection Real3DRender et vos propres objets, posés dans la pièce, zone par zone.",
      media: "/media/tools/produit-piece-premium.webp",
      href: photo ? openPhoto : LIBRARY,
      cta: "Ajouter des références",
      ...(withProducts > 0 ? { detail: plural(withProducts, "version avec produits", "versions avec produits") } : {}),
    },
    {
      id: "matieres",
      title: "Finaliser matières et lumière",
      copy: "Bois, marbre, zellige, carrelage, tissus, métal — et l'ambiance lumineuse.",
      media: "/media/tools/materiaux-premium.webp",
      href: scene ? `/projets/${scene.id}?outil=materials` : openPhoto,
      cta: "Harmoniser les matières",
      ...(scene && scene.materialCount > 0 ? { detail: plural(scene.materialCount, "surface habillée", "surfaces habillées") } : {}),
    },
    {
      id: "presenter",
      title: "Présenter le projet",
      copy: "Rendu photoréaliste, versions à comparer, vidéo — et visite 360° sur un projet 3D.",
      media: "/media/tools/rendu-apres.webp",
      href: scene ? `/projets/${scene.id}?outil=render` : openPhoto,
      cta: renders > 0 || videos > 0 ? "Créer une vidéo" : "Créer mon rendu",
      ...(done.presenter
        ? { detail: [renders > 0 ? plural(renders, "rendu") : null, videos > 0 ? plural(videos, "vidéo") : null].filter(Boolean).join(" · ") }
        : {}),
    },
  ];

  const currentIndex = definitions.findIndex((definition) => !done[definition.id]);
  const steps: DesignerStep[] = definitions.map((definition, index) => ({
    ...definition,
    index: index + 1,
    state: done[definition.id] ? "done" : index === currentIndex ? "current" : "todo",
  }));
  const current = steps[currentIndex === -1 ? steps.length - 1 : currentIndex];

  // La recommandation suit le projet le plus avancé quand il y en a un : c'est SON étape suivante,
  // dite avec ses mots, plutôt qu'une consigne générale.
  const focus = photo ?? scene ?? null;
  const next = focus
    ? { label: nextStepForDesignProject(focus).cta, href: nextStepForDesignProject(focus).href, copy: nextStepForDesignProject(focus).title }
    : { label: current.cta, href: current.href, copy: current.copy };

  const summary = projects.length > 0
    ? [plural(projects.length, "projet"), versions > 0 ? plural(versions, "version") : null, renders > 0 ? plural(renders, "rendu") : null].filter(Boolean).join(" · ")
    : null;

  return { steps, next, summary };
}
