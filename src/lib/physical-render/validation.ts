import sharp from 'sharp';

export const MAX_SCENE_BYTES = 32 * 1024 ** 2;
export const SKY_HEADER = '#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 256 +X 512\n';
export type PhysicalSettings = { aspect: number; exposure: number; background: number[]; environmentIntensity: number; longEdge: 1600 | 2048 };
export function validateSettings(value: unknown): PhysicalSettings {
  const s = value as Partial<PhysicalSettings> | null;
  if (!s || !Number.isFinite(s.aspect) || s.aspect! < .4 || s.aspect! > 4 || !Number.isFinite(s.exposure) || s.exposure! < .1 || s.exposure! > 4 || ![1600, 2048].includes(s.longEdge!) || !Number.isFinite(s.environmentIntensity) || s.environmentIntensity! < 0 || s.environmentIntensity! > 4 || !Array.isArray(s.background) || s.background.length !== 3 || s.background.some(n => !Number.isFinite(n) || n < 0 || n > 4)) throw Error('Réglages du rendu invalides.');
  if (s.longEdge! ** 2 * Math.min(s.aspect!, 1 / s.aspect!) > 3_000_000) throw Error('Ce cadrage dépasse le budget mémoire en 2 048 px. Choisissez 1 600 px avant de lancer le calcul.');
  return { aspect: s.aspect!, exposure: s.exposure!, background: s.background, environmentIntensity: s.environmentIntensity!, longEdge: s.longEdge! };
}
export function validateSky(bytes: Buffer) {
  if (bytes.length !== Buffer.byteLength(SKY_HEADER) + 512 * 256 * 4 || bytes.subarray(0, Buffer.byteLength(SKY_HEADER)).toString() !== SKY_HEADER) throw Error('Ciel du rendu invalide.');
  for (let i = Buffer.byteLength(SKY_HEADER) + 3; i < bytes.length; i += 4) if (bytes[i] > 144) throw Error('Intensité de ciel invalide.');
}
/** Accept only embedded, static geometry. Never let the renderer open a user-supplied URI. */
export async function validateScene(bytes: Buffer) {
  if (bytes.length < 28 || bytes.length > MAX_SCENE_BYTES || bytes.readUInt32LE(0) !== 0x46546c67 || bytes.readUInt32LE(4) !== 2 || bytes.readUInt32LE(8) !== bytes.length || bytes.readUInt32LE(16) !== 0x4e4f534a) throw Error('Scène GLB invalide ou trop volumineuse.');
  const jsonLength = bytes.readUInt32LE(12), binaryOffset = 20 + jsonLength;
  if (jsonLength > 4 * 1024 ** 2 || binaryOffset + 8 > bytes.length || bytes.readUInt32LE(binaryOffset + 4) !== 0x004e4942 || binaryOffset + 8 + bytes.readUInt32LE(binaryOffset) !== bytes.length) throw Error('Structure GLB invalide.');
  const json = JSON.parse(bytes.subarray(20, binaryOffset).toString());
  const allowed = new Set(['KHR_lights_punctual','KHR_texture_transform','KHR_materials_transmission','KHR_materials_ior','KHR_materials_volume','KHR_materials_clearcoat','KHR_materials_sheen','KHR_materials_specular','KHR_materials_emissive_strength','KHR_materials_iridescence','KHR_materials_dispersion']);
  if ([...(json.extensionsUsed ?? []), ...(json.extensionsRequired ?? [])].some(e => !allowed.has(e)) || json.animations?.length || json.skins?.length) throw Error('Cette scène utilise une extension non prise en charge.');
  function inspect(value: unknown, depth = 0) {
    if (depth > 40) throw Error('Scène trop complexe.');
    if (value && typeof value === 'object') for (const [key, child] of Object.entries(value)) {
      if (['uri', 'url', 'extras', '__proto__', 'sparse'].includes(key)) throw Error('La scène doit contenir uniquement ses géométries et textures intégrées.');
      if (key === 'extensions' && child && typeof child === 'object' && Object.keys(child).some(e => !allowed.has(e))) throw Error('Extension de scène invalide.');
      inspect(child, depth + 1);
    }
    if (typeof value === 'number' && (!Number.isFinite(value) || Math.abs(value) > 1e9)) throw Error('Valeur de scène invalide.');
  }
  inspect(json);
  if (json.asset?.version !== '2.0' || json.buffers?.length !== 1 || json.buffers[0].byteLength > bytes.length - binaryOffset - 8 || json.cameras?.length !== 1 || !json.nodes?.length || json.nodes.length > 12500 || json.meshes?.length > 12000 || json.images?.length > 128) throw Error('Budget de scène dépassé.');
  const binary = bytes.subarray(binaryOffset + 8);
  for (const view of json.bufferViews ?? []) if (view.buffer !== 0 || !Number.isInteger(view.byteLength) || view.byteLength <= 0 || !Number.isInteger(view.byteOffset ?? 0) || (view.byteOffset ?? 0) < 0 || (view.byteOffset ?? 0) + view.byteLength > binary.length) throw Error('Géométrie incomplète.');
  const sizes: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }, components: Record<number, number> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
  for (const a of json.accessors ?? []) {
    const view = json.bufferViews?.[a.bufferView], itemBytes = sizes[a.type] * components[a.componentType], offset = a.byteOffset ?? 0, stride = view?.byteStride ?? itemBytes;
    if (!view || !itemBytes || !Number.isInteger(a.count) || a.count < 1 || !Number.isInteger(offset) || offset < 0 || !Number.isInteger(stride) || stride < itemBytes || offset + (a.count - 1) * stride + itemBytes > view.byteLength) throw Error('Attribut de géométrie invalide.');
    if (a.componentType === 5126) for (let n = 0; n < a.count; n++) for (let c = 0; c < sizes[a.type]; c++) {
      const value = binary.readFloatLE((view.byteOffset ?? 0) + offset + n * stride + c * 4);
      if (!Number.isFinite(value) || Math.abs(value) > 1e6) throw Error('Coordonnée de géométrie invalide.');
    }
  }
  let triangles = 0;
  for (const node of json.nodes) if (node.mesh !== undefined) {
    const mesh = json.meshes?.[node.mesh]; if (!mesh) throw Error('Maillage introuvable.');
    for (const primitive of mesh.primitives ?? []) {
      const count = json.accessors?.[primitive.indices ?? primitive.attributes?.POSITION]?.count;
      if (!Number.isInteger(count) || count < 0 || (primitive.mode ?? 4) !== 4 || primitive.targets) throw Error('Maillage invalide.');
      triangles += count / 3;
    }
  }
  if (!triangles || triangles > 750000) throw Error('Limite de 750 000 triangles dépassée.');
  // Cyclic node graphs must not reach the native importer.
  const done = new Set<number>(), visiting = new Set<number>();
  function visit(index: number) {
    if (!Number.isInteger(index) || !json.nodes[index] || visiting.has(index)) throw Error('Hiérarchie de scène invalide.');
    if (done.has(index)) return;
    visiting.add(index); if (visiting.size > 40) throw Error('Hiérarchie trop profonde.');
    for (const child of json.nodes[index].children ?? []) visit(child);
    visiting.delete(index); done.add(index);
  }
  json.nodes.forEach((_: unknown, i: number) => visit(i));
  let imagePixels = 0;
  for (const image of json.images ?? []) {
    const view = json.bufferViews?.[image.bufferView];
    if (!view || !['image/png','image/jpeg'].includes(image.mimeType)) throw Error('Texture invalide.');
    const meta = await sharp(binary.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength), { limitInputPixels: 1024 ** 2 }).metadata();
    if (!meta.width || !meta.height || !['png','jpeg'].includes(meta.format!) || meta.pages && meta.pages > 1) throw Error('Texture invalide.');
    imagePixels += meta.width * meta.height;
  }
  if (imagePixels > 64 * 1024 ** 2) throw Error('Budget de textures dépassé.');
  return { triangles, meshes: json.meshes.length, images: json.images?.length ?? 0 };
}
