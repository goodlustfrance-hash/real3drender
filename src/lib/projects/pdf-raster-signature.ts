// CE QU'UNE PAGE IMAGE MONTRE, QUAND ELLE NE DIT RIEN (ticket « PDF MULTIPAGE RASTER »).
//
// LE DÉFAUT CORRIGÉ
//
// pdf-page-classification.ts lit le cartouche. C'est la bonne méthode — quand il y a du texte. Le
// dossier Villa Oasis n'en a aucun : 33 pages, 0 objet /Font, 66 images. Chaque page était donc
// vue comme « page sans aucun texte » donc « page de garde », avec 0,75 de confiance ; les 33
// étaient écartées et l'interface annonçait « 1 document détecté ».
//
// CE MODULE NE DEVINE PAS UN RÔLE. Il ne sait pas lire « PLAN REZ-DE-CHAUSSÉE » — sans OCR, personne
// ne le peut ici, et inventer ce titre serait exactement la faute que le projet s'interdit. Il dit
// seulement ce que les pixels montrent, ce qui suffit à distinguer trois familles réellement
// différentes dans un dossier d'architecte, et donc à proposer une pièce plutôt qu'un vide :
//
//   dessin technique  — fond clair, traits fins et sombres, peu de couleur ;
//   image / rendu     — large surface colorée et saturée (perspective, photo, échantillon) ;
//   page dense        — encre partout mais sans couleur (tableau, nomenclature, page scannée noire).
//
// Fonction PURE sur des pixels : aucune dépendance, testable sans PDF ni canvas.

/** Ce que la page montre. `unknown` n'existe pas : une page sans encre est `blank`, et tout le reste
 *  tombe dans l'une des trois familles — mais la CONFIANCE, elle, reste basse (voir confidence). */
export type RasterKind = "drawing" | "image" | "dense" | "blank";

export interface RasterSignature {
  kind: RasterKind;
  /** Fraction de pixels non blancs (0 à 1) — la « quantité d'encre » sur la page. */
  ink: number;
  /** Fraction de pixels franchement colorés (0 à 1). Un plan reste quasi gris même colorié : ses
   *  traits sont fins. Une perspective, elle, remplit la page. */
  colour: number;
  /** Confiance de CETTE lecture visuelle. Volontairement plafonnée : voir un dessin technique ne dit
   *  pas s'il s'agit d'un plan de RDC, d'une façade ou d'un détail de piscine. */
  confidence: number;
  /** Ce qui a été mesuré, en clair — le ticket exige de pouvoir vérifier une décision. */
  reason: string;
}

/** Au-dessus de cette luminance, le pixel est du papier, pas de l'encre. */
const PAPER = 200;
/** Au-dessus de cette saturation, le pixel est une couleur franche, pas un gris légèrement teinté. */
const SATURATED = 0.25;
/** En dessous, la page est vide : un scan parfaitement blanc garde toujours un peu de bruit. */
const BLANK_INK = 0.004;
/** Au-delà, la couleur occupe la page : ce n'est plus un dessin au trait. */
const IMAGE_COLOUR = 0.3;
/** Au-delà, l'encre couvre la page sans être colorée : tableau, nomenclature ou scan sombre. */
const DENSE_INK = 0.5;

const pct = (value: number): string => `${Math.round(value * 100)} %`;

/** La signature visuelle d'une page, lue sur ses pixels RGBA (4 octets par pixel, ordre R,G,B,A).
 *  `stride` échantillonne : sur une vignette de 300 × 210, un pixel sur deux suffit largement et
 *  divise le travail par quatre. */
export function rasterSignature(pixels: ArrayLike<number>, width: number, height: number, stride = 2): RasterSignature {
  const step = Math.max(1, Math.trunc(stride));
  let seen = 0;
  let ink = 0;
  let colour = 0;
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const offset = (y * width + x) * 4;
      const r = pixels[offset] ?? 255;
      const g = pixels[offset + 1] ?? 255;
      const b = pixels[offset + 2] ?? 255;
      const alpha = pixels[offset + 3] ?? 255;
      seen += 1;
      // Un pixel transparent est du papier : pdfjs rend le fond d'une page sans fond en alpha 0.
      if (alpha < 8) continue;
      const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
      if (luminance < PAPER) ink += 1;
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      if (max > 0 && (max - min) / max > SATURATED) colour += 1;
    }
  }
  if (seen === 0) return { kind: "blank", ink: 0, colour: 0, confidence: 0.2, reason: "Page illisible : aucun pixel mesuré." };

  const inkRatio = ink / seen;
  const colourRatio = colour / seen;

  if (inkRatio < BLANK_INK) {
    // Une page réellement vide EST une page de garde, et le dire n'invente rien.
    return { kind: "blank", ink: inkRatio, colour: colourRatio, confidence: 0.7, reason: `Page image quasi vierge (${pct(inkRatio)} d'encre) : page de garde ou séparateur.` };
  }
  if (colourRatio > IMAGE_COLOUR) {
    return { kind: "image", ink: inkRatio, colour: colourRatio, confidence: 0.55, reason: `Page image très colorée (${pct(colourRatio)} de la surface) : perspective, photo ou échantillon — pièce de référence.` };
  }
  if (inkRatio > DENSE_INK) {
    return { kind: "dense", ink: inkRatio, colour: colourRatio, confidence: 0.4, reason: `Page image couverte d'encre (${pct(inkRatio)}) sans couleur dominante : tableau, nomenclature ou scan sombre.` };
  }
  return { kind: "drawing", ink: inkRatio, colour: colourRatio, confidence: 0.4, reason: `Page image en trait sur fond clair (${pct(inkRatio)} d'encre) : dessin technique — le titre n'est pas lisible sans texte, rôle à préciser.` };
}
