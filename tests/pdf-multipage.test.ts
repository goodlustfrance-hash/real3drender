import assert from "node:assert/strict";
import test from "node:test";
import {
  cartoucheText, classifyPdfPage, documentTypeOf, isPreselected, isUsefulPage, pageText,
  type PdfPageText, type PdfTextItem,
} from "../src/lib/projects/pdf-page-classification.ts";
import { listPdfPages, pageNumberOf, pageIdOf } from "../src/lib/projects/pdf-pages.ts";
import { prepareDocumentPage } from "../src/lib/document-renderer.ts";
import { createRebuildProjectHandler } from "../src/lib/projects/project-rebuild-handler.ts";
import { documentSetReadiness, type ProjectDocument } from "../src/lib/projects/project-document.ts";
import { createFileProjectStore } from "../src/lib/projects/project-store.ts";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Ticket « PDF MULTIPAGE : ERREUR AUCUN PLAN DE NIVEAU N'A PU ÊTRE ANALYSÉ ».
//
// Les textes de cartouche ci-dessous sont RELEVÉS TELS QUELS sur les trois liasses Villa Mimoun
// réellement déposées (22 pages). Les PDF eux-mêmes ne sont pas versionnés — ce sont les plans
// d'exécution d'un client — mais ce qu'ils écrivent dans leur cartouche l'est, et c'est exactement
// ce que le classement lit.

/** Construit une page à partir de son cartouche (bande basse) et du texte de sa zone de dessin.
 *  La séparation est celle qui compte : c'est le cartouche qui décide (§ « poids fort »). */
function page(pageNumber: number, cartouche: string, drawing = ""): PdfPageText {
  const items: PdfTextItem[] = [
    ...cartouche.split(" | ").map((text, index) => ({ text, x: 0.6 + index * 0.001, y: 0.06 })),
    ...(drawing ? drawing.split(" | ").map((text, index) => ({ text, x: 0.3, y: 0.3 + index * 0.001 })) : []),
  ];
  return { pageNumber, width: 1191, height: 842, items };
}
const CARTOUCHE = "maitre d'oeuvre lekmassi said execution villa isolee";

/** Le dossier réel, page par page : cartouche relevé, puis les mots de la zone de dessin qui
 *  pourraient induire en erreur. */
const VILLA_MIMOUN: Array<{ file: string; page: PdfPageText; expect: { type: string; level: unknown; structure?: string | null } }> = [
  // --- Plan maconnerie VIlla Type GROUPEMENT Villa MIMOUN.pdf (9 pages) ---
  { file: "maconnerie", page: page(1, ""), expect: { type: "cover", level: null } },
  { file: "maconnerie", page: page(2, `${CARTOUCHE} | 1/100 | Fondation`, "EV | EP | Plan Fondation"), expect: { type: "plan_fondation", level: null } },
  { file: "maconnerie", page: page(3, `${CARTOUCHE} | Plan Maçonnerie | 1/100 | RDC | Plan RDC`, "Personel | Chambre 1 | Cuisine | Salon | Piscine | Terrasse"), expect: { type: "plan_maconnerie", level: 0 } },
  { file: "maconnerie", page: page(4, `${CARTOUCHE} | 1/100 | Plan Maçonnerie | ETAGE`, "Suite parentale | Terrasse | Jardin | Vide sur RDC | Plan Etage"), expect: { type: "plan_maconnerie", level: 1 } },
  { file: "maconnerie", page: page(5, `${CARTOUCHE} | 1/100 | Plan Maçonnerie | TERRASSE`, "Vide sur | Terrasse | Evacuation des eaux pluviales | PlanTerrasse"), expect: { type: "plan_maconnerie", level: "roof_terrace" } },
  { file: "maconnerie", page: page(6, `${CARTOUCHE} | Plan Maçonnerie | 1/100 | Plan aménagement jardin`, "Villa 3 | Piscine | Parking | Terrasse | Espace Bâtis"), expect: { type: "plan_masse", level: null } },
  { file: "maconnerie", page: page(7, `${CARTOUCHE} | 1/100 | Repérage Menuiserie | V04/21`, "Plan RDC | Niveau | Reperage | Allège | Linteau | Porte battante simple"), expect: { type: "menuiserie_schedule", level: 0 } },
  { file: "maconnerie", page: page(8, `${CARTOUCHE} | 1/100 | Repérage Menuiserie | V04/21`, "Plan RDC | B-1 | 300/410 | Aluminium | Coulisse 2 vantaux"), expect: { type: "menuiserie_schedule", level: 0 } },
  // Cette page liste AUSSI les fenêtres de la loge du gardien : l'ouvrage ne doit pourtant pas
  // basculer, car son cartouche ne le nomme pas.
  { file: "maconnerie", page: page(9, `${CARTOUCHE} | 1/100 | Repérage Menuiserie | V04/21`, "LES FENETRES | Plan RDC | Loge Gardien | F-5 | F-6 | Aluminium"), expect: { type: "menuiserie_schedule", level: 0, structure: null } },

  // --- Faux Plafond villa 1&3.pdf (5 pages) ---
  { file: "faux-plafond", page: page(1, ""), expect: { type: "cover", level: null } },
  { file: "faux-plafond", page: page(2, `${CARTOUCHE} | 1/100 | RDC | Plan Faux Plafond`, "unité int. clim | hsp 370 | hsp 260 | Plan RDC"), expect: { type: "plan_faux_plafond", level: 0 } },
  { file: "faux-plafond", page: page(3, `${CARTOUCHE} | 1/100 | ETAGE | Plan Faux Plafond`, "Plan Etage | Jacuzzi | hsp 280 | hsp 270"), expect: { type: "plan_faux_plafond", level: 1 } },
  { file: "faux-plafond", page: page(4, `${CARTOUCHE} | RDC | Plan Faux Plafond`, "Niveau | RDC | COUPE A-A | COUPE B-B | COUPE C-C | COUPES | Placard"), expect: { type: "ceiling_detail", level: 0 } },
  { file: "faux-plafond", page: page(5, `${CARTOUCHE} | ETAGE | Plan Faux Plafond`, "Niveau | ETAGE | COUPE A-A | COUPE B-B | COUPES | Placard"), expect: { type: "ceiling_detail", level: 1 } },

  // --- Détai Façades-coupes Villa Type Groupement Mimoun.pdf (8 pages) ---
  { file: "facades", page: page(1, `${CARTOUCHE} | Façade Principale | V04/21`, "Façade principale | +8.50m | Lamelles de bois | Niveau dalle"), expect: { type: "facade_front", level: null } },
  { file: "facades", page: page(2, `${CARTOUCHE} | Façade Latérale Droite`, "Façade Latérale Droite | +4.65m | Habillage en Bois"), expect: { type: "facade_right", level: null } },
  { file: "facades", page: page(3, `${CARTOUCHE} | Façade Latérale Gauche`, "Façade Latérale gauche | +6.65m | Traitement en Pierre"), expect: { type: "facade_left", level: null } },
  { file: "facades", page: page(4, `${CARTOUCHE} | Façade arrière`, "Façade Arrière | Garde corps en verre | Brise soleil"), expect: { type: "facade_rear", level: null } },
  { file: "facades", page: page(5, `${CARTOUCHE} | Coupe A-A`, "Coupe A-A | +0.00m | +8.50m"), expect: { type: "section", level: null } },
  { file: "facades", page: page(6, `${CARTOUCHE} | 1/100 | Repérage Menuiserie | V04/21`, "Plan RDC | Allège | Linteau | Bois"), expect: { type: "menuiserie_schedule", level: 0 } },
  { file: "facades", page: page(7, `${CARTOUCHE} | Coupe B-B`, "Coupe B-B | +6.85m | +5.65m"), expect: { type: "section", level: null } },
  // La planche « Détail Loge Gardien » : sa zone de dessin porte les mots « Façade Principale »,
  // « Façade Droite », « Coupe A-A »… mais elle décrit un AUTRE bâtiment.
  { file: "facades", page: page(8, `${CARTOUCHE} | Détail Loge Gardien`, "Coupe A-A | Façade Principale | Façade Droite | Façade Gauche | Façade Arrière | loge gardien | Plan Loge Gardien | Détail Loge Gardien"), expect: { type: "structural_detail", level: null, structure: "Loge gardien" } },
];

test("les 22 pages du dossier Villa Mimoun sont décomposées et classées correctement", () => {
  assert.equal(VILLA_MIMOUN.length, 22);
  for (const entry of VILLA_MIMOUN) {
    const result = classifyPdfPage(entry.page);
    assert.equal(result.type, entry.expect.type, `${entry.file} p.${entry.page.pageNumber} : type`);
    assert.deepEqual(result.level, entry.expect.level, `${entry.file} p.${entry.page.pageNumber} : niveau`);
    if (entry.expect.structure !== undefined) assert.equal(result.structure, entry.expect.structure, `${entry.file} p.${entry.page.pageNumber} : ouvrage`);
  }

  // Le résultat attendu par le ticket, vérifié famille par famille.
  const byType = (type: string) => VILLA_MIMOUN.filter((entry) => classifyPdfPage(entry.page).type === type);
  assert.equal(byType("cover").length, 2, "deux couvertures");
  assert.equal(byType("plan_maconnerie").length, 3, "RDC, étage et terrasse");
  assert.equal(byType("plan_fondation").length, 1, "fondation distincte");
  assert.equal(byType("plan_masse").length, 1, "aménagement jardin distinct");
  assert.equal(byType("plan_faux_plafond").length, 2, "faux plafond RDC et étage");
  assert.equal(byType("ceiling_detail").length, 2, "coupes de faux plafond distinctes");
  assert.equal(byType("section").length, 2, "coupes A-A et B-B distinctes");
  assert.equal(byType("menuiserie_schedule").length, 4, "menuiseries distinctes");
  assert.equal(byType("facade_front").length + byType("facade_rear").length + byType("facade_left").length + byType("facade_right").length, 4, "quatre façades, quatre orientations");
  assert.equal(byType("structural_detail").length, 1, "détail loge gardien");

  // LE POINT QUI DÉBLOQUE LE DOSSIER : un RDC et un étage existent, et deviennent des plans de
  // niveau du projet. C'est leur absence apparente qui produisait le message faux.
  const levels = VILLA_MIMOUN
    .map((entry) => classifyPdfPage(entry.page))
    .filter((result) => documentTypeOf(result.type, result.level) === "floor_plan")
    .map((result) => result.level);
  assert.deepEqual(levels, [0, 1]);
});

test("le cartouche l'emporte sur la zone de dessin, et deux ouvrages ne sont jamais fusionnés", () => {
  const loge = VILLA_MIMOUN.find((entry) => entry.file === "facades" && entry.page.pageNumber === 8)!.page;
  // La page contient bel et bien, dans sa zone de dessin, les mots qui en feraient une façade…
  assert.match(pageText(loge), /facade principale/);
  assert.doesNotMatch(cartoucheText(loge), /facade principale/, "le cartouche, lui, ne parle pas de façade");
  // …mais lue normalement, c'est son cartouche qui décide.
  const result = classifyPdfPage(loge);
  assert.equal(result.type, "structural_detail");
  assert.equal(result.structure, "Loge gardien");
  assert.equal(result.sourceKind, "cartouche");
  // Un ouvrage distinct n'est JAMAIS pré-coché : l'importer par défaut fondrait la loge du gardien
  // dans la villa.
  assert.equal(isPreselected(result), false);
  // Il reste néanmoins proposé : c'est une pièce du dossier, à l'utilisateur d'en décider.
  assert.equal(isUsefulPage(result), true);

  // Inversement, la planche de menuiseries de la VILLA cite la loge dans son tableau sans lui
  // appartenir : son cartouche ne la nomme pas, elle reste à la villa.
  const menuiserie = VILLA_MIMOUN.find((entry) => entry.file === "maconnerie" && entry.page.pageNumber === 9)!.page;
  assert.equal(classifyPdfPage(menuiserie).structure, null);

  // CE QUI REND LE CARTOUCHE PORTEUR, et pas seulement l'ordre des règles : une décision prise
  // dans le cartouche est presque certaine, la même décision prise faute de mieux dans la zone de
  // dessin reste une déduction — et l'interface doit la faire confirmer. Deux pages identiques au
  // mot près, selon l'endroit où ce mot est écrit :
  const inCartouche = classifyPdfPage(page(3, `${CARTOUCHE} | Plan Maçonnerie | 1/100 | RDC`, "Salon | Cuisine"));
  const inDrawing = classifyPdfPage(page(3, "", "Plan Maçonnerie | RDC | Salon | Cuisine"));
  assert.equal(inCartouche.type, inDrawing.type, "le rôle lu est le même");
  assert.equal(inCartouche.sourceKind, "cartouche");
  assert.equal(inDrawing.sourceKind, "content");
  assert.ok(inDrawing.confidence < inCartouche.confidence, `une lecture hors cartouche doit être moins sûre (${inDrawing.confidence} < ${inCartouche.confidence})`);
});

test("une couverture n'est pas un plan, et chaque page n'apporte que ce qu'elle a le droit d'apporter", async () => {
  const cover = classifyPdfPage(page(1, ""));
  assert.equal(cover.type, "cover");
  assert.equal(isUsefulPage(cover), false, "une page de garde ne devient pas un document du dossier");
  assert.deepEqual(cover.contributionAllowed, []);

  const contributionOf = (file: string, pageNumber: number) => classifyPdfPage(VILLA_MIMOUN.find((entry) => entry.file === file && entry.page.pageNumber === pageNumber)!.page).contributionAllowed;
  // Les règles métier du ticket, vérifiées sur les pages réelles.
  assert.deepEqual(contributionOf("maconnerie", 3), ["xy"], "la maçonnerie définit les murs");
  assert.deepEqual(contributionOf("maconnerie", 2), ["site"], "la fondation ne crée PAS les murs habitables");
  assert.deepEqual(contributionOf("faux-plafond", 2), ["ceiling_height"], "le faux plafond ne remplace jamais la maçonnerie");
  assert.deepEqual(contributionOf("maconnerie", 7), ["openings_detail"], "le repérage menuiserie ne dessine aucun mur");
  assert.deepEqual(contributionOf("facades", 1), ["z", "openings_control"], "une façade contraint le Z et contrôle les ouvertures");
  assert.deepEqual(contributionOf("facades", 5), ["z"], "une coupe contraint le Z");
  assert.deepEqual(contributionOf("facades", 8), ["local_detail"], "un détail reste local");

  // Une façade ne crée jamais un niveau : aucune des quatre ne porte de niveau.
  for (const number of [1, 2, 3, 4]) {
    assert.equal(classifyPdfPage(VILLA_MIMOUN.find((entry) => entry.file === "facades" && entry.page.pageNumber === number)!.page).level, null);
  }

  // LE RÔLE DOIT SURVIVRE À L'ENREGISTREMENT. Le type de document est trop grossier pour le porter :
  // un repérage menuiserie, un plan de faux plafond et un détail constructif sont tous « other ».
  // Le store relit les documents champ par champ et laisse tomber ce qu'il ne connaît pas — le rôle
  // disparaissait donc au rechargement, et l'enrichissement architectural, ne sachant plus à quelle
  // page demander quoi, ne lisait plus rien EN SILENCE. Défaut trouvé en production, pas en test.
  assert.equal(await roundTrip("menuiserie_schedule"), "menuiserie_schedule");
  assert.equal(await roundTrip("plan_faux_plafond"), "plan_faux_plafond");
  assert.equal(await roundTrip("inventé"), undefined, "un rôle inconnu est écarté, jamais recopié tel quel");
});

/** Enregistre une page puis la RELIT depuis le disque, par le store réel. */
async function roundTrip(pageType: string): Promise<string | undefined> {
  const directory = await mkdtemp(join(tmpdir(), "r3d-pagetype-"));
  try {
    const store = createFileProjectStore(directory);
    const project = await store.create({ userId: "u", name: "Dossier", sourceType: "plan-analysis" });
    await store.saveDocumentsIfOwned(project.id, "u", [{
      id: "d1", projectId: project.id, filename: "p.7 — Repérage menuiserie", mimeType: "application/pdf", byteSize: 10,
      type: "other", level: 0, confirmedByUser: true, confidence: 0.95, source: "ai", order: 0,
      analysisStatus: "pending", createdAt: "2026-09-06T00:00:00.000Z", viewId: "page-7", pageType,
    } as unknown as ProjectDocument]);
    return (await store.getForUser(project.id, "u"))?.documents[0].pageType;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test("la page demandée est réellement extraite et rendue, jamais la page 1", async () => {
  // PDF minimal à 3 pages, écrit ici plutôt que versionné : chaque page porte un texte différent et
  // la troisième une taille différente, ce qui permet de vérifier que c'est BIEN elle qui est rendue.
  const pdf = buildPdf([
    { width: 300, height: 200, text: "Plan Fondation" },
    { width: 300, height: 200, text: "Plan Maconnerie RDC" },
    { width: 400, height: 260, text: "Facade Principale" },
  ]);
  const pages = await listPdfPages(pdf);
  assert.equal(pages.length, 3);
  assert.deepEqual(pages.map((entry) => entry.pageId), ["p1", "p2", "p3"]);
  assert.deepEqual(pages.map((entry) => entry.classification.type), ["plan_fondation", "plan_maconnerie", "facade_front"]);
  assert.equal(pages[1].classification.level, 0);

  // L'identifiant de page fait l'aller-retour : c'est lui qui relie un document logique à sa page.
  assert.equal(pageNumberOf(pageIdOf(3)), 3);
  assert.equal(pageNumberOf("view-1"), null, "une vue CAD n'est pas une page de PDF");
  assert.equal(pageNumberOf(undefined), null);

  const document = { bytes: pdf, mimeType: "application/pdf", filename: "liasse.pdf" };
  const third = await prepareDocumentPage({ ...document, page: 3 });
  assert.equal(third.page, 3);
  assert.equal(third.pdfFirstPageOnly, false, "une page CHOISIE n'est pas une troncature");
  assert.match(third.filename, /page-3\.png$/);

  // La preuve que ce n'est pas la page 1 : la page 3 est plus grande, l'image l'est donc aussi.
  const first = await prepareDocumentPage(document);
  assert.equal(first.page, 1);
  assert.equal(first.pdfFirstPageOnly, true, "sans page précisée, on sait qu'on n'a lu que la première");
  assert.ok(third.bytes.byteLength !== first.bytes.byteLength);
  assert.ok(pngSize(third.bytes).width > pngSize(first.bytes).width, `page 3 (${pngSize(third.bytes).width} px) doit être plus large que la page 1 (${pngSize(first.bytes).width} px)`);
});

test("« aucun plan de niveau » n'est dit que si le dossier n'en contient réellement aucun", async () => {
  const base = { projectId: "projet", mimeType: "application/pdf", byteSize: 10, confirmedByUser: true, confidence: 1, source: "user" as const, analysisStatus: "pending" as const, createdAt: "2026-09-06T00:00:00.000Z" };
  const pages: ProjectDocument[] = [
    { ...base, id: "rdc", filename: "Maçonnerie — p.3 RDC", type: "floor_plan", level: 0, order: 0, sourceDocumentId: "liasse", viewId: "p3" },
    { ...base, id: "etage", filename: "Maçonnerie — p.4 Étage", type: "floor_plan", level: 1, order: 1, sourceDocumentId: "liasse", viewId: "p4" },
    { ...base, id: "facade", filename: "Façades — p.1 Façade principale", type: "elevation", level: null, order: 2, sourceDocumentId: "liasse2", viewId: "p1" },
    { ...base, id: "liasse", filename: "Plan maconnerie.pdf", type: "other", level: null, order: 3, isViewSource: true, analysisStatus: "skipped" },
  ];
  // Le dossier décomposé est PRÊT : plus aucune incertitude, deux niveaux identifiés.
  assert.equal(documentSetReadiness(pages).ready, true);

  const calls: Array<number | undefined> = [];
  const handler = (options: { analyze: (file: File, page?: number) => Promise<never>; documents: ProjectDocument[] }) => createRebuildProjectHandler({
    requireUser: async () => ({ userId: "u1" }) as never,
    getProject: async () => ({ id: "projet", documents: options.documents }),
    getFile: async () => Buffer.from("%PDF-1.4"),
    analyze: options.analyze,
    savePlan: async () => undefined,
    saveDocuments: async () => undefined,
  });

  // 1. Les plans de niveau existent mais sont illisibles : on nomme les documents en cause, on ne
  //    prétend PAS que le dossier n'en contient aucun.
  const unreadable = await handler({ documents: pages, analyze: async (_file, page) => { calls.push(page); throw new Error("PLAN_SCHEMA_INVALID"); } })(new Request("http://local", { method: "POST" }), { params: Promise.resolve({ id: "projet" }) });
  const failure = await unreadable.json();
  assert.equal(unreadable.status, 502);
  assert.equal(failure.code, "REBUILD_LEVELS_UNREADABLE");
  assert.match(failure.error, /Maçonnerie — p\.3 RDC/);
  assert.doesNotMatch(failure.error, /Aucun plan de niveau/);
  // La PAGE du document logique est bien celle transmise à l'analyse — c'est tout le correctif :
  // sans elle, c'est la page 1 (une couverture) qui était lue.
  assert.deepEqual(calls, [3, 4]);

  // 2. Un dossier qui ne contient réellement aucun plan de niveau : là, et là seulement, le message.
  const withoutLevels = pages.filter((document) => document.type !== "floor_plan");
  const empty = await handler({ documents: withoutLevels, analyze: async () => { throw new Error("never"); } })(new Request("http://local", { method: "POST" }), { params: Promise.resolve({ id: "projet" }) });
  const blocked = await empty.json();
  assert.equal(blocked.code, "DOCUMENTS_NOT_READY");
  assert.match(blocked.error, /Aucun plan de niveau identifié/);
});

// --- Outillage de test ---------------------------------------------------------------------------

/** PDF minimal, valide et multipage. Écrit à la main pour ne pas versionner les plans d'un client :
 *  le test a besoin d'un PDF RÉEL (pdfjs le relit vraiment), pas d'un simulacre. */
function buildPdf(pages: Array<{ width: number; height: number; text: string }>): ArrayBuffer {
  const objects: string[] = [];
  const kids = pages.map((_, index) => `${3 + index * 2} 0 R`).join(" ");
  objects.push("<</Type/Catalog/Pages 2 0 R>>");
  objects.push(`<</Type/Pages/Kids[${kids}]/Count ${pages.length}>>`);
  const fontRef = 3 + pages.length * 2;
  for (const entry of pages) {
    // Le texte est posé BAS dans la page (y = 20 sur 200) : c'est la bande du cartouche.
    const stream = `BT /F1 12 Tf 20 20 Td (${entry.text}) Tj ET`;
    objects.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${entry.width} ${entry.height}]/Resources<</Font<</F1 ${fontRef} 0 R>>>>/Contents ${objects.length + 2} 0 R>>`);
    objects.push(`<</Length ${stream.length}>>\nstream\n${stream}\nendstream`);
  }
  objects.push("<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>");

  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((object, index) => {
    offsets.push(body.length);
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const startxref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) body += `${String(offset).padStart(10, "0")} 00000 n \n`;
  body += `trailer\n<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${startxref}\n%%EOF\n`;
  return new TextEncoder().encode(body).buffer as ArrayBuffer;
}

/** Largeur et hauteur lues dans l'en-tête IHDR d'un PNG. */
function pngSize(bytes: ArrayBuffer): { width: number; height: number } {
  const view = new DataView(bytes);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}
