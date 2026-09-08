import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { classifyPdfPage, isUsefulPage, type PdfPageText } from "../src/lib/projects/pdf-page-classification.ts";
import { rasterSignature } from "../src/lib/projects/pdf-raster-signature.ts";
import { listPdfPages, pageVisuals } from "../src/lib/projects/pdf-pages.ts";
import { createListDocumentViewsHandler, createCreateDocumentViewsHandler, type DocumentViewsDeps } from "../src/lib/projects/document-views-handler.ts";
import { documentSetReadiness, type ProjectDocument } from "../src/lib/projects/project-document.ts";

// Ticket « PDF MULTIPAGE RASTER : DÉCOMPOSER LES 33 PAGES AVANT CLASSIFICATION ».
//
// Le dossier réel Villa Oasis — 33 pages, 0 objet /Font, 66 images — était affiché comme « 1
// document détecté ». La cause tenait en une ligne : « page sans texte = page de garde ». Vraie
// pour une liasse vectorielle dont la première page est vide ; fausse, et coûteuse, pour une liasse
// entièrement scannée, où elle transformait les 33 pages en 33 couvertures écartées à 0,75 de
// confiance. Ces cinq tests verrouillent la correction sur un VRAI PDF raster, construit ici.

/** Un PDF raster minimal : `pages` pages, chacune une image RGB, AUCUNE police. C'est exactement la
 *  structure du dossier Oasis, en miniature — pdfjs le lit réellement, canvas le rend réellement. */
function rasterPdf(pages: number, paint: (page: number, x: number, y: number) => [number, number, number]): Buffer {
  const size = 24;
  const objects = new Map<number, Buffer>();
  const put = (num: number, body: Buffer | string) => objects.set(num, Buffer.isBuffer(body) ? body : Buffer.from(body, "latin1"));
  put(1, "<< /Type /Catalog /Pages 2 0 R >>");
  put(2, `<< /Type /Pages /Count ${pages} /Kids [${Array.from({ length: pages }, (_, i) => `${3 + i * 3} 0 R`).join(" ")}] >>`);
  for (let i = 0; i < pages; i += 1) {
    const [page, content, image] = [3 + i * 3, 4 + i * 3, 5 + i * 3];
    put(page, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /XObject << /Im0 ${image} 0 R >> >> /Contents ${content} 0 R >>`);
    const stream = Buffer.from("q 200 0 0 200 0 0 cm /Im0 Do Q", "latin1");
    put(content, Buffer.concat([Buffer.from(`<< /Length ${stream.length} >>\nstream\n`, "latin1"), stream, Buffer.from("\nendstream", "latin1")]));
    const raw = Buffer.alloc(size * size * 3);
    for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) raw.set(paint(i + 1, x, y), (y * size + x) * 3);
    const data = deflateSync(raw);
    put(image, Buffer.concat([
      Buffer.from(`<< /Type /XObject /Subtype /Image /Width ${size} /Height ${size} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${data.length} >>\nstream\n`, "latin1"),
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

/** Un dessin technique : fond blanc, quelques traits noirs — la famille la plus courante d'une liasse. */
const drawing = (_page: number, x: number, y: number): [number, number, number] => (x % 11 === 0 || y % 13 === 0 ? [20, 20, 20] : [255, 255, 255]);
const empty = (): PdfPageText => ({ pageNumber: 1, width: 1191, height: 842, items: [] });

test("dans une liasse SANS aucune couche texte, une page vide n'est plus une couverture", () => {
  const signature = { kind: "drawing" as const, ink: 0.16, colour: 0.07, confidence: 0.4, reason: "trait sur fond clair" };

  // Le défaut mesuré sur Villa Oasis : 33 pages devenaient « Couverture » à 0,75, donc écartées.
  const raster = classifyPdfPage(empty(), { documentHasTextLayer: false, raster: signature });
  assert.notEqual(raster.type, "cover");
  assert.ok(isUsefulPage(raster), "une page raster doit rejoindre le dossier, pas en être écartée");
  assert.ok(raster.confidence < 0.75, "aucune certitude ne doit être affichée sur une page qu'on ne sait pas lire");
  assert.match(raster.label, /à préciser|référence/);

  // Sans signature, on ne prétend rien de plus — mais la page reste attachée.
  const blind = classifyPdfPage(empty(), { documentHasTextLayer: false });
  assert.equal(blind.type, "other");
  assert.ok(isUsefulPage(blind));

  // NON-RÉGRESSION Villa Mimoun : dans une liasse qui PORTE du texte, une page vide reste bien une
  // page de garde — c'est le comportement validé, et il ne doit pas bouger.
  const cover = classifyPdfPage(empty(), { documentHasTextLayer: true });
  assert.equal(cover.type, "cover");
  assert.equal(classifyPdfPage(empty()).type, "cover", "sans contexte, le classement d'origine est conservé");
});

test("la lecture des pixels sépare dessin, rendu, tableau et page vierge — sans OCR ni IA", () => {
  const build = (paint: (x: number, y: number) => [number, number, number]) => {
    const w = 60, h = 40, pixels = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
      const [r, g, b] = paint(x, y);
      pixels.set([r, g, b, 255], (y * w + x) * 4);
    }
    return rasterSignature(pixels, w, h, 1);
  };
  assert.equal(build(() => [255, 255, 255]).kind, "blank");
  assert.equal(build((x, y) => (x % 9 === 0 || y % 11 === 0 ? [10, 10, 10] : [255, 255, 255])).kind, "drawing");
  // Une perspective réelle n'est pas colorée à 100 % : ciel, murs blancs et marges restent clairs.
  // L'échantillon est donc à 40 % de couleur — juste au-dessus du seuil, pour qu'il porte vraiment.
  assert.equal(build((x) => (x % 5 < 2 ? [220, 60, 40] : [250, 250, 250])).kind, "image", "une perspective couvre la page de couleur");
  assert.equal(build((x, y) => ((x + y) % 3 === 0 ? [250, 250, 250] : [90, 90, 90])).kind, "dense", "un tableau couvre la page sans couleur");
  // La confiance d'une lecture visuelle reste basse : voir un dessin ne dit pas que c'est le RDC.
  assert.ok(build((x, y) => (x % 9 === 0 || y % 11 === 0 ? [10, 10, 10] : [255, 255, 255])).confidence <= 0.5);
});

test("un vrai PDF raster de plusieurs pages donne autant de cartes, chacune avec sa vignette", async () => {
  const pdf = rasterPdf(6, drawing);
  const bytes = pdf.buffer.slice(pdf.byteOffset, pdf.byteOffset + pdf.byteLength) as ArrayBuffer;

  const visuals = await pageVisuals(bytes);
  assert.equal(visuals.size, 6);
  const signatures = new Map([...visuals].flatMap(([page, visual]) => (visual.signature ? [[page, visual.signature] as const] : [])));
  const pages = await listPdfPages(bytes, { signatures });
  assert.equal(pages.length, 6, "un PDF raster n'est PAS un document mono-page");
  assert.equal(pages.filter((page) => page.classification.type === "cover").length, 0);
  // Identifiants stables : c'est ce qui garantit « même dossier après rechargement ».
  assert.deepEqual(pages.map((page) => page.pageId), ["p1", "p2", "p3", "p4", "p5", "p6"]);

  const { deps } = harness(pdf);
  const response = await createListDocumentViewsHandler(deps)(new Request("https://r3d.test"), context());
  const payload = await response.json() as { multiple: boolean; pages: number; views: Array<{ id: string; preview: string | null }>; ignored?: unknown[] };
  assert.equal(payload.multiple, true, "l'interface doit annoncer une liasse, jamais « 1 document détecté »");
  assert.equal(payload.pages, 6);
  assert.equal(payload.views.length, 6);
  assert.equal(payload.views.filter((view) => view.preview).length, 6, "chaque page doit porter sa miniature");
  assert.deepEqual(payload.ignored ?? [], []);
});

test("une page non cochée reste attachée au dossier — aucune page n'est perdue", async () => {
  const pdf = rasterPdf(5, drawing);
  const { deps, state } = harness(pdf);
  const response = await createCreateDocumentViewsHandler(deps)(
    new Request("https://r3d.test", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ views: ["p1", "p2", "p3", "p4", "p5"].map((id) => ({ id, name: `${id} — Dessin technique`, selected: id === "p2", ...(id === "p2" ? { type: "floor_plan", level: 0 } : {}) })) }),
    }), context());
  assert.equal(response.status, 200);

  const attached = state.documents.filter((document) => document.sourceDocumentId === "liasse");
  assert.equal(attached.length, 5, "les 5 pages rejoignent le dossier, cochées ou non");
  assert.equal(attached.filter((document) => document.analysisStatus === "skipped").length, 4);
  // Le libellé vu sur la carte est celui du dossier : la page n'est pas renommée en cours de route.
  assert.equal(attached.find((document) => document.viewId === "p3")!.viewName, "p3 — Dessin technique");
  // Et rien n'est mis à l'écart en silence.
  const source = state.documents.find((document) => document.id === "liasse")!;
  assert.equal(source.excludedViewIds, undefined);
  assert.equal(source.isViewSource, true);
});

test("une page classée RDC débloque le dossier, les autres pages ne le bloquent pas", async () => {
  const pdf = rasterPdf(5, drawing);
  const { deps, state } = harness(pdf);
  await createCreateDocumentViewsHandler(deps)(
    new Request("https://r3d.test", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ views: ["p1", "p2", "p3", "p4", "p5"].map((id) => ({ id, name: `${id} — Dessin technique`, selected: id === "p2", ...(id === "p2" ? { type: "floor_plan", level: 0 } : {}) })) }),
    }), context());

  const readiness = documentSetReadiness(state.documents);
  assert.equal(readiness.ready, true, "un plan de niveau identifié suffit : le bouton ne doit plus rester bloqué");
  assert.deepEqual(readiness.pending, [], "32 pages de référence ne sont pas 32 documents à confirmer");
  assert.equal(readiness.reason, undefined);

  // Sans aucune page classée en niveau, le dossier reste honnêtement bloqué — et le dit.
  const { deps: other, state: alone } = harness(pdf);
  await createCreateDocumentViewsHandler(other)(
    new Request("https://r3d.test", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ views: [{ id: "p1", name: "p1 — Image / rendu — référence", selected: true }] }),
    }), context());
  assert.match(documentSetReadiness(alone.documents).reason ?? "", /Aucun plan de niveau identifié/);
});

// --- Banc d'essai ---------------------------------------------------------------------------------

const context = () => ({ params: Promise.resolve({ id: "projet", documentId: "liasse" }) });

function harness(pdf: Buffer) {
  const source: ProjectDocument = {
    id: "liasse", projectId: "projet", filename: "liasse.pdf", mimeType: "application/pdf",
    byteSize: pdf.length, type: "floor_plan", level: null, confidence: 0.35, confirmedByUser: false,
    source: "filename", order: 0, analysisStatus: "pending", createdAt: "2026-09-07T00:00:00.000Z",
  };
  const state = { documents: [source] as ProjectDocument[] };
  let counter = 0;
  const deps = {
    requireUser: async () => ({ userId: "u1", email: "qa@real3drender.test" }),
    getProject: async () => ({ id: "projet", userId: "u1", documents: state.documents }),
    getFile: async () => pdf,
    readCad: async () => { throw new Error("pas de CAD dans ce test"); },
    isCad: () => false,
    saveDocuments: async (_id: string, _userId: string, documents: ProjectDocument[]) => { state.documents = documents; return { documents }; },
    newId: () => `page-${++counter}`,
    now: () => "2026-09-07T00:00:00.000Z",
  } as unknown as DocumentViewsDeps;
  return { deps, state };
}
