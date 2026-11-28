// LAMELLES ET BRISE-SOLEIL : DE LA FAÇADE AU PLAN, et formats natifs. Données synthétiques.
import test from "node:test";
import assert from "node:assert/strict";
import { placeFacadeScreens, readFacadeScreens, registerFacade } from "../src/lib/architecture/facade-screens.ts";
import { openRoofOverTerraces } from "../src/lib/plan-import/terrace-works.ts";
import { nativeFormatGuidance } from "../src/lib/projects/native-format-guidance.ts";
import type { ProjectPlan } from "../src/types/index.ts";

const PT = 28.35; // points par mètre au 1/100
const yOf = (z: number) => 500 - z * PT, xOf = (u: number) => u * PT;
const text = (value: string, x: number, y: number, width = value.length * 4) => ({ text: value, x, y, width, height: 7 });
const v = (u: number, z0: number, z1: number) => ({ ax: xOf(u), ay: yOf(z0), bx: xOf(u), by: yOf(z1), colour: "#000000" });
const source = { documentId: "facade", page: 1, label: "", sha256: "c".repeat(64) };

// Une façade de 20 m (de u = 4 à u = 24), un étage de u = 5 à u = 13, un claustra de u = 6 à u = 9.
const facade = () => ({
  texts: [text("+0.00m", 900, yOf(0)), text("+4.50m", 900, yOf(4.5)), text("+8.00m", 900, yOf(8)), text("Lamelles de bois", 400, 230)],
  segments: [v(4, 0, 4.5), v(24, 0, 4.5), v(5, 0, 8), v(13, 0, 8), v(1, -3, 12),
    ...Array.from({ length: 16 }, (_, index) => v(6 + index * 0.2, 4, 7.5)),
    // Tablette qui touche le texte, puis flèche jusque dans les stries.
    { ax: 400, ay: 239, bx: 330, by: 239, colour: "#000000" }, { ax: 330, ay: 239, bx: xOf(7.5), by: yOf(6), colour: "#000000" }],
});

test("la page de façade donne le claustra (stries régulières sous la flèche), les arêtes du sol et le volume haut — pas le cadre", () => {
  const reading = readFacadeScreens(facade(), source);
  assert.equal(reading.screens.length, 1);
  const [screen] = reading.screens;
  assert.ok(Math.abs(screen!.u0 - 6) < 0.05 && Math.abs(screen!.u1 - 9) < 0.05 && Math.abs(screen!.z0 - 4) < 0.05 && Math.abs(screen!.z1 - 7.5) < 0.05);
  assert.deepEqual(reading.edges, [4, 5, 13, 24]);
  assert.deepEqual(reading.highEdges, [5, 13]);
});

test("le sens de lecture : le volume clos de l'étage doit tenir sous la silhouette haute", () => {
  const reading = { edges: [4, 5, 13, 24], highEdges: [5, 13] };
  // Plan : emprise 100..120 ; étage à gauche (101..109) : vue directe. À droite (111..119) : en miroir.
  assert.deepEqual(registerFacade(reading, [100, 120], [101, 109]), { origin: 96, mirrored: false });
  assert.deepEqual(registerFacade(reading, [100, 120], [111, 119]), { origin: 124, mirrored: true });
  assert.equal(registerFacade(reading, [100, 120], null), null, "sans étage, pas de sens de lecture");
  assert.equal(registerFacade(reading, [100, 140], [101, 109]), null, "la largeur ne se retrouve pas");
  assert.equal(registerFacade({ edges: [4, 24], highEdges: [10, 18] }, [100, 120], [106, 114]), null, "étage centré : les deux sens se valent");
});

const plan = (upperX0: number): ProjectPlan => ({
  schemaVersion: "1.0", unit: "m", doors: [], openings: [], stairs: [], detectedElements: [], confidence: 1, coordinateSystem: {},
  levels: [{ id: "rdc", name: "RDC", index: 0, elevationZ: 0, height: 4.5, role: "floor" }, { id: "etage", name: "Étage", index: 1, elevationZ: 4.5, height: 3.5, role: "floor" }],
  walls: [
    { id: "rdc-n", levelId: "rdc", start: { x: 100, y: 50 }, end: { x: 120, y: 50 }, thickness: 0.2 }, { id: "rdc-s", levelId: "rdc", start: { x: 100, y: 60 }, end: { x: 120, y: 60 }, thickness: 0.2 },
    { id: "et-n", levelId: "etage", start: { x: upperX0, y: 50 }, end: { x: upperX0 + 8, y: 50 }, thickness: 0.2 }, { id: "et-s", levelId: "etage", start: { x: upperX0, y: 60 }, end: { x: upperX0 + 8, y: 60 }, thickness: 0.2 },
  ],
  rooms: [{ id: "chambre", levelId: "etage", name: "Pièce 1", type: "unknown", polygon: [{ x: upperX0, y: 50 }, { x: upperX0 + 8, y: 50 }, { x: upperX0 + 8, y: 60 }, { x: upperX0, y: 60 }] }],
  windows: [{ id: "f", levelId: "etage", hostWallId: "et-s", position: { x: upperX0 + 4, y: 60 }, width: 1.2 }],
} as unknown as ProjectPlan);

test("le claustra est posé devant le mur extérieur que la façade montre, du bon côté selon le sens de lecture", () => {
  const reading = readFacadeScreens(facade(), source);
  const direct = placeFacadeScreens(plan(101), reading);
  assert.ok(direct.elements.length >= 10);
  // Vue directe le long de X : on regarde depuis les grands Y ; u = 6..9 → x = 102..105.
  assert.ok(direct.elements.every((element) => element.start.y > 60 && element.start.x >= 101.9 && element.end.x <= 105.1 && element.bottomZ === 4 && element.topZ === 7.5));
  assert.ok(direct.finishes.every((finish) => finish.type === "wood"));
  const mirrored = placeFacadeScreens(plan(111), reading);
  // En miroir : depuis les petits Y ; u = 6..9 → x = 118..115.
  assert.ok(mirrored.elements.length >= 10 && mirrored.elements.every((element) => element.start.y < 50 && element.start.x >= 114.9 && element.end.x <= 118.1));
  assert.deepEqual(placeFacadeScreens({ ...plan(101), windows: [] } as ProjectPlan, reading).elements, [], "étage sans menuiserie ni vide : aucun volume clos connu, rien n'est posé");
});

test("la toiture ne couvre pas une terrasse du dessous : l'espace devient un vide, son contour n'est pas un acrotère", () => {
  const rect = (x0: number, x1: number) => [{ x: x0, y: 0 }, { x: x1, y: 0 }, { x: x1, y: 6 }, { x: x0, y: 6 }];
  const result = openRoofOverTerraces({
    levels: [{ id: "etage", elevationZ: 4.5, role: "floor" }, { id: "toit", elevationZ: 8, role: "roof_terrace" }],
    rooms: [{ id: "suite", levelId: "etage", name: "Suite parentale", polygon: rect(0, 10) }, { id: "terrasse", levelId: "etage", name: "Jacuzzi", polygon: rect(10, 16) },
      { id: "toit-a", levelId: "toit", name: "Pièce 1", polygon: rect(0, 10) }, { id: "toit-b", levelId: "toit", name: "Pièce 2", polygon: rect(10, 16) }],
    walls: [{ id: "acrotere", levelId: "toit", start: { x: 0, y: 0 }, end: { x: 10, y: 0 }, thickness: 0.2 }, { id: "flottant", levelId: "toit", start: { x: 10, y: 0 }, end: { x: 16, y: 0 }, thickness: 0.2 }, { id: "etage-mur", levelId: "etage", start: { x: 10, y: 0 }, end: { x: 16, y: 0 }, thickness: 0.2 }],
  });
  assert.deepEqual(result.rooms.filter((room) => room.levelId === "toit").map((room) => room.name), ["Pièce 1", "Vide sur terrasse"]);
  assert.deepEqual(result.walls.map((wall) => wall.id), ["acrotere", "etage-mur"]);
});

test("un fichier natif reçoit l'export à faire ; un format lu n'en reçoit pas", () => {
  assert.match(nativeFormatGuidance("Villa.pln")!.message, /ArchiCAD.*IFC/);
  assert.match(nativeFormatGuidance("tour.RVT")!.message, /Revit.*IFC/);
  assert.match(nativeFormatGuidance("meuble.blend")!.message, /Blender.*(IFC|GLB)/);
  assert.match(nativeFormatGuidance("maison.skp")!.message, /SketchUp/);
  for (const read of ["plan.pdf", "plan.dwg", "maquette.ifc", "plan.dxf", "photo.png"]) assert.equal(nativeFormatGuidance(read), null);
});
