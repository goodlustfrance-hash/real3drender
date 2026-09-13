import sharp from "sharp";

// NORMALISATION D'UN PLAN RASTER AVANT ANALYSE (ticket « IMPORT IMAGE RASTER FIABLE »).
//
// MESURÉ EN PRODUCTION : une capture de plan de 3000×2121 px, envoyée telle quelle, a fait expirer
// la lecture géométrique au bout de 120 s. Une telle définition n'apporte rien au modèle : les
// fournisseurs de vision réduisent eux-mêmes l'image (OpenAI « high » la ramène dans un carré de
// 2048 px, Gemini la découpe en tuiles de 768 px) — ce qui dépasse n'est que du temps de transfert,
// d'encodage et de traitement facturé.
//
// Ce module prépare donc UNE COPIE d'analyse ; l'original conservé dans le dossier n'est jamais
// modifié, et l'interface continue d'afficher le fichier déposé.

/** PLUS GRAND CÔTÉ, en pixels, de l'image envoyée à l'analyse de plan — la seule constante de
 *  résolution du pipeline raster. 2048 px est la définition utile maximale des fournisseurs de
 *  vision (voir ci-dessus) et reste lisible pour un plan de niveau : un bâtiment de 20 m occupant
 *  la largeur est échantillonné à environ 1 px par centimètre, assez pour des murs de 15 cm, des
 *  arcs de porte et des cotes écrites. En dessous, l'image n'est jamais agrandie. */
export const RASTER_ANALYSIS_MAX_EDGE = 2048;

/** Formats raster que l'on sait normaliser. */
export const NORMALIZABLE_RASTER_TYPES: ReadonlySet<string> = new Set(["image/png", "image/jpeg", "image/webp"]);

export interface NormalizedRaster {
  bytes: Uint8Array;
  mimeType: "image/png";
  width: number;
  height: number;
  /** Dimensions de l'original, orientation EXIF appliquée. */
  originalWidth: number;
  originalHeight: number;
  resized: boolean;
}

/** Copie d'analyse d'une image de plan :
 *  - orientation EXIF appliquée (une photo prise en portrait n'arrive plus couchée) ;
 *  - transparence aplatie sur blanc (un fond alpha devient noir chez certains décodeurs) ;
 *  - ratio conservé, plus grand côté ramené à `maxEdge` s'il le dépasse, JAMAIS agrandi ;
 *  - PNG sans perte ni métadonnées, pour des traits fins intacts et un résultat déterministe :
 *    les mêmes octets en entrée donnent les mêmes octets en sortie. */
export async function normalizeRasterForAnalysis(bytes: Uint8Array, maxEdge: number = RASTER_ANALYSIS_MAX_EDGE): Promise<NormalizedRaster> {
  const metadata = await sharp(bytes).metadata();
  if (!metadata.width || !metadata.height) throw new Error("RASTER_DIMENSIONS_UNKNOWN");
  // Orientations EXIF 5 à 8 : l'image est stockée tournée d'un quart de tour.
  const swapped = (metadata.orientation ?? 1) >= 5;
  const originalWidth = swapped ? metadata.height : metadata.width;
  const originalHeight = swapped ? metadata.width : metadata.height;
  const { data, info } = await sharp(bytes)
    .rotate()
    .flatten({ background: "#ffffff" })
    .resize({ width: maxEdge, height: maxEdge, fit: "inside", withoutEnlargement: true, kernel: "lanczos3" })
    .png({ compressionLevel: 9, adaptiveFiltering: false })
    .toBuffer({ resolveWithObject: true });
  return {
    bytes: new Uint8Array(data),
    mimeType: "image/png",
    width: info.width,
    height: info.height,
    originalWidth,
    originalHeight,
    resized: info.width !== originalWidth || info.height !== originalHeight,
  };
}
