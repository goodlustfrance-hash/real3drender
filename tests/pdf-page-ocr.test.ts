import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { mkdtemp, rm, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { classifyPdfPage, type PdfPageText } from "../src/lib/projects/pdf-page-classification.ts";
import { readPdfPages } from "../src/lib/projects/pdf-page-reading.ts";
import { reconcilePdfPages } from "../src/lib/projects/pdf-page-reconciliation.ts";
import { CONFIDENT_ENOUGH, documentSetReadiness, needsConfirmation, type ProjectDocument } from "../src/lib/projects/project-document.ts";
import type { PageOcrRead, PageTitleReader } from "../src/lib/projects/pdf-page-ocr.ts";

// Ticket « CLASSIFICATION LOCALE DES PAGES RASTER OASIS ».
//
// La décomposition 1 PDF → 33 pages était acquise ; 27 pages restaient « Dessin technique — rôle à
// préciser » alors que leur titre — « PLAN REZ-DE-CHAUSSÉE », « COUPES », « PLAN ELECTRICITÉ » —
// est parfaitement lisible à l'œil. Ces cinq tests verrouillent la lecture OCR LOCALE de ce titre,
// le classement qui en découle, la confiance qui l'accompagne, et le cache qui évite de tout relire.
//
// Les deux fixtures sont des FRAGMENTS RÉELS des planches Villa Oasis (le bandeau de titre de la
// p.2, la cellule « objet » du cartouche de la p.4) : ce que ces tests lisent, c'est vraiment ce
// que le dossier contient — pas une image de synthèse qui arrangerait le moteur.
const TITRE_RDC = new URL("./fixtures/oasis-titre-rdc.png", import.meta.url);
const CARTOUCHE_FACADES = new URL("./fixtures/oasis-cartouche-facades.png", import.meta.url);

const empty = (): PdfPageText => ({ pageNumber: 1, width: 1191, height: 842, items: [] });
const withOcr = (text: string, confidence: number, zone: PageOcrRead["zone"] = "titre") =>
  classifyPdfPage(empty(), { documentHasTextLayer: false, raster: null, ocr: { text, confidence, zone } });

test("les titres RÉELLEMENT lus sur les 33 planches Villa Oasis donnent les rôles attendus", () => {
  // Texte OCR relevé sur le dossier réel, planche par planche — recopié tel quel, fautes de lecture
  // comprises. C'est la seule façon honnête de vérifier un classement : sur ce que le moteur lit,
  // pas sur ce qu'on aurait aimé qu'il lise.
  const attendu: Array<[string, string, string | number | null]> = [
    ["PLAN REZ-DE-CHAUSSÉE", "plan_architectural", 0],
    ["PLAN TOITURE 1m", "plan_architectural", "roof"],
    ["Villa Type 1 Façades", "facade_front", null],
    ["COUPES", "section", null],
    ["DÉTAIL MUR DE CLOTURE", "structural_detail", null],
    ["DÉTAIL PISCINE == pe", "structural_detail", null],
    ["PLAN FAUX PLAFOND [", "plan_faux_plafond", null],
    ["PLAN ELECTRICITÉ", "plan_electricite", null],
    ["Peu € Tee | Revetement Sol Exterieur et ; PLAN CALEPINAGE Interieur", "plan_revetement", null],
    ["DÉTAIL TOITURE-TERRASSE | NB: Fourniture et nose d'un svstème d'étanchéité", "structural_detail", null],
    ["PLAN ALUMINIUM |", "menuiserie_aluminium", null],
    ["REPÈRAGE ALUMINIUM [Le] VILLA TYPE 1 ( Menuis", "menuiserie_aluminium", null],
    ["PLAN MENUISERIE", "menuiserie_schedule", null],
    ["REPÈRAGE ALUMINIUM REF: P1 Porte intérieure\"chambre\" en bois noye", "menuiserie_aluminium", null],
    ["Villa Type 1 Plan Plomberie", "plan_plomberie", null],
    ["PLAN PEINTURE [| -Peinture Murale Beige Finition Velours Marque Astral ou", "plan_peinture", null],
    ["SURFACES PEINTURE Peinture Interieur Couleur Beige", "plan_peinture", null],
  ];
  for (const [text, type, level] of attendu) {
    const classification = withOcr(text, 90);
    assert.equal(classification.type, type, `« ${text.slice(0, 40)} » devrait être ${type}, lu comme ${classification.type}`);
    assert.equal(classification.level, level, `niveau de « ${text.slice(0, 40)} »`);
  }

  // ET CE QUI NE DOIT PAS ARRIVER : une planche de DÉTAIL qui mentionne la peinture reste un détail
  // — sinon un simple mot de légende ferait basculer le rôle de la page.
  assert.equal(withOcr("DÉTAIL PORTE ENTRÉE Peinture Murale Beige Finition -Peinture Plafc", 90).type, "structural_detail");
  // Une page dont rien n'est lisible n'est jamais rangée au hasard.
  assert.equal(withOcr("f, = Te ête zu ssS = D 7, TYPE1 234 dés VILLA", 28).type, "other");
});

test("une décision prise sur OCR ne vaut jamais un texte extrait, et une lecture partielle reste à confirmer", () => {
  const net = withOcr("PLAN REZ-DE-CHAUSSÉE", 91);
  const partiel = withOcr("PLAN REZ-DE-CHAUSSÉE", 60);
  const mauvais = withOcr("PLAN REZ-DE-CHAUSSÉE", 40);

  // Un cartouche VECTORIEL vaut 0,95 : une lecture OCR ne doit jamais prétendre à autant.
  assert.ok(net.confidence <= 0.85 && net.confidence >= CONFIDENT_ENOUGH, `titre net : ${net.confidence}`);
  assert.ok(partiel.confidence < CONFIDENT_ENOUGH, "une lecture partielle doit demander une correction");
  assert.ok(mauvais.confidence < partiel.confidence, "moins le moteur est sûr, moins la page l'est");
  assert.equal(needsConfirmation({ ...net, type: "floor_plan", confirmedByUser: false }), false);
  assert.equal(needsConfirmation({ ...partiel, type: "floor_plan", confirmedByUser: false }), true);

  // §3 : le texte BRUT et la zone lue sont conservés — la décision reste vérifiable par l'utilisateur.
  assert.equal(net.ocr?.text, "PLAN REZ-DE-CHAUSSÉE");
  assert.equal(net.ocr?.zone, "titre");
  assert.match(net.reason, /OCR titre \(91 %\)/);
  // Même quand rien n'est reconnu, ce qui a été lu est gardé : c'est ce qui permet de comprendre.
  const illisible = withOcr("f, = Te ête zu ssS", 20);
  assert.equal(illisible.ocr?.text, "f, = Te ête zu ssS");
});

test("le moteur OCR local lit vraiment le titre d'une planche scannée, sans réseau ni API", async () => {
  const pdf = await rasterPdf([[{ image: TITRE_RDC, x: 0.055, y: 0.125 }]]);
  const cache = await mkdtemp(join(tmpdir(), "ocr-cache-"));
  const previous = process.env.PDF_OCR_CACHE_DIR;
  process.env.PDF_OCR_CACHE_DIR = cache;
  try {
    const { pages } = await readPdfPages(pdf, { previews: true });
    assert.equal(pages.length, 1);
    const [page] = pages;
    // Ce que le moteur a réellement lu sur un fragment de la planche p.2 de Villa Oasis.
    assert.equal(page.classification.ocr?.zone, "titre");
    assert.match(page.classification.ocr?.text ?? "", /REZ-DE-CHAUSS/i);
    // Et ce qu'il en a conclu : un plan de rez-de-chaussée, pas une « page de garde ».
    assert.equal(page.classification.type, "plan_architectural");
    assert.equal(page.classification.level, 0);
    assert.ok(page.classification.confidence >= CONFIDENT_ENOUGH);
  } finally {
    process.env.PDF_OCR_CACHE_DIR = previous;
    await rm(cache, { recursive: true, force: true });
  }
});

test("le cartouche n'est lu que si le titre ne suffit pas, et une relecture ne coûte plus rien", async () => {
  const pdf = await rasterPdf([[{ image: TITRE_RDC, x: 0.055, y: 0.125 }], [{ image: CARTOUCHE_FACADES, x: 0.545, y: 0.955 }]]);
  const cache = await mkdtemp(join(tmpdir(), "ocr-cache-"));
  const previous = process.env.PDF_OCR_CACHE_DIR;
  process.env.PDF_OCR_CACHE_DIR = cache;
  const zones: string[] = [];
  // Lecteur injecté : il DIT ce qu'on lui demande de lire, ce qu'aucun moteur réel ne permet
  // d'observer — c'est la seule façon de prouver la règle « titre d'abord, cartouche si besoin ».
  const reader = async (): Promise<PageTitleReader> => ({
    async read(_png, zone) {
      zones.push(zone);
      if (zone === "titre") return zones.filter((entry) => entry === "titre").length === 1 ? { text: "PLAN REZ-DE-CHAUSSÉE", zone, confidence: 91 } : null;
      return { text: "Façades", zone, confidence: 95 };
    },
    async close() {},
  });
  try {
    const first = await readPdfPages(pdf, { previews: true, reader });
    assert.equal(first.computed, true);
    // Page 1 : le titre a suffi, on n'est jamais allé voir le cartouche.
    // Page 2 : le titre n'a rien donné, la cellule du cartouche a pris le relais.
    assert.deepEqual(zones, ["titre", "titre", "cartouche"]);
    assert.equal(first.pages[0].classification.type, "plan_architectural");
    assert.equal(first.pages[1].classification.type, "facade_front");

    // §5 : le fichier n'a pas changé — plus une seule reconnaissance, et le résultat est le même.
    const before = zones.length;
    const again = await readPdfPages(pdf, { reader });
    assert.equal(zones.length, before, "une relecture ne doit RIEN ré-OCRiser");
    assert.equal(again.computed, false);
    assert.deepEqual(again.pages.map((page) => page.classification.type), ["plan_architectural", "facade_front"]);
    assert.equal((await readdir(cache)).length, 1, "une entrée de cache, nommée par l'empreinte du fichier");

    // Un fichier DIFFÉRENT est relu : la clé est le contenu, jamais l'identifiant du document.
    const other = await rasterPdf([[{ image: CARTOUCHE_FACADES, x: 0.545, y: 0.955 }]]);
    await readPdfPages(other, { reader });
    assert.ok(zones.length > before, "un PDF modifié doit être relu");
  } finally {
    process.env.PDF_OCR_CACHE_DIR = previous;
    await rm(cache, { recursive: true, force: true });
  }
});

test("sans AUCUNE correction manuelle, une liasse scannée donne un plan de niveau et un dossier prêt", async () => {
  const pdf = await rasterPdf([[{ image: TITRE_RDC, x: 0.055, y: 0.125 }], [{ image: CARTOUCHE_FACADES, x: 0.545, y: 0.955 }]]);
  const cache = await mkdtemp(join(tmpdir(), "ocr-cache-"));
  const previous = process.env.PDF_OCR_CACHE_DIR;
  process.env.PDF_OCR_CACHE_DIR = cache;
  try {
    const { pages } = await readPdfPages(pdf, { previews: true });
    const source: ProjectDocument = {
      id: "liasse", projectId: "projet", filename: "Oasis.pdf", mimeType: "application/pdf", byteSize: pdf.length,
      // Une liasse TOUT JUSTE DÉPOSÉE : rôle deviné d'après le nom, jamais ouverte, jamais importée.
      // Aucun `isViewSource`, aucune page dérivée — l'état exact d'un fichier au sortir de l'upload.
      type: "floor_plan", level: null, confidence: 0.35, confirmedByUser: false, source: "filename", order: 0,
      analysisStatus: "pending", createdAt: "2026-09-07T00:00:00.000Z",
    };
    let counter = 0;
    // C'est la RÉCONCILIATION qui rattache — donc le chargement du dossier, sans un clic.
    const { documents, attached } = await reconcilePdfPages({
      documents: [source],
      listPages: async () => pages.map((page) => ({ pageId: page.pageId, pageNumber: page.pageNumber, classification: page.classification })),
      newId: () => `page-${++counter}`,
      now: () => "2026-09-07T00:00:00.000Z",
    });
    assert.equal(attached.length, 2, "les deux planches rejoignent le dossier toutes seules, sans import manuel");
    // Le fichier d'origine cesse d'être jugé comme un plan : sinon il compterait EN PLUS de sa p.1.
    const bundle = documents.find((document) => document.id === "liasse")!;
    assert.equal(bundle.isViewSource, true);
    assert.equal(bundle.analysisStatus, "skipped");
    const floor = documents.find((document) => document.type === "floor_plan");
    assert.ok(floor, "le plan de rez-de-chaussée doit être reconnu comme plan de niveau");
    assert.equal(floor!.level, 0);
    assert.equal(floor!.confirmedByUser, false, "aucune main humaine n'est passée par là");

    const readiness = documentSetReadiness(documents);
    assert.equal(readiness.ready, true, "le bouton « Analyser et créer mon projet 3D » doit être ouvert");
    assert.deepEqual(readiness.pending, []);

    // UN DOSSIER DÉCOMPOSÉ AVANT L'OCR profite de la lecture sans qu'on le re-dépose — mais aucune
    // décision humaine n'est défaite. C'est l'état réel du dossier Villa Oasis : ses 33 pages
    // avaient été créées « rôle à préciser », et sept d'entre elles corrigées à la main.
    const stale: ProjectDocument[] = [
      { ...source, type: "other", level: null, confirmedByUser: true, analysisStatus: "skipped", isViewSource: true },
      // Attachée comme RÉFÉRENCE : elle porte `confirmedByUser: true` et `source: "user"` sans
      // qu'aucun rôle n'ait jamais été choisi — l'état exact des 26 pages restées « à préciser »
      // dans le dossier Villa Oasis. Elle doit profiter de la lecture.
      { ...source, id: "vieille-p1", filename: "Oasis.pdf — p.1 Dessin technique", viewName: "p.1 — Dessin technique", viewId: "p1", sourceDocumentId: "liasse", pageType: "other", type: "other", confidence: 0.2, confirmedByUser: true, source: "user", order: 1 },
      // Rangée DÉLIBÉRÉMENT en « autre document » : même rôle, mais confiance 1 — c'est une
      // décision, et elle doit survivre à toute relecture.
      { ...source, id: "ecartee-p2", filename: "Oasis.pdf — p.2 Autre", viewName: "p.2 — Autre document", viewId: "p2", sourceDocumentId: "liasse", pageType: "other", type: "other", confidence: 1, confirmedByUser: true, source: "user", order: 2 },
    ];
    const refreshed = await reconcilePdfPages({
      documents: stale,
      listPages: async () => pages.map((page) => ({ pageId: page.pageId, pageNumber: page.pageNumber, classification: page.classification })),
      newId: () => `page-${++counter}`,
      now: () => "2026-09-07T00:00:00.000Z",
    });
    const p1 = refreshed.documents.find((document) => document.id === "vieille-p1")!;
    assert.equal(p1.type, "floor_plan", "une page laissée « à préciser » reçoit enfin son rôle");
    assert.equal(p1.level, 0);
    assert.match(p1.viewName ?? "", /Plan architectural/);
    const p2 = refreshed.documents.find((document) => document.id === "ecartee-p2")!;
    assert.equal(p2.type, "other", "« autre document » choisi volontairement reste « autre document »");
    assert.equal(p2.viewName, "p.2 — Autre document");
  } finally {
    process.env.PDF_OCR_CACHE_DIR = previous;
    await rm(cache, { recursive: true, force: true });
  }
});

// --- Banc d'essai ---------------------------------------------------------------------------------

/** Une liasse RASTER : chaque page est une image, aucune police, exactement comme le dossier réel.
 *  Les fragments fournis sont collés à leur taille native, à la position RELATIVE qu'ils occupent
 *  sur la planche d'origine — la page est donc rendue par le pipeline au même grain que le scan. */
async function rasterPdf(pages: Array<Array<{ image: URL; x: number; y: number }>>): Promise<Buffer> {
  const { createCanvas, loadImage } = await import("@napi-rs/canvas");
  const [W, H] = [2620, 1852]; // une page A3 (1191 × 842 pt) rendue à l'échelle de lecture OCR
  const objects = new Map<number, Buffer>();
  const put = (num: number, body: Buffer | string) => objects.set(num, Buffer.isBuffer(body) ? body : Buffer.from(body, "latin1"));
  put(1, "<< /Type /Catalog /Pages 2 0 R >>");
  put(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, index) => `${3 + index * 3} 0 R`).join(" ")}] >>`);
  for (let index = 0; index < pages.length; index += 1) {
    const canvas = createCanvas(W, H);
    const context = canvas.getContext("2d");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, W, H);
    for (const paste of pages[index]) {
      const image = await loadImage(await readFile(paste.image));
      context.drawImage(image, Math.round(paste.x * W), Math.round(paste.y * H));
    }
    const pixels = context.getImageData(0, 0, W, H).data;
    const rgb = Buffer.alloc(W * H * 3);
    for (let p = 0, q = 0; p < pixels.length; p += 4, q += 3) { rgb[q] = pixels[p]; rgb[q + 1] = pixels[p + 1]; rgb[q + 2] = pixels[p + 2]; }
    const data = deflateSync(rgb, { level: 9 });
    const [page, content, xobject] = [3 + index * 3, 4 + index * 3, 5 + index * 3];
    put(page, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 1191 842] /Resources << /XObject << /Im0 ${xobject} 0 R >> >> /Contents ${content} 0 R >>`);
    const stream = Buffer.from("q 1191 0 0 842 0 0 cm /Im0 Do Q", "latin1");
    put(content, Buffer.concat([Buffer.from(`<< /Length ${stream.length} >>\nstream\n`, "latin1"), stream, Buffer.from("\nendstream", "latin1")]));
    put(xobject, Buffer.concat([
      Buffer.from(`<< /Type /XObject /Subtype /Image /Width ${W} /Height ${H} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${data.length} >>\nstream\n`, "latin1"),
      data, Buffer.from("\nendstream", "latin1"),
    ]));
  }
  const parts: Buffer[] = [Buffer.from("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n", "latin1")];
  const offsets = new Map<number, number>();
  let at = parts[0].length;
  for (const num of [...objects.keys()].sort((a, b) => a - b)) {
    offsets.set(num, at);
    const chunk = Buffer.concat([Buffer.from(`${num} 0 obj\n`, "latin1"), objects.get(num)!, Buffer.from("\nendobj\n", "latin1")]);
    parts.push(chunk);
    at += chunk.length;
  }
  const top = Math.max(...objects.keys()) + 1;
  let xref = `xref\n0 ${top}\n0000000000 65535 f \n`;
  for (let num = 1; num < top; num += 1) xref += `${String(offsets.get(num) ?? 0).padStart(10, "0")} 00000 n \n`;
  parts.push(Buffer.from(`${xref}trailer\n<< /Size ${top} /Root 1 0 R >>\nstartxref\n${at}\n%%EOF\n`, "latin1"));
  return Buffer.concat(parts);
}
