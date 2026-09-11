// VALIDATION SERVEUR D'UN FICHIER IMPORTÉ DEPUIS L'APPAREIL (ticket « IMPORT LOCAL », point 5H).
//
// La règle du ticket, mot pour mot : « Ne jamais faire confiance uniquement au nom du fichier. »
// Ce module ne regarde donc jamais l'extension seule — il lit les OCTETS. L'extension ne sert qu'à
// départager un .gltf (JSON, sans signature binaire possible) d'un autre JSON.
//
// Il est PUR : aucun accès disque, aucun réseau. C'est ce qui permet de le tester avec de vrais
// fichiers construits en mémoire, et de l'appeler depuis la route sans monter de contexte.
import { detectModelFormat, isValidImageSignature, IMAGE_MIME_TYPES, type ImageMimeType } from "../files/file-signatures.ts";
import { validateCatalogModel } from "../catalog/catalog-model-validation.ts";
import { MAX_ASSET_IMAGE_BYTES, MAX_ASSET_MODEL_BYTES } from "./project-asset-limits.ts";

export type ProjectAssetKind = "image" | "model";

export interface ValidatedProjectAsset {
  kind: ProjectAssetKind;
  /** Extension RÉELLE, déduite des octets — jamais celle que le nom du fichier annonçait. */
  extension: "jpg" | "png" | "webp" | "glb" | "gltf";
  mimeType: string;
  byteLength: number;
  /** Dimensions en pixels, pour une image lisible. Absentes si l'en-tête ne les porte pas. */
  pixels?: { width: number; height: number };
}

export interface ProjectAssetRejection { error: string; code: "TOO_LARGE" | "UNSUPPORTED" | "UNREADABLE" | "MODEL_INVALID" }

const IMAGE_EXTENSION: Record<ImageMimeType, ValidatedProjectAsset["extension"]> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

export function isProjectAssetRejection(value: ValidatedProjectAsset | ProjectAssetRejection): value is ProjectAssetRejection {
  return "error" in value;
}

/** Dimensions d'une image lues directement dans son en-tête. Aucune bibliothèque, aucun décodage
 *  complet : trois formats, trois en-têtes documentés. Renvoie `null` quand l'en-tête est illisible
 *  — ce qui est en soi un signe que le fichier est corrompu (point 5H, « fichiers corrompus »). */
export function readImagePixels(mimeType: string, bytes: Uint8Array): { width: number; height: number } | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  try {
    if (mimeType === "image/png") {
      // IHDR est TOUJOURS le premier chunk : largeur et hauteur en big-endian aux octets 16 et 20.
      if (bytes.byteLength < 24) return null;
      return { width: view.getUint32(16), height: view.getUint32(20) };
    }
    if (mimeType === "image/jpeg") {
      // On parcourt les marqueurs jusqu'à un SOFn, seul porteur des dimensions.
      let offset = 2;
      while (offset + 9 < bytes.byteLength) {
        if (bytes[offset] !== 0xff) { offset += 1; continue; }
        const marker = bytes[offset + 1];
        // SOF0..SOF15, en excluant DHT (C4), DAC (CC) et les marqueurs RSTn (D0..D7).
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
          return { height: view.getUint16(offset + 5), width: view.getUint16(offset + 7) };
        }
        offset += 2 + view.getUint16(offset + 2);
      }
      return null;
    }
    if (mimeType === "image/webp") {
      const chunk = new TextDecoder().decode(bytes.slice(12, 16));
      // VP8X : largeur et hauteur sur 24 bits, moins un, en little-endian.
      if (chunk === "VP8X" && bytes.byteLength >= 30) {
        const width = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16));
        const height = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16));
        return { width, height };
      }
      if (chunk === "VP8 " && bytes.byteLength >= 30) {
        return { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff };
      }
      if (chunk === "VP8L" && bytes.byteLength >= 25) {
        const bits = bytes[21] | (bytes[22] << 8) | (bytes[23] << 16) | (bytes[24] << 24);
        return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >> 14) & 0x3fff) };
      }
      return null;
    }
  } catch {
    return null;
  }
  return null;
}

/** Valide un fichier importé. Chaque refus porte un message que l'utilisateur peut ACTIONNER —
 *  « exportez en GLB avec textures intégrées » plutôt que « format invalide ». */
export function validateProjectAsset(filename: string, bytes: Uint8Array): ValidatedProjectAsset | ProjectAssetRejection {
  if (bytes.byteLength === 0) return { code: "UNREADABLE", error: "Ce fichier est vide." };

  // Le type est déduit des OCTETS : on essaie chaque signature connue, on ne lit ni l'extension ni
  // le Content-Type annoncé par le client (point 5H).
  const imageMime = [...IMAGE_MIME_TYPES].find((candidate) => isValidImageSignature(candidate, bytes)) as ImageMimeType | undefined;
  if (imageMime) {
    if (bytes.byteLength > MAX_ASSET_IMAGE_BYTES) {
      return { code: "TOO_LARGE", error: `Cette image pèse ${(bytes.byteLength / 1024 / 1024).toFixed(1)} Mo ; la limite est de ${Math.round(MAX_ASSET_IMAGE_BYTES / 1024 / 1024)} Mo. Réduisez-la avant de l'importer.` };
    }
    const pixels = readImagePixels(imageMime, bytes);
    // Un en-tête d'image valide dont les dimensions sont illisibles ou nulles est un fichier
    // tronqué : l'accepter donnerait une référence que le fournisseur d'image refusera plus tard,
    // après attente et sans explication.
    if (!pixels || pixels.width < 1 || pixels.height < 1) {
      return { code: "UNREADABLE", error: "Cette image est illisible ou incomplète. Réenregistrez-la, puis réessayez." };
    }
    return { kind: "image", extension: IMAGE_EXTENSION[imageMime], mimeType: imageMime, byteLength: bytes.byteLength, pixels };
  }

  const format = detectModelFormat(filename, bytes);
  if (format === "glb" || format === "gltf") {
    if (bytes.byteLength > MAX_ASSET_MODEL_BYTES) {
      return { code: "TOO_LARGE", error: `Ce modèle pèse ${(bytes.byteLength / 1024 / 1024).toFixed(1)} Mo ; la limite est de ${Math.round(MAX_ASSET_MODEL_BYTES / 1024 / 1024)} Mo.` };
    }
    // Le même contrôle que la bibliothèque produits : conteneur, version, ressources intégrées,
    // géométrie réellement présente. Un seul module, donc une seule définition de « GLB valide ».
    const model = validateCatalogModel(filename, bytes);
    if ("error" in model) return { code: "MODEL_INVALID", error: model.error };
    return { kind: "model", extension: model.format, mimeType: model.format === "glb" ? "model/gltf-binary" : "model/gltf+json", byteLength: bytes.byteLength };
  }

  return { code: "UNSUPPORTED", error: "Formats acceptés : JPG, PNG ou WebP pour une photo ; GLB ou glTF autonome pour un modèle 3D." };
}
