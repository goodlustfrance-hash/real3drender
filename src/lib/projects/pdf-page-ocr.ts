// LECTURE OCR LOCALE ET CIBLÉE DU TITRE D'UNE PAGE RASTER (ticket « CLASSIFICATION LOCALE DES PAGES
// RASTER OASIS »).
//
// POURQUOI CE MODULE EXISTE
//
// pdf-page-classification.ts lit le cartouche quand le PDF porte du texte. Villa Oasis n'en porte
// aucun (assemblé dans Photoshop à partir d'images : 0 objet /Font, 66 images) — 27 pages restaient
// « Dessin technique — rôle à préciser » alors que leur titre est parfaitement lisible à l'œil :
// « PLAN REZ-DE-CHAUSSÉE », « COUPES », « PLAN ELECTRICITÉ »…
//
// CE QU'IL FAIT, ET CE QU'IL NE FAIT PAS
//
// Il lit DEUX PETITES ZONES, jamais la page entière : le bandeau de titre en haut à gauche, puis —
// seulement si ce titre n'a rien donné — la cellule « objet » du cartouche en bas. Mesuré sur les
// 33 pages réelles : le titre suffit pour 27 d'entre elles, le cartouche récupère les autres
// (p.4 « Façades », p.29 « Plan Plomberie », p.33 « Surfaces Peinture »). OCRiser la page entière
// coûterait dix fois plus pour un texte de dessin qui égarerait le classement.
//
// TOUT EST LOCAL. Tesseract est un moteur WASM embarqué dans node_modules ; les données de langue
// sont livrées dans data/ocr/. Aucun appel réseau, aucune API, aucun crédit IA — ni à l'exécution
// ni au premier démarrage : `langPath` et `cachePath` pointent tous deux sur le dossier local, et
// `gzip: false` dit au moteur d'y lire le fichier tel quel.
import { join } from "node:path";

/** Une zone de page, en fractions (0 à 1), origine en HAUT à gauche — comme une image, pas comme un
 *  PDF. `[x0, y0, x1, y1]`. Mesurées sur les planches A3 réelles du dossier Oasis. */
export type OcrZone = readonly [number, number, number, number];

/** LES ZONES LUES, DANS L'ORDRE, ET ON S'ARRÊTE DÈS QU'UNE SUFFIT (§1 du ticket).
 *
 *  1. `titre` — bandeau haut gauche. « PLAN REZ-DE-CHAUSSÉE » y tient entièrement. La zone de
 *     dessin en est exclue : elle porte des mots trompeurs (« Façade Principale » sur une planche
 *     de détails), même prudence que CARTOUCHE_BAND côté PDF vectoriel. Suffit pour 27 des 33
 *     planches réelles.
 *  2. `cartouche` — la seule CELLULE « objet » du cartouche, celle qui porte « Plan RDC
 *     Architecture » ou « Façades ». Volontairement étroite : mesurée sur les planches réelles,
 *     l'élargir fait chuter la confiance du moteur de 95 % à 56 %, parce que la moyenne est tirée
 *     vers le bas par le texte administratif voisin (maître d'ouvrage, préfecture) qui n'apprend
 *     rien. Une zone plus large ne lit pas mieux : elle lit plus, et moins bien.
 *  3. `cartouche-large` — dernier recours, pour un cartouche dont la mise en page diffère. */
export const OCR_ZONES = [
  { name: "titre", rect: [0.02, 0.02, 0.48, 0.2] },
  { name: "cartouche", rect: [0.48, 0.94, 0.66, 0.99] },
  { name: "cartouche-large", rect: [0.44, 0.86, 0.7, 1] },
] as const satisfies ReadonlyArray<{ name: string; rect: OcrZone }>;

export type OcrZoneName = (typeof OCR_ZONES)[number]["name"];

/** Échelle de rendu pour l'OCR. Un titre de planche A3 mesure ~14 px à l'échelle 1 : illisible pour
 *  Tesseract, net à partir de ~30 px. Mesuré : l'échelle ne coûte RIEN ici — le temps de rendu est
 *  celui du décodage JPEG des images de la page (~0,65 s), identique à 0,28 comme à 2,5. */
export const OCR_RENDER_SCALE = 2.2;

export interface PageOcrRead {
  /** Texte OCR BRUT, tel que lu — conservé pour que la décision reste vérifiable (exigence §3). */
  text: string;
  /** La zone qui a produit ce texte : c'est la provenance affichée. */
  zone: OcrZoneName;
  /** Confiance rendue par le moteur, 0 à 100. */
  confidence: number;
}

export interface PageTitleReader {
  /** Lit une zone déjà découpée, fournie en PNG. */
  read(png: Buffer, zone: OcrZoneName): Promise<PageOcrRead | null>;
  close(): Promise<void>;
}

/** Dossier des données de langue. Surchargeable pour les tests ; jamais une URL. */
export const ocrDataDir = (): string => process.env.OCR_DATA_DIR || join(process.cwd(), "data", "ocr");

/** Un lecteur, UN SEUL worker pour toute la liasse. Créer un worker coûte ~1,9 s (chargement du WASM
 *  et des données de langue) contre ~0,18 s par zone ensuite : en créer un par page multiplierait le
 *  coût par dix. L'appelant DOIT appeler close(). */
export async function createPageTitleReader(): Promise<PageTitleReader> {
  const { createWorker } = await import("tesseract.js");
  const dir = ocrDataDir();
  const worker = await createWorker("fra", 1, { langPath: dir, cachePath: dir, gzip: false });
  return {
    async read(png, zone) {
      try {
        const { data } = await worker.recognize(png);
        const text = data.text.replace(/\s+/g, " ").trim();
        return text.length === 0 ? null : { text, zone, confidence: Math.max(0, Math.min(100, Math.round(data.confidence))) };
      } catch {
        // Une zone illisible n'interrompt pas la décomposition : la page reste classée sur ses
        // pixels, « rôle à préciser » — jamais rangée au hasard.
        return null;
      }
    },
    async close() { await worker.terminate().catch(() => {}); },
  };
}
