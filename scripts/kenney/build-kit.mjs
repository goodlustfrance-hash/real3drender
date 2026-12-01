// CUISINE, SALLE DE BAIN, ÉLECTROMÉNAGER : le « Furniture Kit » de Kenney (www.kenney.nl), licence
// Creative Commons Zero (CC0) — usage personnel et commercial libre, sans attribution.
//
// Le kit est distribué en OBJ + MTL, à une échelle de jeu (1 unité = 20 cm) et posé sur un coin.
// Ce script le télécharge, convertit chaque modèle retenu en GLB MÉTRIQUE, recentré et posé au sol,
// avec ses couleurs de matière, dessine une vignette à partir de la géométrie réelle, et génère le
// catalogue (src/lib/3d/kenney-catalog.ts).  Usage : node scripts/kenney/build-kit.mjs
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = new URL('../../', import.meta.url).pathname, OUT = join(ROOT, 'public/models/kenney-kit');
const SOURCE = 'https://opengameart.org/sites/default/files/kenney_furniturePack.zip';
// L'ÉCHELLE. Le kit est dessiné à 1 unité = 20 cm (une porte y mesure 2,02 m, un lit double
// 1,91 × 2,25 m). Mais ses appareils sont volontairement trapus : à cette échelle un lave-linge
// ferait 78 cm de large et une baignoire 2,38 m. Cuisine, salle de bain et électroménager sont donc
// ramenés à des emprises réelles (× 0,155 en plan, × 0,19 en hauteur) : lave-linge 60 × 60 × 89 cm,
// meuble bas 67 × 70 × 86 cm, baignoire 1,84 m. Le reste garde l'échelle du kit.
const UNIFORM = [.2, .2], COMPACT = [.155, .19], KEEP_UNIFORM = new Set(['televisionModern', 'speaker', 'radio']);
const scaleOf = (file, category) => (['salle de bain', 'electromenager', 'cuisine'].includes(category) && !KEEP_UNIFORM.has(file) ? COMPACT : UNIFORM);
// [fichier du kit, nom affiché, catégorie, pose murale éventuelle (hauteur du bas, m)]
const MODELS = [
  ['toilet', 'WC', 'salle de bain'], ['bathtub', 'Baignoire', 'salle de bain'], ['shower', 'Cabine de douche', 'salle de bain'], ['bathroomSink', 'Lavabo sur meuble', 'salle de bain'],
  ['bathroomCabinet', 'Armoire de salle de bain', 'salle de bain', 1.3], ['bathroomMirror', 'Miroir de salle de bain', 'salle de bain', 1.2],
  ['washer', 'Lave-linge', 'electromenager'], ['dryer', 'Sèche-linge', 'electromenager'], ['washerDryerStacked', 'Colonne lave-linge et sèche-linge', 'electromenager'],
  ['kitchenFridge', 'Réfrigérateur', 'electromenager'], ['kitchenFridgeBuiltIn', 'Réfrigérateur encastré', 'electromenager'], ['kitchenFridgeSmall', 'Petit réfrigérateur', 'electromenager'],
  ['kitchenStove', 'Cuisinière à gaz', 'electromenager'], ['kitchenStoveElectric', 'Cuisinière électrique', 'electromenager'], ['kitchenMicrowave', 'Four micro-ondes', 'electromenager'],
  ['kitchenCoffeeMachine', 'Machine à café', 'electromenager'], ['kitchenBlender', 'Blender', 'electromenager'],
  ['kitchenCabinet', 'Meuble bas de cuisine', 'cuisine'], ['kitchenCabinetDrawer', 'Meuble bas à tiroirs', 'cuisine'], ['kitchenCabinetCornerInner', 'Meuble bas d’angle', 'cuisine'],
  ['kitchenCabinetCornerRound', 'Meuble bas d’angle arrondi', 'cuisine'], ['kitchenSink', 'Meuble évier', 'cuisine'], ['kitchenBar', 'Bar de cuisine', 'cuisine'], ['kitchenBarEnd', 'Bout de bar', 'cuisine'],
  ['kitchenCabinetUpper', 'Meuble haut de cuisine', 'cuisine', 1.45], ['kitchenCabinetUpperDouble', 'Meuble haut double', 'cuisine', 1.45], ['kitchenCabinetUpperCorner', 'Meuble haut d’angle', 'cuisine', 1.45], ['kitchenCabinetUpperLow', 'Meuble haut bas', 'cuisine', 1.6],
  ['televisionModern', 'Téléviseur écran plat', 'electromenager'], ['computerScreen', 'Écran d’ordinateur', 'bureau'], ['laptop', 'Ordinateur portable', 'bureau'], ['speaker', 'Enceinte colonne', 'electromenager'], ['radio', 'Poste radio', 'electromenager'],
  ['lampRoundFloor', 'Lampadaire rond', 'decoration'], ['lampSquareFloor', 'Lampadaire carré', 'decoration'], ['lampRoundTable', 'Lampe à poser', 'decoration'],
  ['trashcan', 'Poubelle', 'decoration'], ['coatRackStanding', 'Portemanteau sur pied', 'rangement'], ['rugRectangle', 'Tapis rectangulaire', 'decoration'], ['rugRound', 'Tapis rond', 'decoration'],
  ['bedBunk', 'Lits superposés', 'couchage'], ['bedSingle', 'Lit simple', 'couchage'], ['bedDouble', 'Lit double', 'couchage'], ['deskCorner', 'Bureau d’angle', 'bureau'], ['chairDesk', 'Chaise de bureau', 'assise'],
  ['loungeSofaCorner', 'Canapé d’angle', 'assise'], ['loungeSofaLong', 'Canapé long', 'assise'], ['loungeChairRelax', 'Fauteuil relax', 'assise'], ['stoolBar', 'Tabouret de bar', 'assise'],
  ['tableGlass', 'Table en verre', 'table'], ['tableCoffeeGlass', 'Table basse en verre', 'table'], ['tableRound', 'Table ronde', 'table'], ['cabinetTelevision', 'Meuble TV', 'rangement'], ['bookcaseClosedDoors', 'Bibliothèque à portes', 'rangement'], ['pottedPlant', 'Plante en pot', 'plante'],
];

const dir = mkdtempSync(join(tmpdir(), 'kenney-'));
execFileSync('curl', ['-sS', '--fail', '-L', '-m', '300', '-o', join(dir, 'kit.zip'), SOURCE]);
execFileSync('unzip', ['-q', '-o', join(dir, 'kit.zip'), '-d', join(dir, 'kit')]);
const models = join(dir, 'kit', 'Models');
mkdirSync(OUT, { recursive: true });

function convert(name, [planScale, heightScale]) {
  const SCALE = [planScale, heightScale, planScale];
  const colours = new Map();
  let current = null;
  for (const line of readFileSync(join(models, `${name}.mtl`), 'utf8').split(/\r?\n/)) {
    const parts = line.trim().split(/\s+/);
    if (parts[0] === 'newmtl') current = parts[1];
    else if (parts[0] === 'Kd' && current) colours.set(current, parts.slice(1, 4).map(Number));
  }
  const vertices = [], normals = [], groups = new Map();
  let material = 'default';
  for (const line of readFileSync(join(models, `${name}.obj`), 'utf8').split(/\r?\n/)) {
    const parts = line.trim().split(/\s+/);
    if (parts[0] === 'v') vertices.push(parts.slice(1, 4).map(Number));
    else if (parts[0] === 'vn') normals.push(parts.slice(1, 4).map(Number));
    else if (parts[0] === 'usemtl') material = parts[1];
    else if (parts[0] === 'f') {
      const corners = parts.slice(1).map((token) => { const [v, , vn] = token.split('/'); return { v: Number(v) - 1, n: vn ? Number(vn) - 1 : -1 }; });
      const list = groups.get(material) ?? groups.set(material, []).get(material);
      for (let index = 1; index + 1 < corners.length; index += 1) list.push([corners[0], corners[index], corners[index + 1]]);
    }
  }
  // Mètres, recentré en X/Z, posé au sol.
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const v of vertices) for (let axis = 0; axis < 3; axis += 1) { min[axis] = Math.min(min[axis], v[axis] * SCALE[axis]); max[axis] = Math.max(max[axis], v[axis] * SCALE[axis]); }
  const shift = [-(min[0] + max[0]) / 2, -min[1], -(min[2] + max[2]) / 2];
  const point = (index) => vertices[index].map((value, axis) => value * SCALE[axis] + shift[axis]);
  const primitives = [], chunks = [], accessors = [], views = [], materials = [], triangles = [];
  let offset = 0;
  for (const [key, faces] of groups) {
    const positions = new Float32Array(faces.length * 9), normalData = new Float32Array(faces.length * 9), colour = colours.get(key) ?? [.8, .8, .8];
    faces.forEach((face, index) => {
      const [a, b, c] = face.map((corner) => point(corner.v));
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const flat = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], length = Math.hypot(...flat) || 1;
      [a, b, c].forEach((p, corner) => { positions.set(p, index * 9 + corner * 3); const n = face[corner].n >= 0 ? normals[face[corner].n] : flat.map((value) => value / length); normalData.set(n, index * 9 + corner * 3); });
      triangles.push({ points: [a, b, c], colour, normal: flat.map((value) => value / length) });
    });
    const pmin = [Infinity, Infinity, Infinity], pmax = [-Infinity, -Infinity, -Infinity];
    for (let index = 0; index < positions.length; index += 1) { pmin[index % 3] = Math.min(pmin[index % 3], positions[index]); pmax[index % 3] = Math.max(pmax[index % 3], positions[index]); }
    for (const [data, extra] of [[positions, { min: pmin, max: pmax }], [normalData, {}]]) {
      const bytes = Buffer.from(data.buffer);
      views.push({ buffer: 0, byteOffset: offset, byteLength: bytes.length, target: 34962 }); accessors.push({ bufferView: views.length - 1, componentType: 5126, count: data.length / 3, type: 'VEC3', ...extra });
      chunks.push(bytes); offset += bytes.length;
    }
    // Les matières « glass » du kit sont rendues translucides.
    const glass = /glass/i.test(key);
    materials.push({ name: key, pbrMetallicRoughness: { baseColorFactor: [...colour, glass ? .45 : 1], metallicFactor: /metal/i.test(key) ? .6 : 0, roughnessFactor: /metal|glass/i.test(key) ? .35 : .8 }, ...(glass ? { alphaMode: 'BLEND' } : {}), doubleSided: true });
    primitives.push({ attributes: { POSITION: accessors.length - 2, NORMAL: accessors.length - 1 }, material: materials.length - 1 });
  }
  const binary = Buffer.concat(chunks);
  const gltf = { asset: { version: '2.0', generator: 'Real3DRender — conversion du Furniture Kit de Kenney (CC0)' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name, mesh: 0 }], meshes: [{ name, primitives }], materials, accessors, bufferViews: views, buffers: [{ byteLength: binary.length }] };
  const json = Buffer.from(JSON.stringify(gltf)), jsonPad = Buffer.alloc((4 - json.length % 4) % 4, 32), binPad = Buffer.alloc((4 - binary.length % 4) % 4);
  const header = Buffer.alloc(12), jsonHead = Buffer.alloc(8), binHead = Buffer.alloc(8);
  header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(12 + 8 + json.length + jsonPad.length + 8 + binary.length + binPad.length, 8);
  jsonHead.writeUInt32LE(json.length + jsonPad.length, 0); jsonHead.writeUInt32LE(0x4e4f534a, 4); binHead.writeUInt32LE(binary.length + binPad.length, 0); binHead.writeUInt32LE(0x004e4942, 4);
  writeFileSync(join(OUT, `${name}.glb`), Buffer.concat([header, jsonHead, json, jsonPad, binHead, binary, binPad]));
  // Vignette : les triangles réels, vus en perspective cavalière, peints du fond vers l'avant.
  const project = ([x, y, z]) => [(x - z) * .866, (x + z) * .42 - y], light = [.45, .8, .4];
  // Seules les faces tournées vers l'observateur (placé en +x, +y, +z) sont peintes.
  const facing = triangles.filter((triangle) => triangle.normal[0] + triangle.normal[1] * .8 + triangle.normal[2] > .02);
  const drawn = (facing.length > triangles.length * .25 ? facing : triangles).map((triangle) => ({ ...triangle, depth: triangle.points.reduce((sum, p) => sum + p[0] + p[2] + p[1] * .6, 0) / 3, flat: triangle.points.map(project) })).sort((a, b) => a.depth - b.depth);
  const xs = drawn.flatMap((t) => t.flat.map((p) => p[0])), ys = drawn.flatMap((t) => t.flat.map((p) => p[1]));
  const scale = Math.min(200 / (Math.max(...xs) - Math.min(...xs) || 1), 200 / (Math.max(...ys) - Math.min(...ys) || 1)), ox = 128 - ((Math.max(...xs) + Math.min(...xs)) / 2) * scale, oy = 128 - ((Math.max(...ys) + Math.min(...ys)) / 2) * scale;
  const paths = drawn.map((t) => { const shade = .55 + .45 * Math.abs(t.normal[0] * light[0] + t.normal[1] * light[1] + t.normal[2] * light[2]); const c = t.colour.map((value) => Math.round(Math.min(1, value * shade) * 255)); return `<path d="M${t.flat.map((p) => `${(p[0] * scale + ox).toFixed(1)} ${(p[1] * scale + oy).toFixed(1)}`).join('L')}Z" fill="rgb(${c.join(',')})"/>`; }).join('');
  writeFileSync(join(OUT, `${name}.svg`), `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256"><rect width="256" height="256" rx="16" fill="#f1f0ea"/>${paths}</svg>`);
  return { width: max[0] - min[0], height: max[1] - min[1], depth: max[2] - min[2] };
}

const refs = [];
for (const [file, name, category, mountHeight] of MODELS) {
  if (!existsSync(join(models, `${file}.obj`))) { console.log('absent du kit :', file); continue; }
  const size = convert(file, scaleOf(file, category));
  refs.push({ id: `asset-kenney-${file.toLowerCase()}`, kind: 'gltf', format: 'glb', name, modelRef: `/models/kenney-kit/${file}.glb`, thumbnailRef: `/models/kenney-kit/${file}.svg`, category,
    nominalDimensions: { width: +size.width.toFixed(2), depth: +size.depth.toFixed(2), height: +size.height.toFixed(2) }, ...(mountHeight ? { mount: 'wall', mountHeight } : {}), manufacturer: 'Kenney (CC0)', metadata: { unit: 'm', origine: 'kenney-furniture-kit-cc0', style: 'stylisé' } });
  console.log('ok', file, `${size.width.toFixed(2)} × ${size.depth.toFixed(2)} × ${size.height.toFixed(2)} m`);
}
writeFileSync(join(OUT, 'LICENSE.txt'), 'Furniture Kit, créé et distribué par Kenney (www.kenney.nl). Licence Creative Commons Zero (CC0) : usage personnel, éducatif et commercial libre.\nSource : https://opengameart.org/content/furniture-kit — converti en GLB métrique par scripts/kenney/build-kit.mjs (recentré, posé au sol ; cuisine, salle de bain et électroménager ramenés à des emprises réelles).\n');
writeFileSync(join(ROOT, 'src/lib/3d/kenney-catalog.ts'), '// Generated by scripts/kenney/build-kit.mjs — Furniture Kit de Kenney (CC0), converti en GLB métrique.\nimport type { FurnitureAssetRef } from "./types.ts";\nexport const kenneyCatalog: FurnitureAssetRef[] = ' + JSON.stringify(refs, null, 2) + ';\n');
console.log(`${refs.length} modèles convertis.`);
