// PARCOURS VENDEUR / FABRICANT (ticket « PARCOURS VENDEUR / FABRICANT SIMPLE ET COMMERCIAL »).
//
// Même principe que architect-journey.ts et individual-journey.ts : aucun moteur créé ici, aucune
// capacité ajoutée. Ce module ORDONNE ce qui existe déjà — la bibliothèque produits, Produit →
// Pièce, les rendus, la vidéo — et calcule l'UNIQUE action recommandée à partir des données RÉELLES
// du compte : combien de produits, combien sont utilisables en photo, combien de mises en situation
// ont été produites, combien de visuels, combien de vidéos.
//
// Vocabulaire commercial, jamais interne : « Mes produits », « Mettre en situation », « Créer un
// visuel », « Créer une vidéo ».

export type SellerStepState = "done" | "current" | "todo";

export interface SellerStep {
  id: "produits" | "catalogue" | "situation" | "visuels" | "video";
  index: number;
  title: string;
  copy: string;
  media: string;
  href: string;
  cta: string;
  state: SellerStepState;
  /** Ce que le compte contient déjà pour cette étape — un compte, jamais une promesse. */
  detail?: string;
}

export interface SellerState {
  productCount: number;
  /** Produits réellement utilisables dans une pièce : ils ont une miniature. */
  productsWithPhoto: number;
  /** Produits pourvus d'un modèle 3D validé (plaçables dans un projet 3D). */
  productsWithModel: number;
  /** Catégories distinctes utilisées : c'est ce qui rend un catalogue navigable. */
  categoryCount: number;
  /** Produits pour lesquels une fiche est complète (marque ET référence ET dimensions). */
  documentedCount: number;
  /** Mises en situation déjà obtenues (une image générée avec au moins un produit). */
  stagedCount: number;
  /** Visuels commerciaux disponibles : versions de mise en situation + rendus 3D. */
  visualCount: number;
  videoCount: number;
  /** Le projet photo le plus récent du compte, quand il en existe un. */
  photoProjectId: string | null;
  /** Le projet 3D le plus récent pourvu d'un plan. */
  planProjectId: string | null;
}

export interface SellerJourney {
  steps: SellerStep[];
  /** L'UNIQUE action recommandée, celle du gros bouton. */
  next: { label: string; href: string; copy: string };
  /** Résumé du catalogue — « 3 produits · 2 utilisables en photo ». */
  summary: string | null;
}

const ADD_PRODUCT = "/bibliotheque/nouveau";
const LIBRARY = "/bibliotheque";
const NEW_PHOTO = "/projets/nouveau?type=photo";

const plural = (count: number, one: string, many = `${one}s`): string => `${count} ${count > 1 ? many : one}`;

/** Lien « Mettre en situation » avec des produits DÉJÀ sélectionnés (au plus huit, le plafond réel
 *  d'une génération). Sans produit, c'est simplement l'écran Produit → Pièce. */
export function stageProductsHref(productIds: string[]): string {
  const ids = productIds.filter((id) => id.length > 0).slice(0, 8);
  return ids.length > 0 ? `${NEW_PHOTO}&produits=${ids.map(encodeURIComponent).join(",")}` : NEW_PHOTO;
}

export function buildSellerJourney(state: SellerState, firstProductIds: string[] = []): SellerJourney {
  const photoProject = state.photoProjectId ? `/projets/${state.photoProjectId}` : NEW_PHOTO;
  // « Créer une vidéo » part TOUJOURS d'un visuel existant : dans une pièce photo le bouton vit sur
  // la pièce elle-même, dans un projet 3D il vit dans le panneau Rendu. Jamais une page à part.
  const videoHref = state.photoProjectId ? photoProject : state.planProjectId ? `/projets/${state.planProjectId}?outil=render` : NEW_PHOTO;

  const done = {
    produits: state.productCount > 0,
    // Un catalogue est « organisé » quand ses produits sont RÉELLEMENT exploitables, c'est-à-dire
    // pourvus de leur photo : c'est elle qui permet la mise en situation. Marque, référence et
    // dimensions enrichissent la fiche et sont affichées comme un compte, mais elles ne bloquent
    // pas la suite — un vendeur qui a trois produits en photo doit se voir proposer de les mettre
    // en situation, pas de retourner remplir des champs.
    catalogue: state.productsWithPhoto > 0,
    situation: state.stagedCount > 0,
    visuels: state.visualCount > 0,
    video: state.videoCount > 0,
  };

  const definitions: Array<Omit<SellerStep, "index" | "state">> = [
    {
      id: "produits",
      title: "Ajouter mes produits",
      copy: "Photos, plusieurs images, modèle 3D facultatif : votre bibliothèque privée.",
      media: "/media/tools/photo-meuble-hero.webp",
      href: ADD_PRODUCT,
      cta: state.productCount > 0 ? "Ajouter un produit" : "Ajouter mon premier produit",
      ...(state.productCount > 0 ? { detail: plural(state.productCount, "produit") } : {}),
    },
    {
      id: "catalogue",
      title: "Organiser mon catalogue",
      copy: "Catégories, dimensions, variantes, marque et référence, miniatures.",
      media: "/media/tools/mobilier.webp",
      href: LIBRARY,
      cta: "Ouvrir mes produits",
      ...(state.productCount > 0
        ? { detail: [
            state.productsWithPhoto < state.productCount ? `${state.productCount - state.productsWithPhoto} sans photo` : null,
            plural(state.categoryCount, "catégorie"),
            state.documentedCount > 0 ? `${state.documentedCount} fiche${state.documentedCount > 1 ? "s" : ""} complète${state.documentedCount > 1 ? "s" : ""}` : null,
            state.productsWithModel > 0 ? `${state.productsWithModel} avec modèle 3D` : null,
          ].filter(Boolean).join(" · ") }
        : {}),
    },
    {
      id: "situation",
      title: "Mettre mes produits dans une pièce",
      copy: "La photo de la pièce d'un client, vos produits dedans — jusqu'à huit à la fois.",
      media: "/media/tools/produit-piece-premium.webp",
      href: state.productsWithPhoto > 0 ? stageProductsHref(firstProductIds) : NEW_PHOTO,
      cta: "Mettre un produit en situation",
      ...(state.stagedCount > 0 ? { detail: plural(state.stagedCount, "mise en situation") } : {}),
    },
    {
      id: "visuels",
      title: "Créer mes visuels commerciaux",
      copy: "Plusieurs versions d'une même scène, à comparer puis à télécharger.",
      // Une vraie sortie de Photo Studio, pas une façade de villa : c'est ce que le vendeur produit.
      media: "/media/home/real-photo-studio-result.webp",
      href: photoProject,
      cta: "Créer un visuel",
      ...(state.visualCount > 0 ? { detail: plural(state.visualCount, "visuel") } : {}),
    },
    {
      id: "video",
      title: "Créer une vidéo",
      copy: "Un mouvement de caméra à partir du visuel que vous avez choisi.",
      media: "/media/home/seller-interior.webp",
      href: videoHref,
      cta: "Créer une vidéo",
      ...(state.videoCount > 0 ? { detail: plural(state.videoCount, "vidéo") } : {}),
    },
  ];

  const currentIndex = definitions.findIndex((definition) => !done[definition.id]);
  const steps: SellerStep[] = definitions.map((definition, index) => ({
    ...definition,
    index: index + 1,
    state: done[definition.id] ? "done" : index === currentIndex ? "current" : "todo",
  }));
  const current = steps[currentIndex === -1 ? steps.length - 1 : currentIndex];

  // Le résumé DIT l'état du catalogue, avec les mots du ticket : « 3 produits disponibles ».
  const summary = state.productCount > 0
    ? [`${plural(state.productCount, "produit")} disponible${state.productCount > 1 ? "s" : ""}`,
       state.productsWithPhoto > 0 ? `${state.productsWithPhoto} utilisable${state.productsWithPhoto > 1 ? "s" : ""} en photo` : null,
       state.stagedCount > 0 ? plural(state.stagedCount, "mise en situation") : null].filter(Boolean).join(" · ")
    : null;

  return { steps, next: { label: current.cta, href: current.href, copy: current.copy }, summary };
}

/** Les actions commerciales d'UN produit. Toutes mènent à un écran réel ; « Ajouter au projet »
 *  n'est proposée que si le produit a un modèle 3D — sans modèle, il n'est pas plaçable dans une
 *  scène, et prétendre le contraire enverrait le vendeur dans un mur. */
export function productActions(product: { id: string; hasThumbnail: boolean; hasModel: boolean }, planProjectId: string | null): Array<{ id: string; label: string; href: string }> {
  const actions = [{ id: "edit", label: "Modifier", href: `/bibliotheque/${product.id}` }];
  if (product.hasThumbnail) {
    actions.push({ id: "stage", label: "Mettre en situation", href: stageProductsHref([product.id]) });
  }
  if (product.hasModel) {
    actions.push({ id: "mockup", label: "Visuel sur fond transparent", href: `/bibliotheque/mockup?produit=${encodeURIComponent(product.id)}` });
    actions.push({ id: "project", label: "Ajouter au projet", href: planProjectId ? `/projets/${planProjectId}?outil=add&produit=${encodeURIComponent(`catalog:${product.id}`)}` : "/projets/nouveau?type=plan" });
  }
  return actions;
}
