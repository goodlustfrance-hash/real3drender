// Catalogue COMMUN administrable (étape "CONSOLIDATION PRODUIT", points 16/17/24) — types purs,
// aucune dépendance node:fs/next : réutilisables côté serveur (store, handlers) ET côté client
// (console admin, bibliothèque). Le principe fondamental de cette étape : la collection
// Real3DRender livrée dans le code (assetCatalog, src/lib/3d/asset-catalog.ts) reste la SOURCE des
// modèles réellement présents sur disque, et ce document ne porte que des SURCHARGES éditoriales
// (nom, catégorie, statut, ordre, Premium...) plus, éventuellement, des assets entièrement ajoutés
// depuis l'administration. Aucun asset du code n'est jamais supprimé par ce document : il peut être
// masqué ou archivé, jamais effacé — un projet existant qui le référence doit continuer à s'ouvrir.

import type { AssetDefinition } from "../3d/types";

/** `published` : visible partout. `hidden` : retiré des listes publiques (catalogue, bibliothèque)
 *  mais encore proposé à l'administrateur. `archived` (étape point 17) : retiré de la bibliothèque
 *  pour les NOUVEAUX projets, tout en restant résolvable pour les projets qui l'utilisent déjà —
 *  c'est la seule façon sûre de retirer un modèle médiocre sans casser l'existant. */
export type CommonAssetStatus = "published" | "hidden" | "archived";

export const COMMON_ASSET_STATUSES: CommonAssetStatus[] = ["published", "hidden", "archived"];

export const COMMON_ASSET_STATUS_LABELS: Record<CommonAssetStatus, string> = {
  published: "Publié", hidden: "Masqué", archived: "Archivé",
};

export interface CommonAssetDimensions { width: number; depth: number; height: number }

/** Une vue du produit : son image, et le nom que l'administrateur lui a donné, s'il en a donné un. */
export interface CommonAssetView { url: string; label?: string }

/** Surcharge éditoriale d'UN asset commun. Chaque champ est FACULTATIF : absent = "on garde ce que
 *  le code déclare". `thumbnailFile`/`modelFile` désignent un fichier réellement téléversé dans
 *  data/common-catalog/<assetId>/ — jamais un chemin arbitraire (voir common-catalog-store.ts). */
export interface CommonAssetOverride {
  name?: string;
  categoryId?: string;
  description?: string;
  tags?: string[];
  style?: string;
  premium?: boolean;
  order?: number;
  status?: CommonAssetStatus;
  dimensions?: CommonAssetDimensions;
  thumbnailFile?: string;
  modelFile?: string;
  modelFormat?: "glb" | "gltf";
  updatedAt?: string;

  // --- Fiche produit COMMERCIALE (ticket « CATALOGUE COMMUN PRODUITS ») -------------------------
  // Ces champs décrivent le produit tel qu'on le vend, pas tel que le moteur 3D le pose. Ils sont
  // tous FACULTATIFS : un asset ancien n'en a aucun et reste parfaitement valide.
  /** Marque, quand elle existe. */
  brand?: string;
  /** Référence commerciale / SKU. */
  sku?: string;
  /** Prix public, dans `currency` (EUR par défaut). Jamais un prix inventé : absent = non affiché. */
  price?: number;
  currency?: string;
  /** Page du produit chez le fabricant ou le revendeur. */
  productUrl?: string;
  /** Matériaux, en toutes lettres : « Chêne massif, tissu bouclé ». */
  materials?: string;
  /** Dimensions DÉTAILLÉES en centimètres, par champ (voir product-measurements.ts) — distinctes
   *  de `dimensions` (mètres), qui dimensionne le modèle dans la scène. */
  measurements?: Record<string, number>;
  /** Images du produit, en plus de la miniature principale (`thumbnailFile`). L'ordre est celui
   *  choisi par l'administrateur : c'est l'ordre de la galerie. */
  galleryFiles?: string[];
  /** Nom de la vue, PAR FICHIER : « Face », « Trois quarts », « Profil », « Arrière », « Détail ».
   *  Indexé par nom de fichier et non par position, pour survivre à un réordonnancement. Absent =
   *  la fiche numérote simplement les vues, plutôt que d'affirmer un angle que personne n'a
   *  déclaré. */
  viewLabels?: Record<string, string>;
}

/** Asset entièrement CRÉÉ depuis l'administration (jamais présent dans le code) : il porte
 *  obligatoirement son propre fichier modèle et sa miniature, sinon il ne serait pas rendable. */
export interface CommonAssetAddition extends CommonAssetOverride {
  id: string;
  name: string;
  categoryId: string;
  createdAt: string;
}

/** Catégorie du catalogue commun (étape point 24 : "ne plus dépendre d'un enum TypeScript pour
 *  organiser le catalogue"). Les catégories `builtin` reprennent les identifiants historiques
 *  (AssetCategory) pour que les assets déjà classés gardent leur place : leur ID est stable et ne
 *  change JAMAIS, seul leur libellé, leur ordre et leur visibilité sont administrables. Une
 *  catégorie créée depuis l'admin reçoit un ID généré, tout aussi stable. */
export interface CommonCategory { id: string; label: string; order: number; hidden?: boolean; builtin: boolean }

export interface CommonCatalogDocument {
  version: 1;
  categories: CommonCategory[];
  overrides: Record<string, CommonAssetOverride>;
  additions: CommonAssetAddition[];
  /** Assets DÉFINITIVEMENT retirés par un administrateur (étape "FINAL PRODUCT PASS", point 11).
   *
   *  Jusqu'ici seuls les assets ajoutés depuis l'administration étaient supprimables : ceux livrés
   *  avec l'application restaient intouchables, ce que le point 11 refuse explicitement. Leurs
   *  fichiers vivent dans le dépôt et ne peuvent évidemment pas être effacés depuis l'interface —
   *  mais ce n'est pas ce qui compte pour l'utilisateur. Ce qui compte est : « un asset supprimé ne
   *  doit pas revenir après reload, restart PM2, rebuild ou déploiement ». Cette liste, persistée
   *  avec le reste du document, garantit exactement cela : l'asset disparaît de la bibliothèque
   *  active, de la vitrine publique et de l'administration, définitivement.
   *
   *  La suppression n'est autorisée que SANS dépendance (voir le handler) : aucun projet existant
   *  ne peut donc être cassé par une entrée de cette liste. */
  deleted?: string[];
}

export function createCommonCatalogDocument(): CommonCatalogDocument {
  return { version: 1, categories: [], overrides: {}, additions: [], deleted: [] };
}

/** Vue RÉSOLUE d'un asset commun : ce que l'interface affiche réellement, après application des
 *  surcharges. `origin` dit d'où vient l'asset — une information honnête pour l'administrateur,
 *  qui décide de ce qu'il peut supprimer physiquement (`admin` seulement) et de ce qu'il ne peut
 *  qu'archiver (`code`, dont les fichiers vivent dans le dépôt). */
export interface ResolvedCommonAsset extends AssetDefinition {
  origin: "code" | "admin";
  /** Fiche commerciale résolue (ticket « CATALOGUE COMMUN PRODUITS ») — jamais de valeur inventée :
   *  un champ non renseigné reste absent, et la fiche produit ne l'affiche pas. */
  brand?: string;
  productSku?: string;
  price?: number;
  currency?: string;
  productUrl?: string;
  materials?: string;
  measurements?: Record<string, number>;
  /** Vues du produit, miniature principale EN PREMIER. `label` n'existe que si un administrateur
   *  l'a réellement saisi. */
  gallery: CommonAssetView[];
  status: CommonAssetStatus;
  premium: boolean;
  order: number;
  description?: string;
  tags?: string[];
  overridden: boolean;
  /** Catégorie RÉELLEMENT affichée, administrable (voir CommonCategory). Distincte de `category`
   *  (AssetCategory), qui reste l'énumération que le moteur 3D et ses panneaux typés connaissent :
   *  déplacer un asset vers une catégorie créée depuis l'admin change `categoryId`/`categoryLabel`
   *  — donc le classement partout où le catalogue est PARCOURU — sans jamais forger une valeur
   *  d'`AssetCategory` qui n'existe pas dans le type. Limite documentée et assumée : les panneaux
   *  du Studio typés sur AssetCategory continuent de regrouper par `category`. */
  categoryId: string;
  categoryLabel: string;
}
