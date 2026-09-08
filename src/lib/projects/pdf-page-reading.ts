// LA LECTURE COMPLÈTE D'UNE LIASSE PDF, EN UN SEUL ENDROIT (ticket « CLASSIFICATION LOCALE DES
// PAGES RASTER OASIS »).
//
// Trois appelants voulaient la même chose et l'obtenaient différemment : l'écran « Vérifier mon
// dossier » (qui a besoin des vignettes), la réconciliation qui rattache les pages utiles au
// chargement du dossier (qui n'en a pas besoin), et l'analyse. Les faire diverger, c'est risquer
// qu'une page soit classée RDC dans un écran et « à préciser » dans l'autre.
//
// Ce module tient donc la séquence entière, et surtout la RÈGLE DE COÛT :
//
//   1. empreinte du fichier (sha256) ;
//   2. lectures OCR déjà connues pour cette empreinte → rien à refaire ;
//   3. sinon : un rendu par page, dont on tire vignette + mesure des pixels + zones OCR ;
//   4. les lectures sont écrites une fois pour toutes.
//
// Conséquence directe, et c'est l'exigence §5 du ticket : le PREMIER passage paie le rendu et l'OCR,
// les suivants ne paient rien. Sans vignettes demandées ET avec un cache complet, aucun pixel n'est
// rendu du tout.
import { pdfFingerprint, readOcrCache, writeOcrCache } from "./pdf-ocr-cache.ts";
import { createPageTitleReader, type PageOcrRead, type PageTitleReader } from "./pdf-page-ocr.ts";
import { classifyPdfPage, type PdfPageText } from "./pdf-page-classification.ts";
import { listPdfPages, pageVisuals, reclassifyPdfPages, type PageVisual, type PdfPage } from "./pdf-pages.ts";

export interface ReadPdfPagesOptions {
  /** `true` pour l'écran de vérification, qui affiche une carte par page. */
  previews?: boolean;
  /** Lecteur OCR injecté — les tests en fournissent un déterministe, sans moteur. */
  reader?: () => Promise<PageTitleReader>;
}

export interface PdfPagesReading {
  pages: PdfPage[];
  visuals: Map<number, PageVisual>;
  /** `true` si ce passage a réellement lu le fichier (rendu et/ou OCR) — sert à l'expliquer. */
  computed: boolean;
}

/** Un titre lu suffit-il à classer la page ? On applique les VRAIES règles, sur le texte lu : si
 *  elles reconnaissent un objet, inutile d'aller lire le cartouche. C'est ce qui évite une seconde
 *  reconnaissance sur les quatre cinquièmes des pages. */
function enough(read: PageOcrRead | null): boolean {
  if (!read) return false;
  const page: PdfPageText = { pageNumber: 1, width: 1, height: 1, items: [{ text: read.text, x: 0, y: 0 }] };
  return classifyPdfPage(page, { documentHasTextLayer: false, raster: null, ocr: read }).type !== "other";
}

export async function readPdfPages(bytes: Buffer, options: ReadPdfPagesOptions = {}): Promise<PdfPagesReading> {
  const source = new Uint8Array(bytes).buffer as ArrayBuffer;

  // PREMIÈRE LECTURE : le texte seul, sans rendre un seul pixel. Elle répond à la question qui
  // décide de tout le reste — cette liasse porte-t-elle son texte ?
  const plain = await listPdfPages(source);
  if (plain.some((page) => page.items.length > 0)) {
    // Liasse VECTORIELLE (Villa Mimoun) : le cartouche est extractible tel quel. Aucun OCR, aucun
    // moteur chargé, aucune seconde lecture — le comportement validé reste exactement le même, et
    // ce ticket ne lui coûte rien.
    if (options.previews !== true) return { pages: plain, visuals: new Map(), computed: false };
    return { pages: plain, visuals: await pageVisuals(source), computed: true };
  }

  // Liasse SCANNÉE : c'est ici, et seulement ici, que l'OCR a lieu.
  const fingerprint = pdfFingerprint(bytes);
  const cached = await readOcrCache(fingerprint);
  const complete = cached !== null && cached.size >= plain.length;

  // Cache complet et aucune vignette demandée : on ne rend AUCUN pixel. C'est le cas du chargement
  // ordinaire du dossier, celui qui doit rester instantané.
  if (complete && options.previews !== true) {
    return { pages: reclassifyPdfPages(plain, { ocr: cached! }), visuals: new Map(), computed: false };
  }

  let reader: PageTitleReader | null = null;
  try {
    // Le moteur OCR n'est démarré que s'il reste des pages à lire.
    if (!complete) reader = await (options.reader ?? createPageTitleReader)().catch(() => null);
    const visuals = await pageVisuals(source, {
      cached: cached ?? undefined,
      ...(reader ? { ocr: { read: reader.read.bind(reader), enough } } : {}),
    });
    const signatures = new Map([...visuals].flatMap(([page, visual]) => (visual.signature ? [[page, visual.signature] as const] : [])));
    const ocr = new Map([...visuals].flatMap(([page, visual]) => (visual.ocr ? [[page, visual.ocr] as const] : [])));
    if (ocr.size > 0 && !complete) await writeOcrCache(fingerprint, ocr);
    return { pages: reclassifyPdfPages(plain, { signatures, ocr }), visuals, computed: true };
  } finally {
    await reader?.close();
  }
}
