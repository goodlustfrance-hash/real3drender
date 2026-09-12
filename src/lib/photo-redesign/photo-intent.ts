// INTENTION D'ABORD, ZONE ENSUITE (ticket « LIVRAISON PRODUIT », point 3).
//
// CE QUI N'ALLAIT PAS
//
//   Le Photo Studio demandait la ZONE avant l'INTENTION. Tant qu'aucun rectangle n'était tracé, les
//   quatre actions (Changer / Ajouter / Supprimer / Modifier) s'affichaient GRISÉES, accompagnées
//   d'une phrase expliquant qu'elles ne servaient à rien. Le premier écran d'un produit de retouche
//   commençait donc par quatre boutons morts. Pire : deux listes cohabitaient — « Action sur la
//   zone » et « Que voulez-vous modifier ? » — qui posaient la MÊME question dans deux vocabulaires
//   différents, et dont l'une n'était qu'un jeu de phrases jointes à la demande.
//
//   L'ordre naturel est l'inverse : on sait CE QU'ON VEUT FAIRE avant de savoir OÙ. « Je veux
//   remplacer le canapé » précède « le canapé est ici ». C'est aussi l'ordre des produits de
//   référence du domaine.
//
// CE QUE CE MODULE EST — ET N'EST PAS
//
//   C'est une couche d'INTENTION au-dessus du moteur existant, pas un second moteur. Chaque
//   intention se traduit en réglages que le moteur connaît déjà et qui restent seuls transmis au
//   serveur : une PhotoZoneAction (photo-zone.ts), le besoin ou non d'une zone, le besoin ou non
//   d'un produit, et une action rapide éventuelle (photo-redesign-actions.ts). Aucun nouveau
//   pipeline, aucun nouveau seuil, aucun nouveau format d'échange : `isValidPhotoRedesignInput` et
//   `buildPhotoRedesignInstruction` reçoivent exactement ce qu'ils recevaient avant.
//
//   Conséquence voulue : ce fichier est PUR et entièrement testable sans navigateur, et l'interface
//   ne décide plus elle-même ce qui manque pour générer — elle le DEMANDE ici (voir photoIntentStep).
import type { PhotoZoneAction } from "./photo-zone.ts";

/** Les cinq intentions du premier écran. `redecorate` est la seule qui porte sur la pièce ENTIÈRE
 *  et donc la seule sans zone — c'est exactement ce qui la distingue des quatre autres. */
export type PhotoIntent = "replace" | "add" | "remove" | "modify" | "redecorate";

export const PHOTO_INTENTS: PhotoIntent[] = ["replace", "add", "remove", "modify", "redecorate"];

export interface PhotoIntentDescriptor {
  id: PhotoIntent;
  label: string;
  icon: string;
  hint: string;
  /** Action de zone RÉELLEMENT envoyée au moteur (photo-zone.ts). `null` pour une intention sans
   *  zone : rien n'est alors transmis, plutôt qu'une action de zone sans zone. */
  zoneAction: PhotoZoneAction | null;
  /** Action rapide cochée automatiquement (photo-redesign-actions.ts), quand l'intention a une
   *  traduction TEXTE utile pour le fournisseur. `null` quand la zone et le produit disent déjà
   *  tout : cocher une phrase de plus n'ajouterait rien. */
  actionId: string | null;
  needsZone: boolean;
  needsProduct: boolean;
  /** Consigne affichée à l'étape de désignation — la phrase que l'utilisateur lit AVANT de tracer.
   *  Elle nomme l'objet, jamais le mécanisme : le mot « masque » n'apparaît nulle part. */
  zonePrompt: string;
}

export const PHOTO_INTENT_DESCRIPTORS: Record<PhotoIntent, PhotoIntentDescriptor> = {
  replace: {
    id: "replace", label: "Remplacer un objet", icon: "⇄",
    hint: "Un meuble part, un autre prend sa place. Le reste de la pièce ne bouge pas.",
    zoneAction: "change", actionId: null, needsZone: true, needsProduct: true,
    zonePrompt: "Entourez l'objet à remplacer sur la photo.",
  },
  add: {
    id: "add", label: "Ajouter un objet", icon: "＋",
    hint: "Un élément de plus, à l'endroit que vous désignez. Rien n'est retiré.",
    zoneAction: "add", actionId: null, needsZone: true, needsProduct: true,
    zonePrompt: "Entourez l'endroit où poser le nouvel objet.",
  },
  remove: {
    id: "remove", label: "Supprimer un objet", icon: "⊘",
    hint: "L'objet disparaît, le sol et les murs sont reconstitués derrière lui.",
    // SEULE intention sans produit ET sans texte exigé : sans action rapide, la demande envoyée
    // serait VIDE et le moteur la refuserait (isValidPhotoRedesignInput exige une demande OU un
    // produit). « remove-element » porte donc la phrase. Verrouillé par un test.
    zoneAction: "remove", actionId: "remove-element", needsZone: true, needsProduct: false,
    zonePrompt: "Entourez l'objet à faire disparaître.",
  },
  modify: {
    id: "modify", label: "Modifier une zone", icon: "◐",
    hint: "Couleur, matière ou finition d'une surface. Sa forme et sa position restent intactes.",
    zoneAction: "material", actionId: null, needsZone: true, needsProduct: false,
    zonePrompt: "Entourez la surface à modifier : un mur, le sol, un plan de travail…",
  },
  redecorate: {
    id: "redecorate", label: "Redécorer toute la pièce", icon: "✧",
    hint: "Mobilier, matières et ambiance sont repris. Les murs et les ouvertures restent les mêmes.",
    zoneAction: null, actionId: "full-redesign", needsZone: false, needsProduct: false,
    zonePrompt: "",
  },
};

export function photoIntentDescriptor(intent: PhotoIntent): PhotoIntentDescriptor {
  return PHOTO_INTENT_DESCRIPTORS[intent];
}

/** Lecture défensive d'une intention venue de l'extérieur (URL, état persisté) : une valeur inconnue
 *  ne choisit RIEN plutôt que de décider à la place de l'utilisateur — même règle que
 *  readPhotoEntryPoint. Pure. */
export function readPhotoIntent(raw: unknown): PhotoIntent | null {
  return typeof raw === "string" && (PHOTO_INTENTS as string[]).includes(raw) ? raw as PhotoIntent : null;
}

/** Traduction d'un raccourci d'entrée (photo-redesign-actions.ts, `?action=`) vers l'intention
 *  correspondante, pour qu'un lien arrivant du catalogue ou d'un outil ouvre le Photo Studio À LA
 *  BONNE ÉTAPE plutôt que sur la question initiale. Les raccourcis qui portaient déjà une action de
 *  zone gardent EXACTEMENT la même, seule leur présentation change. */
export function intentForZoneAction(action: PhotoZoneAction): PhotoIntent {
  switch (action) {
    case "add": return "add";
    case "remove": return "remove";
    case "material": return "modify";
    default: return "replace";
  }
}

// --- PROGRESSION (point 30 : « ÉTAPE 1 / ÉTAPE 2 / ÉTAPE 3 quand nécessaire ») -------------------
//
// Une seule fonction décide de l'étape courante, et l'interface la LIT. Sans cela, chaque bloc
// jugeait lui-même s'il devait s'afficher, et deux blocs pouvaient se croire actifs en même temps —
// c'est exactement ce qui produisait un écran où tout était visible d'un coup.

export type PhotoIntentStepId = "intent" | "zone" | "product" | "style" | "detail" | "ready";

export interface PhotoIntentState {
  intent: PhotoIntent | null;
  hasZone: boolean;
  productCount: number;
  style: string | null;
  freeText: string;
}

export interface PhotoIntentStep {
  /** Étape à laquelle l'utilisateur en est RÉELLEMENT. */
  id: PhotoIntentStepId;
  /** Rang affiché (1, 2, 3…) et total, pour « ÉTAPE 2 sur 3 ». `null` tant qu'aucune intention
   *  n'est choisie : il n'y a pas encore de parcours dont on puisse compter les étapes. */
  index: number | null;
  total: number | null;
  /** Ce qu'il reste à faire, en une phrase, sans jargon. Vide quand tout est prêt. */
  message: string;
  /** Générer est-il possible en l'état ? Autorité unique de l'écran : le bouton lit CETTE valeur. */
  canGenerate: boolean;
}

/** Suite ORDONNÉE des étapes d'une intention. C'est elle qui donne « sur 3 » — jamais un nombre
 *  écrit en dur qui se désynchroniserait du parcours réel. Pure. */
export function photoIntentSteps(intent: PhotoIntent): PhotoIntentStepId[] {
  const descriptor = PHOTO_INTENT_DESCRIPTORS[intent];
  const steps: PhotoIntentStepId[] = ["intent"];
  if (descriptor.needsZone) steps.push("zone");
  if (descriptor.needsProduct) steps.push("product");
  if (intent === "redecorate") steps.push("style");
  if (intent === "modify") steps.push("detail");
  return steps;
}

/** Étape courante et droit de générer, déduits de l'état réel. AUCUNE intention choisie = étape 1,
 *  génération impossible : c'est la règle qui remplace les quatre boutons grisés — on ne montre pas
 *  une commande morte, on dit ce qui vient ensuite. Pure. */
export function photoIntentStep(state: PhotoIntentState): PhotoIntentStep {
  if (!state.intent) {
    return { id: "intent", index: null, total: null, message: "Choisissez ce que vous voulez modifier sur cette photo.", canGenerate: false };
  }
  const descriptor = PHOTO_INTENT_DESCRIPTORS[state.intent];
  const steps = photoIntentSteps(state.intent);
  const total = steps.length;
  const at = (id: PhotoIntentStepId, message: string): PhotoIntentStep =>
    ({ id, index: steps.indexOf(id) + 1, total, message, canGenerate: false });

  if (descriptor.needsZone && !state.hasZone) return at("zone", descriptor.zonePrompt);
  if (descriptor.needsProduct && state.productCount === 0) return at("product", "Choisissez le produit à utiliser : notre collection, vos produits, ou une photo de votre appareil.");
  if (state.intent === "redecorate" && !state.style) return at("style", "Choisissez un style pour la pièce.");
  if (state.intent === "modify" && !state.style && state.freeText.trim().length === 0) {
    return at("detail", "Dites la couleur ou la matière voulue : « mur beige », « parquet clair », « plan de travail en marbre ».");
  }
  return { id: "ready", index: total, total, message: "", canGenerate: true };
}
