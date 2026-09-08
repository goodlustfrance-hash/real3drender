// Résolution PURE du catalogue commun (étape "CONSOLIDATION PRODUIT", points 16/17/18/24) :
// assetCatalog (le code, source des fichiers réellement présents sur disque) + le document
// administrable (surcharges, catégories, ajouts) -> la liste que l'interface affiche. Aucune I/O,
// aucun import React : testable en Node nu, et utilisable aussi bien côté serveur que passée telle
// quelle à un composant client.
import { ASSET_CATEGORIES, assetCatalog } from "../3d/asset-catalog.ts";
import { demoFurnitureCatalog } from "../3d/furniture-catalog.ts";
import type { AssetCategory, AssetDefinition, FurnitureAssetRef, GltfAssetRef } from "../3d/types";
import type { CommonAssetAddition, CommonAssetOverride, CommonCatalogDocument, CommonCategory, ResolvedCommonAsset } from "./common-catalog-types";

/** URL publique d'un fichier téléversé depuis l'administration pour un asset commun — servi par
 *  /api/catalog/common/[id]/files/[filename] (route publique : un modèle 3D du catalogue commun
 *  doit être chargeable par la scène de n'importe quel utilisateur connecté, exactement comme
 *  /models/... l'est pour les assets du code). */
export function commonAssetFileUrl(assetId: string, filename: string): string {
  return `/api/catalog/common/${encodeURIComponent(assetId)}/files/${encodeURIComponent(filename)}`;
}

/** Catégories effectives : les 13 catégories historiques (identifiants STABLES, jamais renommés en
 *  base — seul leur libellé l'est) complétées/surchargées par le document administrable, puis les
 *  catégories créées depuis l'admin. Une catégorie du code absente du document garde son libellé et
 *  son ordre d'origine : le document ne décrit que ce qui a réellement été modifié. */
export function resolveCommonCategories(document: CommonCatalogDocument): CommonCategory[] {
  const stored = new Map(document.categories.map((category) => [category.id, category]));
  const builtins: CommonCategory[] = ASSET_CATEGORIES.map((id, index) => {
    const override = stored.get(id);
    return { id, label: override?.label ?? id, order: override?.order ?? index, hidden: override?.hidden ?? false, builtin: true };
  });
  const customs = document.categories.filter((category) => !category.builtin && !ASSET_CATEGORIES.includes(category.id as AssetCategory));
  return [...builtins, ...customs].sort((a, b) => a.order - b.order || a.label.localeCompare(b.label, "fr"));
}

/** Un asset n'est « réellement utilisable » que s'il pointe vers un vrai fichier 3D. Les entrées
 *  historiques du catalogue de démonstration portent un modelRef de la forme `placeholder:sofa` :
 *  aucun fichier derrière, seulement une boîte dessinée à la volée. */
function hasRealModel(base: AssetDefinition): boolean {
  return typeof base.modelRef === "string" && base.modelRef.length > 0 && !base.modelRef.startsWith("placeholder:");
}

function applyOverride(base: AssetDefinition, override: CommonAssetOverride | undefined, origin: "code" | "admin", index: number, categories: Map<string, CommonCategory>): ResolvedCommonAsset {
  const categoryId = override?.categoryId ?? base.category;
  const dimensions = override?.dimensions ?? base.defaultDimensions;
  // Galerie : la miniature principale d'abord, puis les autres images téléversées. C'est cet ordre
  // que la fiche produit lit — la première vue est celle que l'administrateur a choisie.
  const labels = override?.viewLabels ?? {};
  const files: Array<{ file?: string; url?: string }> = [
    { ...(override?.thumbnailFile ? { file: override.thumbnailFile } : { url: base.thumbnailRef }) },
    ...(override?.galleryFiles ?? []).map((file) => ({ file })),
  ];
  const gallery = files
    .map((entry) => {
      const url = entry.file ? commonAssetFileUrl(base.id, entry.file) : entry.url;
      if (typeof url !== "string" || url.length === 0) return null;
      const label = entry.file ? labels[entry.file] : undefined;
      return { url, ...(label ? { label } : {}) };
    })
    .filter((view): view is { url: string; label?: string } => view !== null);
  const thumbnailUrl = override?.thumbnailFile ? commonAssetFileUrl(base.id, override.thumbnailFile) : base.thumbnailRef;
  return {
    ...base,
    name: override?.name ?? base.name,
    style: override?.style ?? base.style,
    defaultDimensions: dimensions,
    thumbnailRef: thumbnailUrl,
    gallery,
    ...(override?.brand ? { brand: override.brand } : {}),
    ...(override?.sku ? { productSku: override.sku } : base.sku ? { productSku: base.sku } : {}),
    ...(typeof override?.price === "number" ? { price: override.price } : {}),
    ...(override?.currency ? { currency: override.currency } : {}),
    ...(override?.productUrl ? { productUrl: override.productUrl } : {}),
    ...(override?.materials ? { materials: override.materials } : {}),
    ...(override?.measurements && Object.keys(override.measurements).length > 0 ? { measurements: override.measurements } : {}),
    modelRef: override?.modelFile ? commonAssetFileUrl(base.id, override.modelFile) : base.modelRef,
    origin,
    // Statut PAR DÉFAUT lu sur l'asset lui-même (étape "CONSOLIDATION PRODUIT", point 18) : un
    // modèle marqué `retired` dans le code — daté, scolaire, victorien — arrive archivé, donc
    // absent de la bibliothèque, sans qu'aucune donnée d'administration ne soit nécessaire pour
    // une installation neuve. L'administrateur reste libre de le republier.
    //
    // Étape "FINAL PRODUCT PASS" (point 8) : un asset SANS modèle 3D réel arrive lui aussi archivé.
    // Ces entrées s'affichaient dans la bibliothèque active avec une pastille « En préparation » et
    // se posaient dans la scène sous la forme d'une boîte grise étiquetée — exactement ce que le
    // point 8 interdit : « Asset pas réellement utilisable -> absent de la bibliothèque active ».
    // Ils restent RÉSOLVABLES (voir resolveCommonFurnitureRefs) : un projet existant qui en
    // référence un continue de s'ouvrir et de se rendre à l'identique, et l'administrateur peut
    // toujours les republier ou leur attacher un vrai modèle.
    status: override?.status ?? (base.retired || !hasRealModel(base) ? "archived" : "published"),
    premium: override?.premium ?? base.premium ?? false,
    order: override?.order ?? index,
    description: override?.description,
    tags: override?.tags,
    overridden: override !== undefined,
    categoryId,
    categoryLabel: categories.get(categoryId)?.label ?? categoryId,
  };
}

function additionToDefinition(addition: CommonAssetAddition): AssetDefinition {
  return {
    id: addition.id,
    name: addition.name,
    // Un asset ajouté depuis l'admin est classé par `categoryId` (administrable). `category` reste
    // typé AssetCategory pour les panneaux 3D existants : on retombe sur "Décoration" quand la
    // catégorie choisie n'est pas l'une des 13 historiques — jamais une valeur forgée hors du type.
    category: (ASSET_CATEGORIES as string[]).includes(addition.categoryId) ? (addition.categoryId as AssetCategory) : "Décoration",
    modelRef: addition.modelFile ? commonAssetFileUrl(addition.id, addition.modelFile) : "",
    thumbnailRef: addition.thumbnailFile ? commonAssetFileUrl(addition.id, addition.thumbnailFile) : undefined,
    defaultDimensions: addition.dimensions,
    style: addition.style,
  };
}

/** TOUS les assets communs, quel que soit leur statut — la vue de l'administrateur. L'ordre est
 *  celui du catalogue de code, sauf `order` explicitement surchargé. */
export function resolveCommonCatalog(document: CommonCatalogDocument): ResolvedCommonAsset[] {
  const categories = new Map(resolveCommonCategories(document).map((category) => [category.id, category]));
  // Assets définitivement retirés par un administrateur (point 11) : ils disparaissent de TOUTES les
  // vues, administration comprise, et ne réapparaissent jamais — c'est le sens d'une suppression.
  const deleted = new Set(document.deleted ?? []);
  const fromCode = assetCatalog.filter((asset) => !deleted.has(asset.id)).map((asset, index) => applyOverride(asset, document.overrides[asset.id], "code", index, categories));
  const fromAdmin = document.additions.filter((addition) => !deleted.has(addition.id)).map((addition, index) => applyOverride(additionToDefinition(addition), addition, "admin", assetCatalog.length + index, categories));
  return [...fromCode, ...fromAdmin].sort((a, b) => a.order - b.order);
}

/** Vue PUBLIQUE : ce qu'un utilisateur voit dans la bibliothèque et le catalogue — jamais un asset
 *  masqué ni archivé (étape point 17 : un asset archivé disparaît pour les NOUVEAUX projets). Les
 *  assets Premium remontent en tête, à statut égal : c'est la seule hiérarchie éditoriale, jamais
 *  une liste d'identifiants privilégiés maintenue à la main. */
export function publicCommonCatalog(document: CommonCatalogDocument): ResolvedCommonAsset[] {
  return resolveCommonCatalog(document)
    .filter((asset) => asset.status === "published")
    .sort((a, b) => Number(b.premium) - Number(a.premium) || a.order - b.order);
}

/** Assets encore RÉSOLVABLES pour un projet existant : tout, statut compris. C'est la garantie du
 *  point 17 — archiver retire de la bibliothèque, jamais du moteur : un projet qui référence un
 *  asset archivé continue de s'ouvrir et de se rendre exactement comme avant. */
export function resolvableCommonAsset(document: CommonCatalogDocument, assetId: string): ResolvedCommonAsset | undefined {
  return resolveCommonCatalog(document).find((asset) => asset.id === assetId);
}

/** Références consommées par le MOTEUR (FurnitureAssetRef, jamais AssetDefinition) : le catalogue
 *  de code avec, quand elles existent, les surcharges administrateur réellement pertinentes pour le
 *  rendu (nom, modèle remplacé, miniature, dimensions), plus les assets ajoutés depuis l'admin.
 *  AUCUN filtrage par statut ici, à dessein : c'est cette liste qui permet à un projet existant de
 *  continuer à afficher un asset archivé (étape point 17). */
export function resolveCommonFurnitureRefs(document: CommonCatalogDocument): FurnitureAssetRef[] {
  const overridden = demoFurnitureCatalog.map((ref) => {
    const override = document.overrides[ref.id];
    if (!override) return ref;
    const model = override.modelFile
      ? { modelRef: commonAssetFileUrl(ref.id, override.modelFile), format: override.modelFormat ?? "glb" }
      : null;
    return {
      ...ref,
      ...(override.name ? { name: override.name } : {}),
      ...(override.dimensions ? { nominalDimensions: override.dimensions } : {}),
      ...(override.thumbnailFile ? { thumbnailRef: commonAssetFileUrl(ref.id, override.thumbnailFile) } : {}),
      // Remplacer le fichier modèle change aussi le `kind` : un placeholder auquel on téléverse un
      // vrai GLB devient un asset glTF réel, sinon le moteur continuerait de dessiner une boîte.
      ...(model ? { kind: "gltf" as const, format: model.format, modelRef: model.modelRef } : {}),
    } as FurnitureAssetRef;
  });
  const additions = document.additions
    .filter((addition): addition is typeof addition & { modelFile: string } => typeof addition.modelFile === "string")
    .map((addition): GltfAssetRef => ({
      kind: "gltf", format: addition.modelFormat ?? "glb", id: addition.id, name: addition.name,
      modelRef: commonAssetFileUrl(addition.id, addition.modelFile),
      thumbnailRef: addition.thumbnailFile ? commonAssetFileUrl(addition.id, addition.thumbnailFile) : undefined,
      nominalDimensions: addition.dimensions,
      metadata: { unit: "m", origine: "admin" },
    }));
  return [...overridden, ...additions];
}
