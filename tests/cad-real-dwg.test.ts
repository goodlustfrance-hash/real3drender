// RECETTE SUR LE VRAI DWG D'UN CLIENT (ticket « DWG FIDÈLE ») — lancée seulement quand
// REAL3D_REAL_DWG désigne le fichier (DWG, converti par le moteur local, ou DXF déjà converti).
// Le fichier d'un client n'entre jamais dans le dépôt : ce test le lit là où il est.
//
//   REAL3D_REAL_DWG=/chemin/VILLA.dwg DWG_LOCAL_CONVERTER=/chemin/dwg2dxf node --experimental-strip-types --test tests/cad-real-dwg.test.ts
//
// Il ne compte pas des murs : il vérifie que la planche est lue comme un bâtiment — les vrais plans
// de niveau et eux seuls, empilés au bon endroit (les repères de coupe se superposent d'un niveau à
// l'autre), sans le jardin ni les toitures vues, et jugés fidèles à leur dessin.
import assert from "node:assert/strict";
import test from "node:test";
import { existsSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import { readDxfDocument } from "../src/lib/cad/adapters/dxf-native.ts";
import { dwgLocalAdapter } from "../src/lib/cad/adapters/dwg-local.ts";
import { buildingFromCadDocument, decideRegions } from "../src/lib/cad/cad-building.ts";
import { plainCadText } from "../src/lib/cad/cad-views.ts";

const file = process.env.REAL3D_REAL_DWG;
const skip = !file || !existsSync(file) ? "REAL3D_REAL_DWG non fourni : recette sur fichier réel non lancée" : false;

test("vrai DWG multi-niveaux : les plans de niveau, et eux seuls, deviennent un bâtiment fidèle à son dessin", { skip }, async () => {
  const bytes = readFileSync(file as string);
  const document = (file as string).toLowerCase().endsWith(".dxf")
    ? readDxfDocument(bytes.toString("utf8"), basename(file as string))
    : await dwgLocalAdapter.read({ bytes: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, filename: basename(file as string) });

  const decision = decideRegions(document);
  assert.equal(decision.confident, true, decision.ambiguities.join(" / "));
  // Seuls des plans de niveau deviennent des niveaux : façade, coupe, détail, plan de masse jamais.
  for (const proposal of decision.proposals.filter((entry) => entry.decision === "level")) assert.equal(proposal.role, "floor_plan", proposal.name);
  const levelsRead = decision.chosen.map((entry) => entry.level);
  assert.ok(levelsRead.includes(0), "un rez-de-chaussée");
  assert.ok(levelsRead.length >= 2, `plusieurs niveaux retenus : ${levelsRead.join(", ")}`);

  const { plan } = buildingFromCadDocument(document, { filename: basename(file as string), mimeType: "application/acad" });
  const levels = [...plan.levels].sort((first, second) => first.elevationZ - second.elevationZ);
  assert.equal(levels.find((level) => level.name === "RDC")?.elevationZ, 0, "le rez-de-chaussée est au sol");
  assert.ok(levels.filter((level) => level.elevationZ < 0).every((level) => /sous-sol/i.test(level.name)), "seuls les sous-sols sont sous le terrain");

  // Empilés au bon endroit : un repère de coupe (texte d'une lettre, même hauteur sur chaque plan)
  // tombe à la même abscisse sur tous les niveaux qui le portent.
  const markers = levels.map((level) => {
    const drawing = plan.sourceDrawings?.find((entry) => entry.levelId === level.id);
    return (drawing?.labels ?? []).filter((label) => /^[A-Z]$/.test(plainCadText(label.text)) && label.height >= 0.3);
  });
  const letters = new Set(markers.flat().map((label) => plainCadText(label.text)));
  for (const letter of letters) {
    const xs = markers.map((list) => list.filter((label) => plainCadText(label.text) === letter).map((label) => label.position.x)).filter((list) => list.length > 0).map((list) => Math.min(...list));
    if (xs.length < 2) continue;
    assert.ok(Math.max(...xs) - Math.min(...xs) < 0.15, `repère ${letter} décalé de ${(Math.max(...xs) - Math.min(...xs)).toFixed(2)} m d'un niveau à l'autre`);
  }

  // Les étages ne sont pas les toitures vues d'en haut : leur emprise reste bien plus petite que
  // celle du rez-de-chaussée quand le dessin le dit.
  const extent = (levelId: string) => {
    const walls = plan.walls.filter((wall) => wall.levelId === levelId);
    const xs = walls.flatMap((wall) => [wall.start.x, wall.end.x]), ys = walls.flatMap((wall) => [wall.start.y, wall.end.y]);
    return (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys));
  };
  const ground = levels.find((level) => level.elevationZ === 0)!;
  for (const upper of levels.filter((level) => level.elevationZ > 0)) assert.ok(extent(upper.id) < extent(ground.id) * 0.9, `${upper.name} couvre ${Math.round((extent(upper.id) / extent(ground.id)) * 100)} % de l'emprise du rez-de-chaussée`);

  // Et le juge : chaque niveau posé sur ses traits coupés, d'un seul tenant — donc un bâtiment que
  // le Studio présente comme fidèle, pas comme « ne correspondant pas au dossier ».
  assert.equal(plan.sourceFidelity?.status, "faithful", plan.sourceFidelity?.reasons.join(" / "));
  const { reconstructBuilding } = await import("../src/lib/building/reconstruct.ts");
  const built = reconstructBuilding(plan);
  assert.equal(built.reliability?.trustworthy, true, (built.reliability?.findings ?? []).map((finding) => `${finding.severity}:${finding.code}`).join(", "));
});
