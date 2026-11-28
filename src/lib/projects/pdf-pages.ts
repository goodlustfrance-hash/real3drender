import { createHash } from "node:crypto";
// EXTRACTION DES PAGES D'UN PDF (ticket « PDF MULTIPAGE »).
//
// Deux opérations, et une seule règle : le PDF n'est stocké QU'UNE FOIS. Une page « utile » devient
// un document LOGIQUE du projet qui pointe vers ce fichier et vers son numéro de page — jamais une
// copie de ses octets (même mécanisme que les vues d'une planche CAD, voir cad-views.ts).
//
//   listPdfPages  -> ce que le fichier contient réellement : une entrée par page, avec son texte
//                    positionné, sa taille et son classement (pdf-page-classification.ts).
//   renderPdfPage -> l'image d'UNE page précise, pour l'aperçu et pour l'analyse.
//
// pdfjs est importé DYNAMIQUEMENT : ce module est chargé par des routes serveur, et une importation
// statique embarquerait la bibliothèque dans des chunks qui n'en ont pas besoin.
import { classifyPdfPage, type PdfPageClassification, type PdfPageText, type PdfTextItem } from "./pdf-page-classification.ts";
import { rasterSignature, type RasterSignature } from "./pdf-raster-signature.ts";
import { OCR_RENDER_SCALE, OCR_ZONES, type OcrZone, type OcrZoneName, type PageOcrRead } from "./pdf-page-ocr.ts";

export interface PdfPage extends PdfPageText {
  /** Identifiant STABLE d'une page dans son PDF : c'est lui qui relie un document logique à sa page,
   *  et il ne change pas d'un dépôt à l'autre. */
  pageId: string;
  classification: PdfPageClassification;
}

export const pageIdOf = (pageNumber: number): string => `p${pageNumber}`;
/** Numéro de page porté par un identifiant de vue. `null` pour une vue CAD, dont l'identifiant a une
 *  tout autre forme : le PDF et le CAD partagent le champ `viewId` sans jamais se confondre. */
export function pageNumberOf(viewId: string | undefined): number | null {
  if (!viewId) return null;
  const match = /^p(\d+)$/.exec(viewId);
  if (!match) return null;
  const page = Number(match[1]);
  return Number.isInteger(page) && page > 0 ? page : null;
}

export const isPdf = (mimeType: string, filename: string): boolean => mimeType === "application/pdf" || /\.pdf$/i.test(filename);

async function openDocument(bytes: ArrayBuffer) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  // `bytes.slice(0)` COPIE : pdfjs prend possession du tampon qu'on lui donne et le DÉTACHE. Sans
  // cette copie, le tampon de l'appelant devient inutilisable après le premier appel — lister les
  // pages d'une liasse puis en rendre une seule lèverait « detached ArrayBuffer ». Le défaut a été
  // trouvé par le test qui rend deux pages du même PDF à la suite.
  return pdfjs.getDocument({ data: new Uint8Array(bytes.slice(0)) }).promise;
}

/** Toutes les pages, avec leur texte POSITIONNÉ. Les coordonnées sont ramenées en fractions de la
 *  page (0 à 1, origine en bas à gauche) : le cartouche se repère alors de la même façon sur un A3
 *  paysage et sur un A1, ce qui est indispensable puisque c'est lui qui décide du classement. */
export interface PdfPageReadings {
  /** Ce que les pixels de chaque page montrent (voir pdf-raster-signature.ts). */
  signatures?: Map<number, RasterSignature>;
  /** Ce que l'OCR a lu sur chaque page (voir pdf-page-ocr.ts). */
  ocr?: Map<number, PageOcrRead>;
}

export async function listPdfPages(bytes: ArrayBuffer, readings?: PdfPageReadings): Promise<PdfPage[]> {
  const pdf = await openDocument(bytes);
  const pages: PdfPage[] = [];
  const texts: PdfPageText[] = [];
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    const items: PdfTextItem[] = [];
    for (const entry of content.items) {
      const item = entry as { str?: unknown; transform?: unknown };
      if (typeof item.str !== "string" || item.str.trim().length === 0) continue;
      const transform = item.transform as number[] | undefined;
      if (!Array.isArray(transform) || transform.length < 6) continue;
      items.push({ text: item.str.trim(), x: transform[4] / viewport.width, y: transform[5] / viewport.height });
    }
    texts.push({ pageNumber, width: Math.round(viewport.width), height: Math.round(viewport.height), items });
  }
  // DEUXIÈME PASSE, et elle est indispensable : « cette page n'a pas de texte » ne veut pas dire la
  // même chose selon que le PDF en a ailleurs (page de garde d'une liasse vectorielle) ou nulle part
  // (liasse entièrement scannée — Villa Oasis). Le fait est celui du DOCUMENT ; il ne peut donc pas
  // être connu tant que toutes les pages n'ont pas été lues.
  const documentHasTextLayer = texts.some((text) => text.items.length > 0);
  for (const text of texts) {
    const context = { documentHasTextLayer, raster: readings?.signatures?.get(text.pageNumber) ?? null, ocr: readings?.ocr?.get(text.pageNumber) ?? null };
    pages.push({ ...text, pageId: pageIdOf(text.pageNumber), classification: classifyPdfPage(text, context) });
  }
  return pages;
}

/** Nombre de pages seul — bien moins coûteux que d'extraire tout le texte quand on veut simplement
 *  savoir si le fichier est une liasse. */
export async function countPdfPages(bytes: ArrayBuffer): Promise<number> {
  const pdf = await openDocument(bytes);
  return pdf.numPages;
}

// UNE PAGE LOURDE N'EST DESSINÉE QU'UNE FOIS (ticket « LA LECTURE DES PLANS DURE DIX MINUTES »).
//
// MESURÉ sur un plan de restaurant livré en PDF « image » (7 Mo, vingt et une bandes d'un scan très
// haute définition, aucun trait vectoriel) : dessiner la page coûte 2 min 30, QUELLE QUE SOIT la
// taille demandée — tout le temps part dans le décodage des images. Or la lecture d'un plan
// redessine sa page plusieurs fois (aperçu, texte, cartouche, murs) : dix minutes passaient avant
// la première mesure, et le garde-fou de durée coupait la lecture.
//
// Le premier rendu d'une page qui s'avère lourde est donc gardé quelques minutes, assez grand pour
// tous les usages ; les tailles suivantes en sont déduites par réduction, en quelques millisecondes.
// Une page ordinaire (rendue en moins de HEAVY_RENDER_MS) suit exactement le chemin d'avant : ses
// pixels ne changent pas.
export const HEAVY_RENDER_MS = 8000;
const HEAVY_BASE_SCALE = 3, HEAVY_LONG_EDGE_PX = 4000, HEAVY_BYTES_PER_PAGE = 1.5 * 1024 * 1024, HEAVY_TTL_MS = 15 * 60 * 1000, HEAVY_MAX = 4;
interface HeavyPage { at: number; scale: number; png: ArrayBuffer; width: number; height: number }
const heavyPages = new Map<string, HeavyPage>();
const pageKey = (bytes: ArrayBuffer, pageNumber: number) => `${createHash("sha1").update(new Uint8Array(bytes)).digest("hex")}:${pageNumber}`;

async function drawPdfPage(bytes: ArrayBuffer, pageNumber: number, scale: number): Promise<{ bytes: ArrayBuffer; width: number; height: number }> {
  const [{ createCanvas }, pdf] = await Promise.all([import("@napi-rs/canvas"), openDocument(bytes)]);
  const target = Math.min(Math.max(1, Math.trunc(pageNumber)), pdf.numPages);
  const page = await pdf.getPage(target);
  const viewport = page.getViewport({ scale });
  const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
  await page.render({ canvas: null, canvasContext: canvas.getContext("2d") as never, viewport }).promise;
  const png = Uint8Array.from(canvas.toBuffer("image/png"));
  return { bytes: png.buffer as ArrayBuffer, width: canvas.width, height: canvas.height };
}

/** Une page précise, rendue en PNG. `scale` 1.5 est la valeur déjà utilisée par le pipeline
 *  d'analyse : la changer modifierait la résolution envoyée aux lectures existantes. */
export async function renderPdfPage(bytes: ArrayBuffer, pageNumber: number, scale = 1.5): Promise<{ bytes: ArrayBuffer; width: number; height: number }> {
  const now = Date.now();
  for (const [key, entry] of heavyPages) if (now - entry.at > HEAVY_TTL_MS) heavyPages.delete(key);
  const key = pageKey(bytes, pageNumber);
  const kept = heavyPages.get(key);
  if (kept && scale <= kept.scale + 1e-6) {
    // Réduction du rendu gardé : mêmes proportions, taille demandée.
    const { createCanvas, loadImage } = await import("@napi-rs/canvas");
    const ratio = scale / kept.scale, width = Math.max(1, Math.ceil(kept.width * ratio)), height = Math.max(1, Math.ceil(kept.height * ratio));
    if (ratio > 0.999) return { bytes: kept.png.slice(0), width: kept.width, height: kept.height };
    const canvas = createCanvas(width, height), context = canvas.getContext("2d");
    context.imageSmoothingEnabled = true;
    context.drawImage(await loadImage(Buffer.from(kept.png)), 0, 0, width, height);
    const png = Uint8Array.from(canvas.toBuffer("image/png"));
    return { bytes: png.buffer as ArrayBuffer, width, height };
  }
  const keep = (entry: { bytes: ArrayBuffer; width: number; height: number }, at: number) => {
    heavyPages.set(key, { at: Date.now(), scale: at, png: entry.bytes, width: entry.width, height: entry.height });
    while (heavyPages.size > HEAVY_MAX) heavyPages.delete(heavyPages.keys().next().value as string);
  };
  // La taille de base : assez grande pour lire le texte et les murs (long côté d'environ 4 000 px).
  const baseScale = async () => { const page = await (await openDocument(bytes)).getPage(Math.max(1, Math.trunc(pageNumber))); const view = page.getViewport({ scale: 1 }); return Math.min(5, Math.max(HEAVY_BASE_SCALE, HEAVY_LONG_EDGE_PX / Math.max(view.width, view.height))); };
  // UN FICHIER TRÈS LOURD PAR PAGE EST UN SCAN : il est dessiné d'emblée à la taille de base, pour
  // ne payer son décodage qu'une fois — même si la première demande est un petit aperçu.
  const pages = (await openDocument(bytes)).numPages;
  if (bytes.byteLength / Math.max(1, pages) >= HEAVY_BYTES_PER_PAGE) {
    const base = await baseScale();
    if (scale <= base) { const startedAt = Date.now(); const drawn = await drawPdfPage(bytes, pageNumber, base); if (Date.now() - startedAt >= HEAVY_RENDER_MS) { keep(drawn, base); return renderPdfPage(bytes, pageNumber, scale); } }
  }
  const startedAt = Date.now();
  const drawn = await drawPdfPage(bytes, pageNumber, scale);
  if (Date.now() - startedAt < HEAVY_RENDER_MS) return drawn;
  // Page lourde : son rendu est gardé. S'il est trop petit pour les lectures qui suivront (texte,
  // murs), il est refait une seule fois à la taille de base — c'est le dernier dessin de cette page.
  const base = await baseScale();
  if (scale >= base) { keep(drawn, scale); return drawn; }
  keep(await drawPdfPage(bytes, pageNumber, base), base);
  return renderPdfPage(bytes, pageNumber, scale);
}

/** Aperçu compact d'une page, en data URI — affiché dans « Vérifier mon dossier ». Volontairement
 *  petit : une carte par page, et une liasse peut en compter vingt. */
export async function pagePreviewDataUri(bytes: ArrayBuffer, pageNumber: number): Promise<string | null> {
  try {
    const rendered = await renderPdfPage(bytes, pageNumber, 0.28);
    return `data:image/png;base64,${Buffer.from(rendered.bytes).toString("base64")}`;
  } catch {
    // Une page illisible n'a pas d'aperçu : on préfère l'absence d'image à un cadre cassé.
    return null;
  }
}

/** RECLASSE des pages DÉJÀ LUES, sans rouvrir le PDF.
 *
 *  Le texte d'une page ne change pas ; seul ce qu'on sait d'elle par ailleurs change — les pixels,
 *  le titre lu. Rouvrir un fichier de 17 Mo et réextraire 33 fois du texte inexistant pour appliquer
 *  une lecture qu'on vient de retrouver en cache serait payer deux fois le même travail. */
export function reclassifyPdfPages(pages: PdfPage[], readings: PdfPageReadings): PdfPage[] {
  const documentHasTextLayer = pages.some((page) => page.items.length > 0);
  return pages.map((page) => ({
    ...page,
    classification: classifyPdfPage(page, {
      documentHasTextLayer,
      raster: readings.signatures?.get(page.pageNumber) ?? null,
      ocr: readings.ocr?.get(page.pageNumber) ?? null,
    }),
  }));
}

/** APERÇU, MESURE DES PIXELS ET LECTURE OCR DE TOUTES LES PAGES — EN UN SEUL RENDU PAR PAGE.
 *
 *  `pagePreviewDataUri` rouvrait le document à chaque appel : ruineux pour Villa Oasis — 33
 *  réouvertures d'un fichier de 17 Mo. Ici le PDF est ouvert UNE fois et chaque page rendue UNE
 *  fois, à la résolution nécessaire à l'OCR ; la vignette est une réduction de ce même rendu, la
 *  signature visuelle une mesure de cette réduction, et les zones OCR des découpes du grand rendu.
 *  Mesuré sur les pages A3 réelles : le temps de rendu ne dépend PAS de l'échelle (il est celui du
 *  décodage des images de la page), monter en résolution pour l'OCR ne coûte donc rien.
 *
 *  L'OCR est INJECTÉ, jamais importé ici : ce module reste lisible et testable sans moteur OCR, et
 *  une liasse vectorielle n'en charge aucun. */
export interface PageVisual {
  preview: string | null;
  signature: RasterSignature | null;
  ocr: PageOcrRead | null;
}

export interface PageVisualsOptions {
  /** Échelle de la vignette affichée. La lecture OCR, elle, se fait toujours à OCR_RENDER_SCALE. */
  thumbnailScale?: number;
  /** Lectures déjà connues pour ce fichier (voir pdf-ocr-cache.ts) : aucune page ainsi fournie
   *  n'est ré-OCRisée. C'est ce qui rend le rechargement immédiat. */
  cached?: Map<number, PageOcrRead>;
  ocr?: {
    read(png: Buffer, zone: OcrZoneName): Promise<PageOcrRead | null>;
    /** Le titre lu suffit-il à classer la page ? Sinon la cellule du cartouche est lue à son tour —
     *  c'est la règle « titre d'abord, cartouche si nécessaire » du ticket, et elle évite une
     *  seconde reconnaissance sur les quatre cinquièmes des pages. */
    enough(read: PageOcrRead | null): boolean;
  };
}

export async function pageVisuals(bytes: ArrayBuffer, options: PageVisualsOptions = {}): Promise<Map<number, PageVisual>> {
  const { thumbnailScale = 0.28, cached, ocr } = options;
  const out = new Map<number, PageVisual>();
  const [{ createCanvas }, pdf] = await Promise.all([import("@napi-rs/canvas"), openDocument(bytes)]);
  const wanted = ocr ? OCR_RENDER_SCALE : thumbnailScale;
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    try {
      const page = await pdf.getPage(pageNumber);
      const viewport = page.getViewport({ scale: wanted });
      const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      await page.render({ canvas: null, canvasContext: canvas.getContext("2d") as never, viewport }).promise;

      // Vignette : une réduction du rendu déjà fait, jamais un second rendu.
      const ratio = thumbnailScale / wanted;
      const thumbnail = createCanvas(Math.max(1, Math.round(canvas.width * ratio)), Math.max(1, Math.round(canvas.height * ratio)));
      const thumbnailContext = thumbnail.getContext("2d");
      thumbnailContext.drawImage(canvas, 0, 0, thumbnail.width, thumbnail.height);
      const image = thumbnailContext.getImageData(0, 0, thumbnail.width, thumbnail.height);

      let read: PageOcrRead | null = cached?.get(pageNumber) ?? null;
      if (ocr && !read) {
        const crop = (zone: OcrZone): Buffer => {
          const [x0, y0, x1, y1] = zone;
          const width = Math.max(1, Math.round((x1 - x0) * canvas.width));
          const height = Math.max(1, Math.round((y1 - y0) * canvas.height));
          const cut = createCanvas(width, height);
          cut.getContext("2d").drawImage(canvas, Math.round(x0 * canvas.width), Math.round(y0 * canvas.height), width, height, 0, 0, width, height);
          return cut.toBuffer("image/png");
        };
        // Zone après zone, et on s'arrête dès qu'une suffit : sur une liasse réelle, quatre pages
        // sur cinq sont décidées par le seul bandeau de titre.
        for (const zone of OCR_ZONES) {
          const attempt = await ocr.read(crop(zone.rect), zone.name);
          read = attempt ?? read;
          if (ocr.enough(attempt)) break;
        }
      }

      out.set(pageNumber, {
        preview: `data:image/png;base64,${Buffer.from(thumbnail.toBuffer("image/png")).toString("base64")}`,
        signature: rasterSignature(image.data, thumbnail.width, thumbnail.height),
        ocr: read,
      });
    } catch {
      out.set(pageNumber, { preview: null, signature: null, ocr: cached?.get(pageNumber) ?? null });
    }
  }
  return out;
}
