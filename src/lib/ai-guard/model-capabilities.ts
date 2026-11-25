// CAPACITÉS DES MODÈLES IA (ticket « SIMPLIFIER REAL3DRENDER + CHOIX DE L'IA », points 8 à 10).
//
// Pourquoi ce fichier existe. Jusqu'ici, le produit savait quels FOURNISSEURS il sait appeler
// (provider-catalog.ts) et quels MODÈLES chacun publie (listImageCapableModels, listFalImageModels…),
// mais rien ne disait ce qu'un modèle donné sait réellement FAIRE. Conséquence : le sélecteur de
// modèle du Render Studio proposait, pour un remplacement de canapé, des modèles incapables de lire
// plusieurs images de référence — donc incapables de voir le produit. C'est exactement le « faux
// choix » que le ticket interdit.
//
// Règle de fond, identique à celle de provider-catalog.ts : on ne déclare QUE ce qui est vrai.
// Chaque profil porte donc son niveau de preuve :
//   "verified"  -> toutes les capacités listées sont constatées dans CE dépôt ;
//   "mixed"     -> seules verifiedCapabilities sont constatées pour ce couple fournisseur/modèle ;
//   "declared"  -> annoncé par le fournisseur dans son catalogue public, jamais vérifié ici.
// Un modèle inconnu ne reçoit AUCUNE capacité qualitative : il garde le strict minimum que le
// catalogue a déjà prouvé (savoir lire une image et en produire une), et rien de plus.
//
// Ce module est PUR : aucun appel réseau, aucune lecture de clé, aucun import de composant. Les
// composants ne doivent jamais tester un nom de modèle en dur — ils appellent ces fonctions.

/** Ce qu'un modèle sait faire. Vocabulaire fermé : ajouter une entrée ici oblige à dire, pour
 *  chaque famille ci-dessous, si elle la possède ou non. */
export type ModelCapability =
  | "text_to_image"
  | "image_edit"
  | "inpainting"
  | "mask_input"
  | "multi_image_reference"
  | "product_reference"
  | "product_identity"
  | "architecture_preservation"
  | "structure_conditioning"
  | "environment_generation"
  | "panorama";

export const MODEL_CAPABILITY_LABELS: Record<ModelCapability, string> = {
  text_to_image: "Génère une image depuis du texte",
  image_edit: "Modifie une image existante",
  inpainting: "Reconstruit une zone effacée",
  mask_input: "Accepte un masque natif",
  multi_image_reference: "Lit plusieurs images de référence",
  product_reference: "Prend un produit en référence",
  product_identity: "Préserve l'identité du produit",
  architecture_preservation: "Préserve l'architecture",
  structure_conditioning: "Se contraint sur une carte de profondeur",
  environment_generation: "Compose un environnement",
  panorama: "Produit un panoramique équirectangulaire",
};

/** Les TÂCHES réelles du produit. Une tâche = une intention utilisateur, pas un écran. */
export type AiTaskType =
  | "photo-edit"
  | "photo-replace"
  | "photo-remove"
  | "photo-add"
  | "photo-material"
  | "render-architecture"
  | "render-staging"
  | "render-product"
  | "tour-panorama";

export interface TaskProfile {
  id: AiTaskType;
  label: string;
  /** Sans TOUTES ces capacités, un modèle ne peut pas exécuter la tâche : il n'est pas proposé. */
  required: ModelCapability[];
  /** Améliore le résultat sans être indispensable : sert au classement, jamais au filtrage. */
  preferred: ModelCapability[];
  /** Ce que la recommandation cherche à protéger en priorité, en une phrase affichable. */
  priority: string;
}

export const TASK_PROFILES: Record<AiTaskType, TaskProfile> = {
  "render-product": {
    id: "render-product", label: "Photographier un objet 3D",
    required: ["image_edit"], preferred: ["product_identity"],
    priority: "Conservation du meuble, de ses matières et de son logo",
  },
  // Retouche générique : toute l'image, ou une zone « Changer » sans produit joint. Rien de plus
  // qu'une édition d'image n'est exigé — exiger davantage écarterait des modèles parfaitement
  // capables, ce qui serait un faux filtre.
  "photo-edit": {
    id: "photo-edit", label: "Modifier une photo",
    required: ["image_edit"],
    preferred: ["architecture_preservation", "multi_image_reference"],
    priority: "Préservation de la pièce",
  },
  "photo-replace": {
    id: "photo-replace", label: "Remplacer un produit dans une photo",
    // Le produit arrive comme IMAGE SUPPLÉMENTAIRE (photo + masque + produit, voir
    // photo-redesign-provider.ts) : un modèle mono-référence ne le verra littéralement jamais.
    required: ["image_edit", "multi_image_reference", "product_reference"],
    preferred: ["product_identity", "inpainting", "mask_input"],
    priority: "Fidélité du produit",
  },
  "photo-remove": {
    id: "photo-remove", label: "Supprimer un objet d'une photo",
    required: ["image_edit", "inpainting"],
    preferred: ["inpainting", "mask_input", "multi_image_reference"],
    priority: "Reconstruction du fond",
  },
  "photo-add": {
    id: "photo-add", label: "Ajouter un élément dans une photo",
    required: ["image_edit"],
    preferred: ["multi_image_reference", "product_reference", "product_identity"],
    priority: "Intégration dans la lumière de la photo",
  },
  "photo-material": {
    id: "photo-material", label: "Changer une matière dans une photo",
    required: ["image_edit"],
    preferred: ["inpainting", "mask_input"],
    priority: "Préservation du reste de la pièce",
  },
  "render-architecture": {
    id: "render-architecture", label: "Rendu photoréaliste du projet",
    required: ["image_edit"],
    preferred: ["structure_conditioning", "architecture_preservation"],
    priority: "Conservation de la géométrie",
  },
  "render-staging": {
    id: "render-staging", label: "Rendu avec mise en situation",
    required: ["image_edit"],
    preferred: ["structure_conditioning", "architecture_preservation", "environment_generation"],
    priority: "Décor crédible, architecture intacte",
  },
  // Aucun modèle de ce dépôt ne produit d'équirectangulaire 2:1. La tâche existe donc dans le
  // vocabulaire, et ne renvoie AUCUN modèle compatible — ce qui est la réponse honnête tant que le
  // moteur 360 n'est pas écrit (sprint séparé, voir point 22 du ticket).
  "tour-panorama": {
    id: "tour-panorama", label: "Panorama de visite 360°",
    required: ["panorama"],
    preferred: [],
    priority: "Panoramique équirectangulaire réel",
  },
};

export interface ModelProfile {
  provider: string;
  model: string;
  capabilities: ModelCapability[];
  /** Une preuve partielle reste « mixed » ; elle ne certifie jamais le profil entier. */
  evidence: "verified" | "declared" | "mixed";
  /** Capacités observées lors d'un appel réel avec CE fournisseur et CET identifiant.
   * Une génération réussie ne certifie ni l'identité du produit ni l'architecture. */
  verifiedCapabilities: ModelCapability[];
  /** Une phrase affichable disant D'OÙ vient cette information. Jamais une promesse commerciale. */
  note: string;
  /** Nombre d'images de référence RÉELLEMENT envoyables. 1 = mono-référence. */
  maxReferenceImages: number;
}

// --- Ce que NOTRE code impose, avant même de parler de modèles ---------------------------------
//
// image-edit-core.ts n'implémente d'édition d'image que pour ces quatre fournisseurs. Un
// fournisseur absent d'ici ne peut exécuter AUCUNE tâche image, quel que soit son catalogue.
const IMAGE_EDIT_PROVIDERS = new Set(["openrouter", "google", "replicate", "fal"]);

// Aucun des quatre clients n'expose de paramètre de masque natif : le masque est envoyé comme IMAGE
// (aplat magenta, voir photo-mask.ts). "mask_input" est donc faux partout — et c'est justement
// pourquoi "multi_image_reference" est requis dès qu'une zone doit être effacée.
const NATIVE_MASK_PROVIDERS = new Set<string>();

interface FamilyRule {
  id: string;
  pattern: RegExp;
  capabilities: ModelCapability[];
  evidence: ModelProfile["evidence"];
  note: string;
  maxReferenceImages: number;
}

// L'ORDRE compte : la première famille qui reconnaît l'identifiant gagne. Les règles les plus
// spécifiques sont donc écrites en premier.
const FAMILIES: FamilyRule[] = [
  {
    // fal.ai expose Kontext derrière un endpoint dont le schéma OpenAPI déclare `image_url` — UNE
    // seule image (voir FalImageEditClient : deux références lèvent MODEL_SINGLE_REFERENCE).
    id: "flux-kontext",
    pattern: /flux[-/]?(pro\/)?kontext/i,
    capabilities: ["text_to_image", "image_edit", "inpainting", "product_reference", "architecture_preservation", "environment_generation"],
    evidence: "declared",
    note: "Retouche et suppression annoncées par Black Forest Labs (docs.bfl.ml/kontext/kontext_overview). Une seule image de référence : ce modèle ne peut pas voir un produit en plus de la photo.",
    maxReferenceImages: 1,
  },
  {
    // L'adapter de rendu lui envoie RÉELLEMENT une carte de profondeur (control_lora_image_url,
    // voir image-render-adapters.ts) : le conditionnement structurel n'est pas une promesse, il est
    // câblé. La qualité du résultat, elle, n'a pas été mesurée ici.
    id: "flux-control-depth",
    pattern: /flux-control-lora-depth/i,
    capabilities: ["image_edit", "structure_conditioning", "architecture_preservation", "environment_generation"],
    evidence: "declared",
    note: "Conditionné sur la carte de profondeur de la scène, réellement envoyée par le moteur de rendu. Une seule image de référence.",
    maxReferenceImages: 1,
  },
  {
    // Aptitudes annoncées : https://ai.google.dev/gemini-api/docs/image-generation
    // Les preuves locales sont attachées ci-dessous aux identifiants réellement appelés.
    id: "gemini-image",
    pattern: /(nano-banana|gemini[-.\d]*(flash|pro)?-?image)/i,
    capabilities: ["text_to_image", "image_edit", "inpainting", "multi_image_reference", "product_reference", "product_identity", "architecture_preservation", "environment_generation"],
    evidence: "declared",
    note: "Édition, effacement par instruction et cohérence visuelle annoncés par Google. Ce parcours utilise une image de zone, pas un masque natif. La forme du produit et l'architecture doivent être contrôlées sur chaque résultat ; elles ne sont pas garanties par le modèle.",
    maxReferenceImages: 4,
  },
  {
    id: "qwen-image-edit",
    pattern: /qwen[-/]?image[-/]?edit/i,
    capabilities: ["text_to_image", "image_edit", "multi_image_reference", "product_reference"],
    evidence: "declared",
    note: "Édition d'image multi-références annoncée par le fournisseur, non vérifiée ici.",
    maxReferenceImages: 2,
  },
  {
    id: "seedream",
    pattern: /seedream|seededit/i,
    capabilities: ["text_to_image", "image_edit", "multi_image_reference", "product_reference"],
    evidence: "declared",
    note: "Édition d'image annoncée par le fournisseur, non vérifiée ici.",
    maxReferenceImages: 2,
  },
];

// Preuves : docs/evidence/functional-glb-sprint (A/B/C) et application-completion/photo.
// A/B prouvent l'édition et le décor ; C et l'essai 3D prouvent la transmission des
// références, mais ont justement échoué au contrôle d'identité/intégration.
const VERIFIED_CAPABILITIES: Record<string, ModelCapability[]> = {
  "openrouter:google/gemini-2.5-flash-image": ["image_edit", "environment_generation"],
  "openrouter:google/gemini-3.1-flash-image": ["image_edit", "multi_image_reference", "product_reference", "environment_generation"],
};

function withEvidence(profile: Omit<ModelProfile, "verifiedCapabilities">): ModelProfile {
  const verifiedCapabilities = (VERIFIED_CAPABILITIES[`${profile.provider}:${profile.model}`] ?? []).filter(capability => profile.capabilities.includes(capability));
  return { ...profile, verifiedCapabilities, evidence: verifiedCapabilities.length === 0 ? "declared" : verifiedCapabilities.length === profile.capabilities.length ? "verified" : "mixed" };
}

/** Profil d'un modèle pour un fournisseur donné. Un fournisseur sans client d'édition d'image ne
 *  reçoit AUCUNE capacité : ce n'est pas un modèle inconnu, c'est un appel que ce code ne sait pas
 *  faire. */
export function capabilitiesFor(provider: string, model: string): ModelProfile {
  if (!IMAGE_EDIT_PROVIDERS.has(provider)) {
    return withEvidence({ provider, model, capabilities: [], evidence: "declared", note: "Aucun client d'édition d'image n'existe pour ce fournisseur dans ce produit.", maxReferenceImages: 0 });
  }
  const family = FAMILIES.find((rule) => rule.pattern.test(model));
  if (!family) {
    // Modèle inconnu : le catalogue du fournisseur a déjà prouvé qu'il lit une image et en produit
    // une (voir selectImageCapableModels/selectFalImageModels). On s'en tient EXACTEMENT à ça.
    return withEvidence({
      provider, model, capabilities: ["text_to_image", "image_edit"], evidence: "declared",
      note: "Modèle non répertorié ici. Le catalogue du fournisseur le déclare capable de partir d'une image et d'en produire une ; rien d'autre n'est garanti.",
      maxReferenceImages: 1,
    });
  }
  const capabilities = [...family.capabilities];
  if (NATIVE_MASK_PROVIDERS.has(provider) && !capabilities.includes("mask_input")) capabilities.push("mask_input");
  // fal.ai décide du nombre d'images d'après le schéma du modèle, pas d'après sa famille : un
  // endpoint fal en `image_url` refuse la seconde image (MODEL_SINGLE_REFERENCE). On ne promet donc
  // le multi-références sur fal que pour les endpoints d'édition qui l'acceptent réellement.
  if (provider === "fal" && !/\/edit$|image_urls|multi/i.test(model)) {
    return withEvidence({ provider, model, capabilities: capabilities.filter((entry) => entry !== "multi_image_reference"), evidence: family.evidence, note: `${family.note} Sur fal.ai, cet endpoint n'est pas vérifié comme acceptant plusieurs images.`, maxReferenceImages: 1 });
  }
  // Documented input capacity, not a new claim of visual fidelity. Google and
  // OpenRouter's public /api/v1/images/models catalogue list 14 for these IDs:
  // https://ai.google.dev/gemini-api/docs/image-generation#use_up_to_14_reference_images
  // Other providers/endpoints retain their existing limits.
  const geminiMultiImage = (provider === "google" || provider === "openrouter") && /^(?:google\/)?gemini-(?:3\.1-flash-image|3-pro-image)$/.test(model);
  return withEvidence({ provider, model, capabilities, evidence: family.evidence, note: family.note, maxReferenceImages: geminiMultiImage ? 14 : /gemini-2\.5-/.test(model) ? 3 : family.maxReferenceImages });
}

export function modelSupportsTask(provider: string, model: string, task: AiTaskType): boolean {
  const profile = capabilitiesFor(provider, model);
  return TASK_PROFILES[task].required.every((capability) => profile.capabilities.includes(capability));
}

/** Ce qui MANQUE à un modèle pour la tâche demandée — à afficher plutôt qu'un simple grisage. */
export function missingCapabilities(provider: string, model: string, task: AiTaskType): ModelCapability[] {
  const profile = capabilitiesFor(provider, model);
  return TASK_PROFILES[task].required.filter((capability) => !profile.capabilities.includes(capability));
}

export interface RankedModel { profile: ModelProfile; score: number; matched: ModelCapability[] }

/** Score de classement. Une capacité PRÉFÉRÉE vaut 2, une preuve réelle vaut 1 : un modèle vérifié
 *  ici ne peut pas passer devant un modèle qui coche une capacité utile de plus, mais départage deux
 *  modèles équivalents. Aucun poids commercial, aucune préférence de marque. */
function scoreOf(profile: ModelProfile, task: AiTaskType): { score: number; matched: ModelCapability[] } {
  const matched = TASK_PROFILES[task].preferred.filter((capability) => profile.capabilities.includes(capability));
  return { score: matched.length * 2 + (profile.verifiedCapabilities.some(capability => [...TASK_PROFILES[task].required, ...TASK_PROFILES[task].preferred].includes(capability)) ? 1 : 0), matched };
}

/** Les modèles RÉELLEMENT utilisables pour cette tâche, du plus adapté au moins adapté. Un modèle
 *  qui ne remplit pas les capacités requises est ABSENT, jamais grisé en bas de liste.
 *
 *  À SCORE ÉGAL, LE MODÈLE CONFIGURÉ PAR LA PLATEFORME PASSE DEVANT. L'ordre alphabétique départageait
 *  seul, et « google/gemini-2.5-flash-image » précède « google/gemini-3.1-flash-image » : sur Nighty
 *  Nine (mise en situation, vue axonométrique), le panneau recommandait donc 2.5, qui a déplacé la
 *  caméra deux fois — rejet architectural justifié —, alors que la plateforme est configurée sur
 *  3.1, qui a conservé la même vue (silhouette 5 %, bâtiment 4 %, toiture 1 %). Le choix de
 *  l'exploitant ne crée aucun score : il ne départage que deux modèles déjà équivalents, et un
 *  modèle configuré absent des candidats laisse l'ordre inchangé. */
export function rankModelsForTask(provider: string, models: Array<{ id: string; name?: string }>, task: AiTaskType, referenceImageCount = 1, configuredModel?: string | null): RankedModel[] {
  return models
    .filter((model) => modelSupportsTask(provider, model.id, task) && capabilitiesFor(provider, model.id).maxReferenceImages >= referenceImageCount)
    .map((model) => {
      const profile = capabilitiesFor(provider, model.id);
      return { profile, ...scoreOf(profile, task) };
    })
    .sort((a, b) => b.score - a.score || Number(b.profile.model === configuredModel) - Number(a.profile.model === configuredModel) || a.profile.model.localeCompare(b.profile.model));
}

/** Le modèle recommandé pour cette tâche, ou `null` si aucun ne convient — auquel cas l'interface
 *  doit le DIRE, pas retomber sur un modèle incapable. */
export function recommendModelForTask(provider: string, models: Array<{ id: string; name?: string }>, task: AiTaskType, referenceImageCount = 1, configuredModel?: string | null): RankedModel | null {
  return rankModelsForTask(provider, models, task, referenceImageCount, configuredModel)[0] ?? null;
}
