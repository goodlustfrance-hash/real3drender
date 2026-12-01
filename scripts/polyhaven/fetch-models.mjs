// ENRICHIR LE CATALOGUE AVEC DES MODÈLES CC0 DE POLY HAVEN (domaine public, usage commercial libre).
//
// Pour chaque modèle de la liste : téléchargement du glTF 1K, de son .bin et de ses textures ; les
// textures sont ramenées à 512 px (un meuble dans une pièce n'en demande pas plus, et le dépôt reste
// léger) ; la boîte englobante RÉELLE est calculée sur la géométrie, transformations des nœuds
// comprises ; un modèle dont l'origine n'est pas au sol et au centre est écarté plutôt que posé de
// travers. Le catalogue (src/lib/3d/polyhaven-catalog.ts) est généré à partir de ce qui a réellement
// été vérifié sur disque.  Usage : node scripts/polyhaven/fetch-models.mjs
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import sharp from 'sharp';

const ROOT = new URL('../../', import.meta.url).pathname;
// [identifiant Poly Haven, nom affiché, catégorie, pose]
// Écartés après vérification (dimensions réelles invraisemblables, origine hors du sol ou décentrée) :
// WoodenChair_01, chinese_commode, vintage_microwave, WoodenTable_02, Rockingchair_01,
// painted_wooden_shelves, steel_frame_shelves_01, exterior_aircon_unit, wine_bottles_01.
const MODELS = [
  ['GreenChair_01', 'Fauteuil vert rétro', 'assise'],
  ['chinese_armchair', 'Fauteuil asiatique', 'assise'], ['chinese_sofa', 'Canapé asiatique en bois', 'assise'], ['chinese_stool', 'Tabouret asiatique', 'assise'],
  ['gallinera_chair', 'Chaise cannée', 'assise'], ['metal_stool_01', 'Tabouret métal', 'assise'], ['metal_stool_02', 'Tabouret d’atelier', 'assise'],
  ['painted_wooden_chair_01', 'Chaise en bois peint', 'assise'], ['painted_wooden_chair_02', 'Chaise paysanne', 'assise'], ['painted_wooden_sofa', 'Banquette en bois peint', 'assise'],
  ['painted_wooden_stool', 'Tabouret en bois peint', 'assise'], ['plastic_monobloc_chair_01', 'Chaise de jardin monobloc', 'exterieur'], ['sofa_02', 'Canapé 2 places tissu', 'assise'],
  ['sofa_03', 'Canapé 3 places tissu', 'assise'], ['wooden_stool_01', 'Tabouret bas en bois', 'assise'], ['BarberShopChair_01', 'Fauteuil de barbier', 'assise'],
  ['vintage_day_bed', 'Lit de repos', 'couchage'], ['GothicBed_01', 'Lit double à baldaquin', 'couchage'],
  ['WoodenTable_01', 'Table en bois rustique', 'table'], ['WoodenTable_03', 'Table en bois massif', 'table'],
  ['dining_table', 'Table à manger', 'table'], ['gallinera_table', 'Table ronde cannée', 'table'], ['round_wooden_table_01', 'Table ronde en bois', 'table'],
  ['round_wooden_table_02', 'Guéridon en bois', 'table'], ['small_wooden_table_01', 'Petite table en bois', 'table'], ['painted_wooden_table', 'Table en bois peint', 'table'],
  ['painted_wooden_nightstand', 'Chevet en bois peint', 'rangement'], ['ClassicConsole_01', 'Console classique', 'table'], ['chinese_console_table', 'Console asiatique', 'table'],
  ['chinese_tea_table', 'Table à thé', 'table'], ['gothic_coffee_table', 'Table basse sculptée', 'table'], ['industrial_coffee_table', 'Table basse industrielle', 'table'],
  ['side_table_tall_01', 'Sellette haute', 'table'], ['metal_office_desk', 'Bureau métallique', 'bureau'], ['wooden_picnic_table', 'Table de pique-nique', 'exterieur'],
  ['GothicCabinet_01', 'Armoire sculptée', 'rangement'], ['GothicCommode_01', 'Commode sculptée', 'rangement'], ['chinese_cabinet', 'Armoire asiatique', 'rangement'], ['painted_wooden_cabinet', 'Buffet en bois peint', 'rangement'], ['painted_wooden_cabinet_02', 'Armoire en bois peint', 'rangement'], ['steel_frame_shelves_03', 'Rayonnage métallique', 'rangement'],
  ['wooden_bookshelf_worn', 'Bibliothèque ancienne', 'rangement'], ['wooden_display_shelves_01', 'Étagère de présentation', 'rangement'], ['vintage_wooden_drawer_01', 'Meuble à tiroirs ancien', 'rangement'],
  ['drawer_cabinet', 'Meuble à tiroirs', 'rangement'], ['modern_wooden_cabinet', 'Buffet moderne en bois', 'rangement'], ['chinese_screen_panels', 'Paravent', 'decoration'],
  ['Television_01', 'Téléviseur', 'decoration'], ['television_02', 'Téléviseur rétro', 'decoration'],
  ['classic_laptop', 'Ordinateur portable', 'bureau'], ['CoffeeCart_01', 'Chariot à café', 'cuisine'], ['CashRegister_01', 'Caisse enregistreuse', 'bureau'],
  ['vintage_grandfather_clock_01', 'Horloge comtoise', 'decoration'], ['scandinavian_masonry_heater', 'Poêle de masse', 'decoration'],
  ['street_lamp_01', 'Lampadaire de rue', 'exterieur'], ['ceramic_vase_02', 'Vase en céramique bleu', 'decoration'], ['ceramic_vase_03', 'Vase en céramique blanc', 'decoration'],
  ['brass_vase_01', 'Vase en laiton', 'decoration'], ['antique_ceramic_vase_01', 'Vase ancien', 'decoration'], ['planter_box_02', 'Jardinière garnie', 'plante'],
  ['planter_box_03', 'Grande jardinière', 'plante'], ['tea_set_01', 'Service à thé', 'decoration'], ['industrial_pipe_lamp', 'Lampe industrielle', 'decoration'],
];
const curl = (url, out) => execFileSync('curl', ['-sS', '--fail', '-m', '120', '-o', out, url], { stdio: ['ignore', 'ignore', 'pipe'] });
const json = (url) => JSON.parse(execFileSync('curl', ['-sS', '--fail', '-m', '60', url], { maxBuffer: 1 << 26 }).toString());
const slugOf = (id) => `ph-${id.toLowerCase().replace(/_/g, '-')}`;

// Boîte englobante d'un glTF : min/max de chaque accessor POSITION, portés par la matrice de leur nœud.
function bounds(gltf) {
  const mul = (a, b) => { const o = new Array(16).fill(0); for (let c = 0; c < 4; c += 1) for (let r = 0; r < 4; r += 1) for (let k = 0; k < 4; k += 1) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
  const local = (node) => {
    if (node.matrix) return node.matrix;
    const [x, y, z, w] = node.rotation ?? [0, 0, 0, 1], [sx, sy, sz] = node.scale ?? [1, 1, 1], [tx, ty, tz] = node.translation ?? [0, 0, 0];
    return [(1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0, 2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0, 2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0, tx, ty, tz, 1];
  };
  const box = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  const visit = (index, parent) => {
    const node = gltf.nodes[index], world = mul(parent, local(node));
    if (node.mesh !== undefined) for (const primitive of gltf.meshes[node.mesh].primitives) {
      const accessor = gltf.accessors[primitive.attributes.POSITION];
      if (!accessor?.min || !accessor?.max) continue;
      for (const x of [accessor.min[0], accessor.max[0]]) for (const y of [accessor.min[1], accessor.max[1]]) for (const z of [accessor.min[2], accessor.max[2]]) {
        const p = [world[0] * x + world[4] * y + world[8] * z + world[12], world[1] * x + world[5] * y + world[9] * z + world[13], world[2] * x + world[6] * y + world[10] * z + world[14]];
        for (let axis = 0; axis < 3; axis += 1) { box.min[axis] = Math.min(box.min[axis], p[axis]); box.max[axis] = Math.max(box.max[axis], p[axis]); }
      }
    }
    for (const child of node.children ?? []) visit(child, world);
  };
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  for (const root of gltf.scenes[gltf.scene ?? 0].nodes) visit(root, identity);
  return box;
}

const kept = [], skipped = [];
for (const [id, name, category] of MODELS) {
  const slug = slugOf(id), dir = join(ROOT, 'public/models', slug), thumb = join(ROOT, 'public/assets/thumbnails', `${slug}.png`);
  try {
    if (!existsSync(join(dir, 'model.gltf'))) {
      const files = json(`https://api.polyhaven.com/files/${id}`).gltf['1k'].gltf;
      const total = files.size + Object.values(files.include).reduce((sum, file) => sum + file.size, 0);
      if (total > 14e6) throw new Error(`trop lourd (${Math.round(total / 1e6)} Mo)`);
      mkdirSync(dir, { recursive: true });
      curl(files.url, join(dir, 'model.gltf'));
      for (const [path, file] of Object.entries(files.include)) {
        const out = join(dir, path); mkdirSync(dirname(out), { recursive: true }); curl(file.url, out);
        if (/\.(jpe?g|png)$/i.test(path)) { const small = await sharp(out).resize(512, 512, { fit: 'inside' })[/\.png$/i.test(path) ? 'png' : 'jpeg'](/\.png$/i.test(path) ? {} : { quality: 78 }).toBuffer(); writeFileSync(out, small); }
      }
    }
    const gltf = JSON.parse(readFileSync(join(dir, 'model.gltf'), 'utf8'));
    for (const file of [...(gltf.buffers ?? []), ...(gltf.images ?? [])]) if (file.uri && !existsSync(join(dir, decodeURIComponent(file.uri)))) throw new Error(`fichier manquant : ${file.uri}`);
    const box = bounds(gltf), width = box.max[0] - box.min[0], height = box.max[1] - box.min[1], depth = box.max[2] - box.min[2];
    if (![width, height, depth].every((value) => Number.isFinite(value) && value > .02 && value < 6)) throw new Error(`dimensions invraisemblables ${width.toFixed(2)} × ${height.toFixed(2)} × ${depth.toFixed(2)}`);
    if (Math.abs(box.min[1]) > .06) throw new Error(`origine hors du sol (${box.min[1].toFixed(2)} m)`);
    if (Math.abs((box.min[0] + box.max[0]) / 2) > Math.max(.15, width * .2) || Math.abs((box.min[2] + box.max[2]) / 2) > Math.max(.15, depth * .2)) throw new Error('origine décentrée');
    if (!existsSync(thumb)) { curl(`https://cdn.polyhaven.com/asset_img/thumbs/${id}.png?height=256`, thumb); writeFileSync(thumb, await sharp(thumb).resize(256, 256, { fit: 'contain', background: '#f1f0ea' }).flatten({ background: '#f1f0ea' }).png({ compressionLevel: 9 }).toBuffer()); }
    kept.push({ id, slug, name, category, width, height, depth });
    console.log('ok   ', id, `${width.toFixed(2)} × ${depth.toFixed(2)} × ${height.toFixed(2)} m`);
  } catch (error) {
    skipped.push([id, String(error.message ?? error).slice(0, 90)]); rmSync(dir, { recursive: true, force: true });
    console.log('écarté', id, '—', String(error.message ?? error).slice(0, 90));
  }
}
const refs = kept.map((model) => ({ id: `asset-${model.slug}`, kind: 'gltf', format: 'gltf', name: model.name, modelRef: `/models/${model.slug}/model.gltf`, thumbnailRef: `/assets/thumbnails/${model.slug}.png`, category: model.category,
  nominalDimensions: { width: +model.width.toFixed(2), depth: +model.depth.toFixed(2), height: +model.height.toFixed(2) }, manufacturer: 'Poly Haven (CC0)', metadata: { unit: 'm', origine: 'polyhaven-cc0', source: `https://polyhaven.com/a/${model.id}` } }));
writeFileSync(join(ROOT, 'src/lib/3d/polyhaven-catalog.ts'), '// Generated by scripts/polyhaven/fetch-models.mjs — modèles CC0 de Poly Haven vérifiés sur disque.\nimport type { FurnitureAssetRef } from "./types.ts";\nexport const polyhavenCatalog: FurnitureAssetRef[] = ' + JSON.stringify(refs, null, 2) + ';\n');
console.log(`${kept.length} modèles au catalogue, ${skipped.length} écartés.`);
