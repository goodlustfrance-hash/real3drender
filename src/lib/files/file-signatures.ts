// Détection par signature binaire (magic bytes), jamais par extension/Content-Type déclaré seul —
// même principe que plan-analysis-service.ts (signatures PDF/PNG/JPEG), factorisé ici pour être
// réutilisé par le catalogue produits (miniatures/galerie/modèle 3D) et le logo d'entreprise
// (étape "PASSE PRODUCT CREDIBILITY / PRO") sans dupliquer ces contrôles à chaque store.
const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

function matchesPng(bytes: Uint8Array): boolean {
  return bytes.length >= 8 && PNG_SIGNATURE.every((byte, index) => bytes[index] === byte);
}
function matchesJpeg(bytes: Uint8Array): boolean {
  return bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
}
function matchesWebp(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  return new TextDecoder().decode(bytes.slice(0, 4)) === "RIFF" && new TextDecoder().decode(bytes.slice(8, 12)) === "WEBP";
}
// Signature glTF binaire : magic ASCII "glTF" (0x67 0x6C 0x54 0x46) en tête de fichier — voir la
// spécification Khronos glTF 2.0, en-tête binaire (12 octets : magic, version, longueur totale).
function matchesGlb(bytes: Uint8Array): boolean {
  return bytes.length >= 12 && bytes[0] === 0x67 && bytes[1] === 0x6c && bytes[2] === 0x54 && bytes[3] === 0x46;
}
// .gltf (JSON, pas binaire) : aucune signature binaire possible — on exige un JSON valide portant
// un champ `asset.version` (obligatoire par la spécification glTF 2.0), jamais un simple ".json"
// accepté à l'aveugle sous prétexte d'extension .gltf.
function matchesGltfJson(bytes: Uint8Array): boolean {
  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (!parsed || typeof parsed !== "object") return false;
    const asset = (parsed as Record<string, unknown>).asset;
    return Boolean(asset && typeof asset === "object" && typeof (asset as Record<string, unknown>).version === "string");
  } catch {
    return false;
  }
}

export type ImageMimeType = "image/png" | "image/jpeg" | "image/webp";
export const IMAGE_MIME_TYPES: ReadonlySet<string> = new Set(["image/png", "image/jpeg", "image/webp"]);
export const IMAGE_EXTENSION_BY_MIME: Record<ImageMimeType, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

export function isValidImageSignature(mimeType: string, bytes: Uint8Array): boolean {
  if (mimeType === "image/png") return matchesPng(bytes);
  if (mimeType === "image/jpeg") return matchesJpeg(bytes);
  if (mimeType === "image/webp") return matchesWebp(bytes);
  return false;
}

// Vidéo (portfolio, étape "PASSE PRODUCT CREDIBILITY / PRO", point 5) : MP4 (boîte "ftyp" à
// l'octet 4, conteneur ISO Base Media) et WebM (en-tête EBML 0x1A45DFA3) sont les deux seuls
// formats acceptés — jamais un fichier accepté sur la seule extension déclarée.
export type VideoMimeType = "video/mp4" | "video/webm";
export const VIDEO_MIME_TYPES: ReadonlySet<string> = new Set(["video/mp4", "video/webm"]);
export const VIDEO_EXTENSION_BY_MIME: Record<VideoMimeType, string> = { "video/mp4": "mp4", "video/webm": "webm" };
function matchesMp4(bytes: Uint8Array): boolean {
  return bytes.length >= 8 && new TextDecoder().decode(bytes.slice(4, 8)) === "ftyp";
}
function matchesWebm(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
}
export function isValidVideoSignature(mimeType: string, bytes: Uint8Array): boolean {
  if (mimeType === "video/mp4") return matchesMp4(bytes);
  if (mimeType === "video/webm") return matchesWebm(bytes);
  return false;
}

// OBJ (étape "PRO ARCHITECTURE IMPORTS ONLY") : format texte sans magic byte (contrairement à
// GLB/glTF) — aucune signature binaire n'existe pour ce format. Heuristique de contenu : au moins
// une ligne "v " (sommet) parmi les premières lignes du fichier, seul élément réellement obligatoire
// d'un fichier OBJ valide (contrairement à "f "/"vn ", facultatifs sur un nuage de points).
function matchesObj(bytes: Uint8Array): boolean {
  const head = new TextDecoder().decode(bytes.slice(0, 4096));
  return head.split("\n").some((line) => /^v\s+-?\d/.test(line.trim()));
}

export type ModelFormat = "glb" | "gltf" | "obj";
/** `null` si le fichier ne correspond à aucun format 3D reconnu — jamais déduit de la seule
 *  extension déclarée par le nom de fichier. */
export function detectModelFormat(filename: string, bytes: Uint8Array): ModelFormat | null {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".glb") && matchesGlb(bytes)) return "glb";
  if (lower.endsWith(".gltf") && matchesGltfJson(bytes)) return "gltf";
  if (lower.endsWith(".obj") && matchesObj(bytes)) return "obj";
  return null;
}
