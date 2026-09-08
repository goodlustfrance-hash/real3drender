// Architecture d'import CAD indépendante (ticket « IMPORT CAD INDÉPENDANT / DWG PROFESSIONNEL »).
//
// Six tests ciblés sur ce qui décide de l'indépendance : le format canonique, sa conversion vers le
// modèle métier, le registre qui choisit un moteur en privilégiant le local, l'absence totale de
// dépendance du code métier envers un fournisseur, et le fait qu'un moteur absent se dise absent
// au lieu de produire un faux plan.
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { CAD_ADAPTERS, cadEngineStatus, isCADFile, preferredDwgEngine, readCADDocument, resolveCADAdapter } from "../src/lib/cad/cad-registry.ts";
import { CADImportError } from "../src/lib/cad/cad-adapter.ts";
import { canonicalSummary, createCanonicalDocument, hasUsableContent } from "../src/lib/cad/canonical-cad.ts";
import { canonicalToProjectPlan } from "../src/lib/cad/canonical-to-plan.ts";
import { dxfImportAdapter } from "../src/lib/plan-import/dxf-import-adapter.ts";

const DXF = `0\nSECTION\n2\nHEADER\n9\n$INSUNITS\n70\n6\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n0\nLINE\n8\nMurs\n10\n0\n20\n0\n11\n5\n21\n0\n0\nLINE\n8\nMurs\n10\n5\n20\n0\n11\n5\n21\n4\n0\nTEXT\n8\nTextes\n10\n1\n20\n1\n40\n0.25\n1\nSéjour\n0\nINSERT\n8\nBlocs\n2\nPORTE_90\n10\n2\n20\n0\n0\nENDSEC\n0\nEOF\n`;
const bytesOf = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer;
const DWG_HEADER = () => { const bytes = new Uint8Array(64); new TextEncoder().encodeInto("AC1032", bytes); return bytes.buffer as ArrayBuffer; };

test("le document canonique est neuf à chaque lecture et décrit ce qui a été RÉELLEMENT lu", async () => {
  const document = await readCADDocument({ bytes: bytesOf(DXF), filename: "plan.dxf" });
  assert.equal(document.sourceFormat, "dxf");
  assert.equal(document.producedBy, "dxf-native");
  assert.equal(document.units, "m");
  const summary = canonicalSummary(document);
  assert.equal(summary.lines, 2);
  assert.equal(summary.texts, 1, "les textes du fichier sont conservés");
  assert.equal(summary.blocks, 1, "les blocs insérés sont conservés avec leur nom");
  assert.equal(document.blocks[0].name, "PORTE_90");
  assert.deepEqual(document.layers.map((layer) => layer.name).sort(), ["Blocs", "Murs", "Textes"]);
  // Un DXF de dessin ne porte AUCUNE sémantique de bâtiment : le dire est le cœur de l'honnêteté
  // du format canonique.
  assert.equal(summary.semantic, false);
  // Deux lectures successives ne partagent aucun tableau : un fichier vide reste vide.
  const empty = await readCADDocument({ bytes: bytesOf(`0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF\n`), filename: "vide.dxf" });
  assert.equal(hasUsableContent(empty), false);
});

test("canonical -> ProjectPlan : sémantique quand elle existe, traits sinon — jamais confondus", () => {
  const semantic = createCanonicalDocument({
    sourceFormat: "ifc", producedBy: "test", units: "m",
    levels: [{ id: "level-0", name: "RDC", elevation: 0, height: 2.8 }],
    walls: [{ id: "w-1", layer: "A-WALL", start: { x: 0, y: 0 }, end: { x: 6, y: 0 }, thickness: 0.22, height: 2.8, levelId: "level-0" }],
    windows: [{ id: "win-1", kind: "window", layer: "A-GLAZ", position: { x: 3, y: 0 }, width: 1.4, height: 1.2, sillHeight: 0.9, levelId: "level-0" }],
  });
  const result = canonicalToProjectPlan(semantic, { filename: "maison.ifc", mimeType: "model/ifc" });
  assert.equal(result.plan.walls.length, 1);
  // Une épaisseur LUE dans le fichier est une mesure, pas une estimation.
  assert.equal(result.plan.walls[0].thickness, 0.22);
  assert.equal(result.plan.walls[0].thicknessStatus, "known");
  assert.equal(result.plan.walls[0].heightStatus, "known");
  assert.equal(result.plan.levels[0].height, 2.8);
  assert.equal(result.plan.windows[0].hostWallId, "w-1");
  assert.equal(result.plan.windows[0].elevationZ, 0.9);
  assert.ok(result.warnings.some((warning) => warning.includes("sémantique lue directement")));

  const drawing = createCanonicalDocument({
    sourceFormat: "dxf", producedBy: "test", units: "mm",
    lines: [{ id: "l1", layer: "0", start: { x: 0, y: 0 }, end: { x: 5000, y: 0 } }],
  });
  const fromLines = canonicalToProjectPlan(drawing, { filename: "plan.dxf", mimeType: "application/dxf" });
  assert.equal(fromLines.plan.walls.length, 1);
  assert.equal(fromLines.plan.walls[0].end.x, 5, "l'unité mm est réellement appliquée");
  assert.equal(fromLines.plan.walls[0].thicknessStatus, "unknown");
  assert.ok(fromLines.warnings.some((warning) => warning.includes("déduit(s) de traits")));
});

test("le DXF de production passe par la nouvelle architecture, sans seconde implémentation", async () => {
  const result = await dxfImportAdapter.convert({ bytes: bytesOf(DXF), filename: "plan.dxf" });
  assert.equal(result.plan.walls.length, 2);
  assert.equal(result.plan.walls[0].end.x, 5);
  assert.ok(result.warnings.some((warning) => warning.includes("Calques détectés")));
  // Le fichier historique ne contient plus AUCUNE logique de parsing : uniquement l'assemblage.
  const source = readFileSync(join(process.cwd(), "src/lib/plan-import/dxf-import-adapter.ts"), "utf8");
  assert.ok(!source.includes("DxfParser"), "le parsing DXF ne doit plus vivre dans l'adapter historique");
  assert.ok(source.includes("createCadArchitectureAdapter"));
});

test("le registre privilégie le traitement LOCAL et refuse proprement sans moteur", async () => {
  assert.equal(isCADFile({ filename: "plan.dxf" }), true);
  assert.equal(isCADFile({ filename: "plan.dwg" }), true);
  assert.equal(isCADFile({ filename: "plan.ifc" }), true);
  assert.equal(isCADFile({ filename: "photo.png" }), false);

  const dxf = await resolveCADAdapter({ filename: "plan.dxf" });
  assert.equal(dxf.adapter?.id, "dxf-native");
  assert.equal(dxf.adapter?.processing, "local");

  // Sur ce serveur, aucun moteur DWG n'est installé : le registre le dit, avec la marche à suivre.
  const dwg = await resolveCADAdapter({ filename: "plan.dwg" }, {} as unknown as NodeJS.ProcessEnv);
  assert.equal(dwg.adapter, null);
  assert.equal(dwg.candidates.length, 3, "trois moteurs DWG sont prévus (local, ODA, Autodesk)");
  assert.ok(dwg.candidates.every((candidate) => typeof candidate.reason === "string" && candidate.reason.length > 20));
  await assert.rejects(
    readCADDocument({ bytes: DWG_HEADER(), filename: "plan.dwg" }, {} as unknown as NodeJS.ProcessEnv),
    (error: unknown) => error instanceof CADImportError && error.code === "ENGINE_NOT_AVAILABLE" && /moteur/i.test(error.message),
  );
  // Un fichier qui n'est PAS un DWG est refusé comme tel, même sans moteur : la validation de
  // format ne dépend d'aucun fournisseur.
  await assert.rejects(
    readCADDocument({ bytes: bytesOf("ceci n'est pas un dwg"), filename: "faux.dwg" }, {} as unknown as NodeJS.ProcessEnv),
    (error: unknown) => error instanceof CADImportError && error.code === "PARSE_FAILED",
  );
  // La préférence de moteur est lue, mais ne peut jamais rendre un import impossible.
  assert.equal(preferredDwgEngine({ CAD_DWG_ENGINE: "oda" } as unknown as NodeJS.ProcessEnv), "oda-dwg");
  assert.equal(preferredDwgEngine({ CAD_DWG_ENGINE: "n'importe quoi" } as unknown as NodeJS.ProcessEnv), null);
  const forced = await resolveCADAdapter({ filename: "plan.dxf" }, { CAD_DWG_ENGINE: "autodesk" } as unknown as NodeJS.ProcessEnv);
  assert.equal(forced.adapter?.id, "dxf-native", "une préférence DWG ne détourne pas la lecture d'un DXF");
});

test("les cinq adapters prévus existent, chacun avec sa disponibilité et son lieu de traitement", async () => {
  assert.deepEqual(CAD_ADAPTERS.map((adapter) => adapter.id), ["dxf-native", "dwg-local", "oda-dwg", "autodesk-aps", "ifc"]);
  const status = await cadEngineStatus({} as unknown as NodeJS.ProcessEnv);
  assert.equal(status.adapters.length, 5);
  const byId = new Map(status.adapters.map((adapter) => [adapter.id, adapter] as const));
  assert.equal(byId.get("dxf-native")?.available, true, "le DXF natif fonctionne toujours, sans configuration");
  assert.equal(byId.get("autodesk-aps")?.processing, "external", "le seul moteur qui envoie le fichier ailleurs est signalé");
  assert.equal(byId.get("dwg-local")?.processing, "local");
  assert.equal(byId.get("oda-dwg")?.processing, "local");
  // Depuis le ticket « IMPORT IFC BIM RÉEL », le lecteur sémantique existe et vit DANS
  // l'application : l'IFC est donc disponible partout, sans moteur à installer, et localement.
  assert.equal(byId.get("ifc")?.available, true);
  assert.equal(byId.get("ifc")?.processing, "local");
  assert.equal(byId.get("ifc")?.reason, undefined, "un adapter disponible n'a pas de raison d'indisponibilité");
  assert.ok(byId.get("ifc")?.capabilities.some((line) => /jamais un maillage/i.test(line)), "la sémantique BIM est conservée, pas triangulée");
  assert.deepEqual(status.availableFormats, ["dxf", "ifc"]);
  assert.equal(status.externalProcessing, false);
});

test("aucun code métier ne dépend d'Autodesk, d'ODA ou d'un moteur précis", () => {
  // Garde STRUCTURELLE : le jour où un module métier importe directement un fournisseur, ce test
  // échoue — plutôt qu'un verrouillage découvert des mois plus tard.
  const roots = ["src/lib/3d", "src/lib/projects", "src/lib/dat", "src/lib/architecture", "src/lib/render", "src/lib/video", "src/lib/photo-redesign", "src/components", "src/app"];
  const offenders: string[] = [];
  const walk = (directory: string) => {
    for (const entry of readdirSync(directory)) {
      const path = join(directory, entry);
      if (statSync(path).isDirectory()) { walk(path); continue; }
      if (!/\.(ts|tsx)$/.test(entry)) continue;
      const source = readFileSync(path, "utf8");
      // Seule la route d'import a le droit de nommer le registre ; personne n'a le droit de nommer
      // un fournisseur.
      for (const match of source.matchAll(/from "[^"]*(autodesk|oda-dwg|dwg-local)[^"]*"/gi)) offenders.push(`${path} -> ${match[0]}`);
    }
  };
  for (const root of roots) walk(join(process.cwd(), root));
  assert.deepEqual(offenders, [], `couplage direct à un fournisseur CAD : ${offenders.join(", ")}`);
  // Et réciproquement : le pont canonique -> ProjectPlan ne connaît aucun fournisseur.
  const bridge = readFileSync(join(process.cwd(), "src/lib/cad/canonical-to-plan.ts"), "utf8");
  assert.ok(!/autodesk|oda|libredwg|nvidia/i.test(bridge));
});
