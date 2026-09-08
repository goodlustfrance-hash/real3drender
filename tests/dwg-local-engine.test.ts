// Moteur DWG LOCAL réellement actif (ticket « ACTIVER DWG RÉEL UNIQUEMENT »).
//
// Six tests ciblés sur ce qui décide qu'un DWG est RÉELLEMENT lisible ici : la signature du
// fichier, la disponibilité du moteur local, la conversion réelle de VRAIS fichiers DWG produits
// par AutoCAD (fixtures binaires, jamais fabriquées par nous), le fait que le format soit annoncé
// « disponible » à l'interface, le recadrage qui rend un vrai plan d'architecte exploitable, et
// l'entrée de deux DWG dans UN seul dossier architectural.
//
// Aucun appel réseau, aucun service externe : tout se joue sur ce serveur.
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { matchesDwgSignature, dwgLocalAdapter } from "../src/lib/cad/adapters/dwg-local.ts";
import { cadEngineStatus, readCADDocument, resolveCADAdapter } from "../src/lib/cad/cad-registry.ts";
import { canonicalBounds, createCanonicalDocument, canonicalSummary } from "../src/lib/cad/canonical-cad.ts";
import { canonicalToProjectPlan } from "../src/lib/cad/canonical-to-plan.ts";
import { resolveArchitectureFormats } from "../src/lib/plan-import/architecture-formats-server.ts";
import { acceptAttributeFor } from "../src/lib/plan-import/architecture-formats.ts";
import { guessDocumentRole } from "../src/lib/projects/project-document.ts";
import { assembleMultiLevelPlan } from "../src/lib/projects/multi-level-plan.ts";
import { cadImportAdapter } from "../src/lib/plan-import/cad-architecture-adapter.ts";

// Le binaire est celui configuré pour la production (.env) : le test vérifie L'INSTALLATION réelle
// de ce serveur, pas un moteur factice. Sans .env lisible, le PATH sert de repli.
function configuredConverter(): string {
  const line = readFileSync(join(import.meta.dirname, "..", ".env"), "utf8").split("\n").find((row) => row.startsWith("DWG_LOCAL_CONVERTER="));
  return line ? line.slice("DWG_LOCAL_CONVERTER=".length).trim() : "";
}
process.env.DWG_LOCAL_CONVERTER = configuredConverter();

const fixture = (name: string): ArrayBuffer => {
  const bytes = readFileSync(join(import.meta.dirname, "fixtures", name));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
};
const AUTOCAD_2000 = "autocad-2000-sample.dwg";
const AUTOCAD_2018 = "autocad-2018-sample.dwg";

test("la signature DWG est lue dans le FICHIER, jamais déduite de son extension", () => {
  assert.equal(matchesDwgSignature(new Uint8Array(fixture(AUTOCAD_2000)).slice(0, 8)), true, "AC1015 (AutoCAD 2000)");
  assert.equal(matchesDwgSignature(new Uint8Array(fixture(AUTOCAD_2018)).slice(0, 8)), true, "AC1032 (AutoCAD 2018)");
  // Un DXF renommé en .dwg n'est pas un DWG : il doit être refusé comme tel, pas comme « moteur
  // absent ».
  assert.equal(matchesDwgSignature(new TextEncoder().encode("0\nSECTION\n2\nHEADER\n")), false);
  assert.equal(matchesDwgSignature(new Uint8Array(2)), false);
});

test("le moteur DWG local est RÉELLEMENT installé sur ce serveur, et se dit absent quand il ne l'est pas", async () => {
  const available = await dwgLocalAdapter.availability();
  assert.equal(available.available, true, "LibreDWG doit être installé et exécutable ici");
  assert.equal(available.processing, "local", "aucun envoi à un tiers");
  assert.equal(available.reason, undefined);
  assert.ok(available.capabilities.some((line) => line.startsWith("Moteur détecté :")));

  const converter = process.env.DWG_LOCAL_CONVERTER;
  const path = process.env.PATH;
  process.env.DWG_LOCAL_CONVERTER = "/inexistant/dwg2dxf";
  process.env.PATH = "/inexistant";
  try {
    const missing = await dwgLocalAdapter.availability();
    assert.equal(missing.available, false);
    // La raison doit être ACTIONNABLE, jamais un « bientôt ».
    assert.match(missing.reason ?? "", /LibreDWG/);
    assert.match(missing.reason ?? "", /DWG_LOCAL_CONVERTER/);
  } finally {
    process.env.DWG_LOCAL_CONVERTER = converter;
    process.env.PATH = path;
  }
});

test("un VRAI fichier .dwg est converti localement en document canonique", async () => {
  const document = await readCADDocument({ bytes: fixture(AUTOCAD_2018), filename: "plan.dwg", mimeType: "application/acad" });
  assert.equal(document.sourceFormat, "dwg");
  assert.equal(document.producedBy, "dwg-local", "lu par le moteur LOCAL, pas par un service externe");
  const summary = canonicalSummary(document);
  assert.ok(summary.lines + summary.polylines + summary.arcs > 0, "de la géométrie réelle a été lue");
  // La provenance est écrite dans le document lui-même : c'est ce qui permet de prouver, après
  // coup, que le fichier n'a pas quitté la machine.
  assert.ok(document.warnings.some((warning) => warning.includes("n'a jamais quitté ce serveur")));

  const { plan } = canonicalToProjectPlan(document, { filename: "plan.dwg", mimeType: "application/acad" });
  assert.ok(plan.walls.length > 0, "le ProjectPlan porte des murs exploitables");
  assert.equal(plan.provenance?.source, "imported");
});

test("le registre choisit le moteur LOCAL et l'interface annonce DWG « disponible »", async () => {
  const resolution = await resolveCADAdapter({ filename: "plan.dwg", mimeType: "application/acad" });
  assert.equal(resolution.adapter?.id, "dwg-local");
  const status = await cadEngineStatus();
  assert.equal(status.activeDwgEngine, "dwg-local");
  assert.equal(status.externalProcessing, false, "aucun fichier client envoyé à un tiers");
  assert.ok(status.availableFormats.includes("dwg"));
  // Autodesk et ODA restent des adapters OPTIONNELS, présents mais non requis.
  assert.ok(status.adapters.some((adapter) => adapter.id === "autodesk-aps" && !adapter.available));

  const formats = await resolveArchitectureFormats();
  const dwg = formats.find((format) => format.id === "dwg");
  assert.equal(dwg?.status, "disponible");
  assert.match(dwg?.note ?? "", /entièrement local/);
  assert.ok(acceptAttributeFor(formats).includes(".dwg"), "la zone d'import accepte réellement le .dwg");
});

test("un dessin en coordonnées négatives est recadré, jamais déformé ni écrêté", () => {
  const drawing = createCanonicalDocument({
    sourceFormat: "dwg", producedBy: "dwg-local", units: "m",
    lines: [
      { id: "l1", layer: "MURS", start: { x: -12, y: -4 }, end: { x: -2, y: -4 } },
      { id: "l2", layer: "MURS", start: { x: -2, y: -4 }, end: { x: -2, y: 1 } },
    ],
  });
  assert.deepEqual(canonicalBounds(drawing), { minX: -12, minY: -4, maxX: -2, maxY: 1 });
  const { plan, warnings } = canonicalToProjectPlan(drawing, { filename: "plan.dwg", mimeType: "application/acad" });
  assert.equal(plan.walls.length, 2);
  assert.ok(plan.walls.every((wall) => wall.start.x >= 0 && wall.start.y >= 0 && wall.end.x >= 0 && wall.end.y >= 0));
  // Les LONGUEURS sont identiques : une translation ne change aucune dimension.
  const lengths = plan.walls.map((wall) => Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y));
  assert.deepEqual(lengths.map((length) => Math.round(length * 1000)), [10_000, 5000]);
  assert.ok(warnings.some((warning) => warning.includes("recadré dans le quadrant positif")));

  // Un dessin déjà positif n'est PAS touché : les imports existants gardent exactement leur résultat.
  const positive = createCanonicalDocument({ sourceFormat: "dxf", producedBy: "dxf-native", units: "m", lines: [{ id: "l1", layer: "0", start: { x: 3, y: 2 }, end: { x: 9, y: 2 } }] });
  const untouched = canonicalToProjectPlan(positive, { filename: "plan.dxf", mimeType: "application/dxf" });
  assert.equal(untouched.plan.walls[0].start.x, 3);
  assert.ok(!untouched.warnings.some((warning) => warning.includes("recadré")));
});

test("RDC.dwg + ETAGE1.dwg entrent dans UN SEUL dossier architectural", async () => {
  const rdc = guessDocumentRole("RDC.dwg", "application/acad");
  const etage = guessDocumentRole("ETAGE1.dwg", "application/acad");
  assert.deepEqual([rdc.type, rdc.level], ["floor_plan", 0]);
  assert.deepEqual([etage.type, etage.level], ["floor_plan", 1]);

  const [ground, upper] = await Promise.all([
    cadImportAdapter.convert({ bytes: fixture(AUTOCAD_2018), filename: "RDC.dwg" }),
    cadImportAdapter.convert({ bytes: fixture(AUTOCAD_2000), filename: "ETAGE1.dwg" }),
  ]);
  const assembled = assembleMultiLevelPlan([
    { level: 0, name: "RDC", plan: ground.plan },
    { level: 1, name: "Étage 1", plan: upper.plan },
  ]);
  // UN bâtiment, DEUX niveaux empilés — jamais deux projets séparés.
  assert.equal(assembled.levels.length, 2);
  assert.ok(assembled.levels[1].elevationZ > assembled.levels[0].elevationZ, "l'étage est au-dessus du rez-de-chaussée");
  assert.ok(assembled.plan.walls.some((wall) => wall.levelId === assembled.levels[0].id));
  assert.ok(assembled.plan.walls.some((wall) => wall.levelId === assembled.levels[1].id));
});
