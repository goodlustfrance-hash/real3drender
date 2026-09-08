// Modèle de la médiathèque (tickets « FINITION ADMIN & VITRINE » puis « MÉDIAS PERSISTANTS /
// MEDIA-ID UNIQUEMENT »).
//
// CHANGEMENT D'IDENTITÉ, et c'est tout l'objet du second ticket : un média n'est plus identifié par
// son chemin physique (`media/home/hero-poster.webp`) mais par un `mediaId` stable. Le chemin
// devient une PROPRIÉTÉ du média (`legacyPath`), plus son identité — exactement ce qu'il faut pour
// que les octets puissent déménager (data/media/ aujourd'hui, S3 ou R2 demain) sans que rien ne
// bouge côté produit.
//
// Les médias livrés avec l'application gardent un `mediaId` DÉRIVÉ de leur chemin de registre :
// déterministe, identique sur tous les déploiements, jamais régénéré — sans quoi un redéploiement
// perdrait le lien entre un remplacement administré et son emplacement.
import { createHash } from "node:crypto";
import type { MediaProvenance } from "./media-registry.ts";

/** Métadonnées ÉDITORIALES d'un média, saisies par un administrateur. Toutes facultatives : un
 *  média sans titre reste un média, la médiathèque affiche alors son nom de fichier. */
export interface MediaMetadata {
  title?: string;
  description?: string;
  /** Texte alternatif — accessibilité. Distinct de la description : il décrit l'image, il ne la
   *  commente pas. */
  alt?: string;
  category?: string;
  /** Provenance COURANTE. Pour un fichier livré avec l'application, elle vient de
   *  MEDIA-SOURCES.md (voir media-registry.ts) ; pour un fichier téléversé depuis la console, elle
   *  vaut « Fourni par Real3DRender / Super Admin » tant que l'administrateur n'en saisit pas une
   *  autre. Jamais vide, jamais devinée. */
  provenance?: MediaProvenance;
}

export interface MediaHistoryEntry {
  /** Date du remplacement qui a écarté cette version. */
  at: string;
  /** Provenance de la version REMPLACÉE : conservée pour toujours (« Ne jamais perdre la
   *  provenance lors d'un remplacement »). */
  provenance?: MediaProvenance;
  /** Clé de stockage de la version précédente. Elle reste dans le MediaStorage : c'est elle que
   *  `restore()` relit, jamais un fichier retrouvé au hasard sur le disque. */
  storageKey?: string;
  mimeType?: string;
  bytes?: number;
}

/** Un média, tel qu'il est PERSISTÉ. Contient tout ce que le ticket demande de conserver :
 *  identité, type, nom, emplacement de stockage, MIME, mesures, poids, textes, provenance, usages,
 *  dates et historique de remplacement. */
export interface MediaRecord extends MediaMetadata {
  /** Identité métier, stable à vie. Ne contient jamais de chemin. */
  id: string;
  /** `code` : média livré avec l'application (public/media/**, voir MEDIA_REGISTRY) — son identité
   *  est dérivée de son chemin de registre, donc reproductible à chaque déploiement.
   *  `admin` : média téléversé depuis la médiathèque — identité tirée au sort une seule fois. */
  origin: "code" | "admin";
  kind: "image" | "video";
  /** Nom lisible du fichier d'origine — informatif, jamais une clé. */
  name: string;
  /** Emplacement des octets dans le MediaStorage. `null` pour un média livré qui n'a jamais été
   *  remplacé : ses octets sont ceux du dépôt, à `legacyPath`, et rien n'a été copié. */
  storageKey: string | null;
  mimeType: string;
  width?: number;
  height?: number;
  durationSeconds?: number;
  bytes?: number;
  /** Chemin public HISTORIQUE occupé par ce média (« media/home/hero-poster.webp »). Présent pour
   *  tous les médias livrés avec l'application, absent pour un média téléversé — qui n'a, lui,
   *  aucun chemin physique comme identité. C'est ce champ qui garantit qu'aucune URL publique
   *  existante n'est cassée pendant la transition. */
  legacyPath?: string;
  /** Emplacements que ce média téléversé occupe réellement (identifiés par `mediaId`). */
  usedFor?: string[];
  /** Média téléversé qui occupe actuellement cet emplacement, s'il y en a un (`mediaId`). */
  replacedBy?: string;
  createdAt: string;
  updatedAt: string;
  replacedAt?: string;
  history?: MediaHistoryEntry[];
}

export interface MediaLibraryDocument {
  version: 2;
  /** Indexé par `mediaId`. */
  records: Record<string, MediaRecord>;
}

export function createMediaLibraryDocument(): MediaLibraryDocument {
  return { version: 2, records: {} };
}

/** Identité d'un média livré avec l'application, DÉRIVÉE de son chemin de registre.
 *
 *  Déterministe à dessein : le même déploiement, sur une autre machine, doit retrouver exactement
 *  le même identifiant pour le même média — sinon un remplacement administré serait orphelin après
 *  un redéploiement. Le préfixe rend l'origine lisible dans les journaux et les URL d'API. */
export function mediaIdForPath(registryKey: string): string {
  return `m_${createHash("sha1").update(registryKey).digest("hex").slice(0, 16)}`;
}

const MEDIA_ID_PATTERN = /^m_[0-9a-f]{16}$|^u_[0-9a-f]{24}$/;

export function isMediaId(value: unknown): value is string {
  return typeof value === "string" && MEDIA_ID_PATTERN.test(value);
}

/** Identité d'un média TÉLÉVERSÉ : tirée au sort une seule fois, jamais dérivée d'un nom de
 *  fichier (deux imports du même nom sont deux médias distincts). */
export function newUploadedMediaId(random: () => string): string {
  return `u_${random().replace(/-/g, "").slice(0, 24)}`;
}

/** Vue RÉSOLUE d'un média : ce que la médiathèque affiche. Chaque champ mesuré (`width`,
 *  `height`, `durationSeconds`) vaut `null` quand le fichier ne le porte pas — jamais 0, jamais une
 *  estimation (voir media-probe.ts). */
export interface MediaLibraryItem {
  id: string;
  /** URL de lecture réelle : le chemin public historique pour un média livré, l'URL du stockage
   *  pour un média téléversé. C'est la SEULE chose qu'un composant a besoin de connaître. */
  url: string;
  /** Chemin public historique, quand il y en a un — affiché à titre informatif. */
  legacyPath?: string;
  storageKey: string | null;
  /** Nom du backend de stockage réellement utilisé (« local:data/media »). */
  storage: string;
  filename: string;
  kind: "image" | "video";
  origin: "code" | "admin";
  group: string;
  groupLabel: string;
  title?: string;
  description?: string;
  alt?: string;
  category?: string;
  mimeType: string;
  provenance?: MediaProvenance;
  history?: MediaHistoryEntry[];
  /** Emplacements RÉELS où le média est référencé (lus dans le code pour les médias livrés, dans
   *  `usedFor` pour les médias téléversés). Vide = utilisé nulle part. */
  usages: string[];
  bytes: number;
  width: number | null;
  height: number | null;
  durationSeconds: number | null;
  updatedAt: string | null;
  replacedAt?: string;
  /** `false` quand le média est référencé quelque part, ou qu'il est livré avec l'application :
   *  la médiathèque propose alors « Remplacer » plutôt que « Supprimer » (« Ne jamais produire
   *  d'image cassée silencieusement »). */
  deletable: boolean;
  deleteBlockedReason?: string;
}

/** Un chemin public administrable : `media/<groupe>/<fichier>`, sans remontée de répertoire. Ne
 *  sert plus d'identité (voir en tête de fichier) mais reste la garde qui interdit d'atteindre
 *  public/models, public/assets/textures ou public/brand. */
const PATH_PATTERN = /^media\/[a-z0-9-]{1,40}\/[A-Za-z0-9][A-Za-z0-9._-]{0,80}\.(webp|png|jpg|jpeg|mp4|webm)$/;

export function isSafeMediaPath(value: unknown): value is string {
  return typeof value === "string" && !value.includes("..") && PATH_PATTERN.test(value);
}

export const ADMIN_PROVENANCE: MediaProvenance = {
  note: "Fourni par Real3DRender / Super Admin",
  url: null,
  license: null,
  section: "Médiathèque",
};

/** Document de la version 1 (indexé par chemin public) — lu uniquement pour être migré. */
interface LegacyDocumentV1 {
  version: 1;
  records: Record<string, {
    origin?: "code" | "admin"; createdAt?: string; updatedAt?: string; replacedAt?: string;
    title?: string; description?: string; alt?: string; category?: string;
    provenance?: MediaProvenance; usedFor?: string[]; replacedBy?: string;
    history?: { at: string; provenance?: MediaProvenance; backup?: string }[];
  }>;
}

/** Migration v1 → v2, appliquée à la lecture. AUCUNE information n'est perdue : les textes, la
 *  provenance et l'historique suivent, et le chemin qui servait de clé devient `legacyPath`. Un
 *  média téléversé de la v1 (rangé sous media/bibliotheque/) garde son chemin le temps que le
 *  store le rapatrie dans le stockage persistant — voir media-library-store.ts, adoptLegacyUpload. */
export function migrateMediaDocument(raw: unknown): MediaLibraryDocument {
  if (!raw || typeof raw !== "object") return createMediaLibraryDocument();
  const document = raw as { version?: number };
  if (document.version === 2) return raw as MediaLibraryDocument;
  if (document.version !== 1) return createMediaLibraryDocument();

  const legacy = raw as LegacyDocumentV1;
  const migrated = createMediaLibraryDocument();
  for (const [path, record] of Object.entries(legacy.records ?? {})) {
    const origin = record.origin ?? "code";
    const id = mediaIdForPath(path);
    const now = new Date().toISOString();
    migrated.records[id] = {
      id,
      origin,
      kind: /\.(mp4|webm)$/.test(path) ? "video" : "image",
      name: path.split("/").pop() ?? path,
      // Les octets vivent encore à leur chemin public : aucun storageKey tant que le média n'a pas
      // été (re)déposé dans le stockage.
      storageKey: null,
      mimeType: "",
      legacyPath: path,
      ...(record.title ? { title: record.title } : {}),
      ...(record.description ? { description: record.description } : {}),
      ...(record.alt ? { alt: record.alt } : {}),
      ...(record.category ? { category: record.category } : {}),
      ...(record.provenance ? { provenance: record.provenance } : {}),
      ...(record.usedFor?.length ? { usedFor: record.usedFor.map(mediaIdForPath) } : {}),
      ...(record.replacedBy ? { replacedBy: mediaIdForPath(record.replacedBy) } : {}),
      ...(record.replacedAt ? { replacedAt: record.replacedAt } : {}),
      // Les sauvegardes v1 vivaient dans data/media-library/originals/ sous un nom aplati : on
      // conserve l'entrée d'historique (date + provenance) sans prétendre pouvoir la restaurer si
      // le fichier n'a pas été repris par le stockage.
      ...(record.history?.length ? { history: record.history.map((entry) => ({ at: entry.at, ...(entry.provenance ? { provenance: entry.provenance } : {}) })) } : {}),
      createdAt: record.createdAt ?? now,
      updatedAt: record.updatedAt ?? now,
    };
  }
  return migrated;
}
