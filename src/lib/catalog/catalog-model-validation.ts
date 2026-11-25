import { detectModelFormat } from "../files/file-signatures.ts";
import type { ModelImportDiagnostic, ModelValidationFailure } from "./model-import-diagnostic.ts";

const MESHOPT = ["EXT_meshopt_compression", "KHR_meshopt_compression"] as const;
const MAX_DECODED_MESHOPT_BYTES = 128 * 1024 * 1024;
interface ModelBuffer { byteLength: number; uri?: string; extensions?: Record<string, { fallback?: boolean }> }
interface MeshoptData { buffer: number; byteOffset?: number; byteLength: number; byteStride: number; count: number; mode: string; filter?: string }
interface ModelBufferView { buffer: number; byteOffset?: number; byteLength: number; byteStride?: number; extensions?: Partial<Record<typeof MESHOPT[number], MeshoptData>> }
const meshoptNames = (view: ModelBufferView) => MESHOPT.filter(name => view.extensions?.[name] !== undefined);

/** L'upload est un fichier unique : aucun .bin ou texture voisin n'est enregistré.
 * Les URI externes produiraient donc un modèle cassé (ou dépendant d'un site tiers).
 * Ce contrôle porte sur le conteneur et ses ressources ; le chargeur Studio reste
 * responsable de l'interprétation de la géométrie et de ses extensions. */
export function validateCatalogModel(filename: string, bytes: Uint8Array): { format: "glb" | "gltf" } | ModelValidationFailure {
  const format = detectModelFormat(filename, bytes);
  const diagnostic: ModelImportDiagnostic = { revision: "2026-10-27.2", format: format === "glb" || format === "gltf" ? format : "unknown", bytes: bytes.byteLength, code: "FORMAT", path: "file" };
  function check(code: string, path: string, expected?: number, actual?: number) {
    diagnostic.code = code; diagnostic.path = path; diagnostic.expected = expected; diagnostic.actual = actual;
  }
  const failure = (error: string): ModelValidationFailure => ({ error, diagnostic });
  if (format !== "glb" && format !== "gltf") return failure("Utilisez un modèle GLB ou glTF 2.0 ; le format OBJ n'est pas pris en charge dans le catalogue.");
  try {
    let jsonBytes = bytes;
    let binaryLength = 0;
    if (format === "glb") {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      check("GLB_VERSION", "header.version", 2, view.getUint32(4, true));
      if (view.getUint32(4, true) !== 2) throw new Error();
      check("GLB_LENGTH", "header.length", view.getUint32(8, true), bytes.byteLength);
      if (view.getUint32(8, true) !== bytes.byteLength) throw new Error();
      let offset = 12;
      let foundJson = false;
      let foundBinary = false;
      while (offset < bytes.byteLength) {
        check("GLB_CHUNK_HEADER", `chunk@${offset}`, offset + 8, bytes.byteLength);
        const length = view.getUint32(offset, true);
        const type = view.getUint32(offset + 4, true);
        check("GLB_CHUNK_ALIGNMENT", `chunk@${offset}.length`, 4, length);
        if (length % 4 !== 0) throw new Error();
        check("GLB_CHUNK_LENGTH", `chunk@${offset}.end`, offset + 8 + length, bytes.byteLength);
        if (offset + 8 + length > bytes.byteLength) throw new Error();
        check("GLB_CHUNK_ORDER", `chunk@${offset}.type`);
        if (!foundJson && type !== 0x4e4f534a) throw new Error();
        if (type === 0x4e4f534a) {
          if (foundJson) throw new Error();
          jsonBytes = bytes.subarray(offset + 8, offset + 8 + length);
          foundJson = true;
        } else if (type === 0x004e4942) {
          if (foundBinary) throw new Error();
          foundBinary = true;
          binaryLength = length;
        }
        offset += 8 + length;
      }
      check("GLB_JSON_MISSING", "chunks.JSON");
      if (!foundJson) throw new Error();
    }
    check("GLTF_JSON", "document");
    const document = JSON.parse(new TextDecoder().decode(jsonBytes));
    check("GLTF_VERSION", "asset.version");
    if (document.asset?.version !== "2.0") throw new Error();
    check("GLTF_EXTENSIONS", "extensionsRequired");
    if (document.extensionsRequired !== undefined && !Array.isArray(document.extensionsRequired)) throw new Error();
    const buffers: ModelBuffer[] = document.buffers ?? [];
    const views: ModelBufferView[] = document.bufferViews ?? [];
    const images = document.images ?? [];
    diagnostic.counts = {};
    for (const key of ["buffers", "bufferViews", "images", "meshes", "nodes", "scenes", "accessors"] as const) {
      diagnostic.counts[key] = Array.isArray(document[key]) ? document[key].length : 0;
    }
    check("RESOURCE_LIST", "buffers/images/bufferViews");
    if (!Array.isArray(buffers) || !Array.isArray(images) || !Array.isArray(views)) throw new Error();
    for (const [index, resource] of [...buffers, ...images].entries()) {
      check("EXTERNAL_RESOURCE", index < buffers.length ? `buffers[${index}].uri` : `images[${index - buffers.length}].uri`);
      if (resource.uri !== undefined && (typeof resource.uri !== "string" || !resource.uri.startsWith("data:"))) {
        return failure("Ce modèle dépend de fichiers .bin ou de textures séparés. Exportez-le en GLB avec les textures intégrées, ou en glTF autonome, puis ajoutez ce fichier.");
      }
    }
    const references = new Map<number, ModelBufferView[]>();
    for (const [index, view] of views.entries()) {
      check("BUFFER_REFERENCE", `bufferViews[${index}].buffer`);
      if (!Number.isInteger(view.buffer) || view.buffer < 0) throw new Error();
      const list = references.get(view.buffer) ?? [];
      list.push(view); references.set(view.buffer, list);
    }
    const virtual = buffers.map((buffer, index) => buffer.uri === undefined && !(index === 0 && format === "glb"));
    for (const [index, buffer] of buffers.entries()) {
      check("BUFFER_LENGTH", `buffers[${index}].byteLength`, undefined, buffer.byteLength);
      if (!Number.isSafeInteger(buffer.byteLength) || buffer.byteLength <= 0) throw new Error();
      if (virtual[index]) {
        // Meshopt permits a URI-less placeholder for the *decoded* bytes. It is not
        // missing data when every referring view has a required compression extension.
        // https://github.com/KhronosGroup/glTF/tree/main/extensions/2.0/Vendor/EXT_meshopt_compression#fallback-buffers
        const usedBy = references.get(index);
        check("BUFFER_MISSING", `buffers[${index}]`, buffer.byteLength, 0);
        if (!usedBy?.length || !usedBy.every(view => meshoptNames(view).some(name => document.extensionsRequired?.includes(name)))) throw new Error();
        continue;
      }
      check("BUFFER_DATA_URI", `buffers[${index}].uri`);
      const available = buffer.uri === undefined
        ? (index === 0 && format === "glb" ? binaryLength : 0)
        : embeddedLength(buffer.uri);
      check("BUFFER_TRUNCATED", `buffers[${index}].byteLength`, buffer.byteLength, available);
      if (buffer.byteLength > available) throw new Error();
    }
    let decodedBytes = 0;
    for (const [index, view] of views.entries()) {
      const buffer = buffers[view.buffer];
      const start = view.byteOffset ?? 0;
      check("BUFFER_VIEW_BOUNDS", `bufferViews[${index}]`, buffer?.byteLength, start + view.byteLength);
      if (!buffer || !Number.isSafeInteger(start) || start < 0 || !Number.isSafeInteger(view.byteLength) || view.byteLength <= 0 || !Number.isSafeInteger(start + view.byteLength) || start + view.byteLength > buffer.byteLength) throw new Error();
      const compressed = meshoptNames(view);
      if (compressed.length) {
        decodedBytes += view.byteLength;
        check("COMPRESSION_LIMIT", "decodedBytes", MAX_DECODED_MESHOPT_BYTES, decodedBytes);
        if (decodedBytes > MAX_DECODED_MESHOPT_BYTES) return failure("Ce modèle dépasse 128 Mo après décompression. Simplifiez sa géométrie avant de l’importer.");
      }
      for (const name of compressed) {
        check("COMPRESSION_SOURCE", `bufferViews[${index}].extensions.${name}`);
        const data = view.extensions![name]!;
        const source = buffers[data.buffer], offset = data.byteOffset ?? 0;
        // Compressed payloads must exist in a real embedded buffer, never another placeholder.
        if (!Number.isInteger(data.buffer) || data.buffer < 0 || !source || virtual[data.buffer] || source.extensions?.[name]?.fallback
          || !Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(data.byteLength) || data.byteLength <= 0
          || !Number.isSafeInteger(offset + data.byteLength) || offset + data.byteLength > source.byteLength) throw new Error();
        check("COMPRESSION_LAYOUT", `bufferViews[${index}].extensions.${name}`, view.byteLength, data.count * data.byteStride);
        if (!Number.isSafeInteger(data.count) || data.count <= 0 || !Number.isInteger(data.byteStride) || data.byteStride <= 0
          || data.count * data.byteStride !== view.byteLength
          || (name === "EXT_meshopt_compression" && view.byteStride !== undefined && view.byteStride !== data.byteStride)) throw new Error();
        const filter = data.filter ?? "NONE";
        check("COMPRESSION_MODE", `bufferViews[${index}].extensions.${name}.mode/filter`);
        const filters = name === "KHR_meshopt_compression" ? ["NONE", "OCTAHEDRAL", "QUATERNION", "EXPONENTIAL", "COLOR"] : ["NONE", "OCTAHEDRAL", "QUATERNION", "EXPONENTIAL"];
        if (!filters.includes(filter) || !["ATTRIBUTES", "TRIANGLES", "INDICES"].includes(data.mode)) throw new Error();
        if (data.mode === "ATTRIBUTES" ? data.byteStride % 4 !== 0 || data.byteStride > 256 : ![2, 4].includes(data.byteStride) || filter !== "NONE") throw new Error();
        if (data.mode === "TRIANGLES" && data.count % 3 !== 0) throw new Error();
        if (filter === "OCTAHEDRAL" && ![4, 8].includes(data.byteStride)
          || filter === "QUATERNION" && data.byteStride !== 8
          || filter === "EXPONENTIAL" && data.byteStride % 4 !== 0
          || filter === "COLOR" && ![4, 8].includes(data.byteStride)) throw new Error();
      }
    }
    for (const [index, image] of images.entries()) {
      check("IMAGE_RESOURCE", `images[${index}]`);
      if (image.uri === undefined ? !views[image.bufferView] : embeddedLength(image.uri) === 0) throw new Error();
    }
    // Un en-tête seul ou une scène sans mesh ne constitue pas un produit 3D.
    check("SCENE_CONTENT", "meshes/nodes/scenes");
    if (!Array.isArray(document.meshes) || !document.meshes.some((mesh: { primitives?: unknown[] }) => Array.isArray(mesh.primitives) && mesh.primitives.length > 0)
      || !Array.isArray(document.nodes) || !document.nodes.some((node: { mesh?: number }) => node.mesh !== undefined && document.meshes[node.mesh])
      || !Array.isArray(document.scenes) || !document.scenes.some((scene: { nodes?: unknown[] }) => Array.isArray(scene.nodes) && scene.nodes.length > 0)) throw new Error();
    const accessors = document.accessors ?? [];
    for (const [meshIndex, mesh] of document.meshes.entries()) {
      check("MESH_PRIMITIVES", `meshes[${meshIndex}].primitives`);
      if (!Array.isArray(mesh.primitives) || mesh.primitives.length === 0) throw new Error();
      for (const [index, primitive] of mesh.primitives.entries()) {
        const path = `meshes[${meshIndex}].primitives[${index}]`;
        check("POSITION_ACCESSOR", `${path}.attributes.POSITION`);
        const position = accessors[primitive.attributes?.POSITION];
        if (!position || !Number.isInteger(position.count) || position.count <= 0 || position.type !== "VEC3") throw new Error();
        const compressed = primitive.extensions?.KHR_draco_mesh_compression;
        check("POSITION_DATA", `${path}.attributes.POSITION.bufferView`);
        if (compressed ? !views[compressed.bufferView] : position.bufferView === undefined && !position.sparse) throw new Error();
        if (position.bufferView !== undefined && !views[position.bufferView]) throw new Error();
        check("INDICES_ACCESSOR", `${path}.indices`);
        if (primitive.indices !== undefined && !accessors[primitive.indices]) throw new Error();
        check("MATERIAL_REFERENCE", `${path}.material`);
        if (primitive.material !== undefined && !document.materials?.[primitive.material]) throw new Error();
      }
    }
    return { format };
  } catch {
    const code = diagnostic.code;
    if (code === "GLB_LENGTH" || code === "GLB_CHUNK_HEADER" || code === "GLB_CHUNK_LENGTH" || code === "BUFFER_TRUNCATED") return failure("Le fichier reçu ne contient pas la quantité de données annoncée. Téléchargez-le à nouveau ou refaites son export GLB.");
    if (code === "GLB_VERSION" || code === "GLTF_VERSION") return failure("Cette version du modèle n’est pas prise en charge. Exportez-le au format glTF 2.0 / GLB.");
    if (code === "SCENE_CONTENT") return failure("Le fichier ne contient pas de scène avec un objet 3D exploitable. Réexportez l’objet avec sa scène.");
    if (code.startsWith("COMPRESSION_")) return failure("Les données de compression du modèle sont incohérentes. Essayez un export GLB sans compression.");
    return failure("Le contrôle du modèle a détecté une structure non prise en charge ou des données manquantes.");
  }
}

function embeddedLength(uri: string): number {
  const match = /^data:[^,]*;base64,([A-Za-z0-9+/]*={0,2})$/.exec(uri);
  if (!match || match[1].length % 4 !== 0) throw new Error();
  // Same strict validation in Node and in the local mockup importer, without a Buffer polyfill.
  const base64 = match[1];
  return base64.length / 4 * 3 - (base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0);
}
