import { detectModelFormat } from "../files/file-signatures.ts";

/** L'upload est un fichier unique : aucun .bin ou texture voisin n'est enregistré.
 * Les URI externes produiraient donc un modèle cassé (ou dépendant d'un site tiers).
 * Ce contrôle porte sur le conteneur et ses ressources ; le chargeur Studio reste
 * responsable de l'interprétation de la géométrie et de ses extensions. */
export function validateCatalogModel(filename: string, bytes: Uint8Array): { format: "glb" | "gltf" } | { error: string } {
  const format = detectModelFormat(filename, bytes);
  if (format !== "glb" && format !== "gltf") return { error: "Utilisez un modèle GLB ou glTF 2.0 ; le format OBJ n'est pas pris en charge dans le catalogue." };
  try {
    let jsonBytes = bytes;
    let binaryLength = 0;
    if (format === "glb") {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      if (view.getUint32(4, true) !== 2 || view.getUint32(8, true) !== bytes.byteLength) throw new Error();
      let offset = 12;
      let foundJson = false;
      let foundBinary = false;
      while (offset < bytes.byteLength) {
        const length = view.getUint32(offset, true);
        const type = view.getUint32(offset + 4, true);
        if (length % 4 !== 0 || offset + 8 + length > bytes.byteLength) throw new Error();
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
      if (!foundJson) throw new Error();
    }
    const document = JSON.parse(new TextDecoder().decode(jsonBytes));
    if (document.asset?.version !== "2.0") throw new Error();
    const buffers = document.buffers ?? [];
    const images = document.images ?? [];
    if (!Array.isArray(buffers) || !Array.isArray(images)) throw new Error();
    for (const resource of [...buffers, ...images]) {
      if (resource.uri !== undefined && (typeof resource.uri !== "string" || !resource.uri.startsWith("data:"))) {
        return { error: "Ce modèle dépend de fichiers .bin ou de textures séparés. Exportez-le en GLB avec les textures intégrées, ou en glTF autonome, puis ajoutez ce fichier." };
      }
    }
    for (const [index, buffer] of buffers.entries()) {
      const available = buffer.uri === undefined
        ? (index === 0 && format === "glb" ? binaryLength : 0)
        : embeddedLength(buffer.uri);
      if (!Number.isInteger(buffer.byteLength) || buffer.byteLength <= 0 || buffer.byteLength > available) throw new Error();
    }
    const views = document.bufferViews ?? [];
    if (!Array.isArray(views)) throw new Error();
    for (const view of views) {
      const buffer = buffers[view.buffer];
      const start = view.byteOffset ?? 0;
      if (!buffer || !Number.isInteger(start) || start < 0 || !Number.isInteger(view.byteLength) || view.byteLength <= 0 || start + view.byteLength > buffer.byteLength) throw new Error();
    }
    for (const image of images) {
      if (image.uri === undefined ? !views[image.bufferView] : embeddedLength(image.uri) === 0) throw new Error();
    }
    // Un en-tête seul ou une scène sans mesh ne constitue pas un produit 3D.
    if (!Array.isArray(document.meshes) || !document.meshes.some((mesh: { primitives?: unknown[] }) => Array.isArray(mesh.primitives) && mesh.primitives.length > 0)
      || !Array.isArray(document.nodes) || !document.nodes.some((node: { mesh?: number }) => node.mesh !== undefined && document.meshes[node.mesh])
      || !Array.isArray(document.scenes) || !document.scenes.some((scene: { nodes?: unknown[] }) => Array.isArray(scene.nodes) && scene.nodes.length > 0)) throw new Error();
    const accessors = document.accessors ?? [];
    for (const mesh of document.meshes) {
      if (!Array.isArray(mesh.primitives) || mesh.primitives.length === 0) throw new Error();
      for (const primitive of mesh.primitives) {
        const position = accessors[primitive.attributes?.POSITION];
        if (!position || !Number.isInteger(position.count) || position.count <= 0 || position.type !== "VEC3") throw new Error();
        const compressed = primitive.extensions?.KHR_draco_mesh_compression;
        if (compressed ? !views[compressed.bufferView] : position.bufferView === undefined && !position.sparse) throw new Error();
        if (position.bufferView !== undefined && !views[position.bufferView]) throw new Error();
        if (primitive.indices !== undefined && !accessors[primitive.indices]) throw new Error();
        if (primitive.material !== undefined && !document.materials?.[primitive.material]) throw new Error();
      }
    }
    return { format };
  } catch {
    return { error: "Modèle 3D incomplet ou illisible. Exportez une scène glTF 2.0 / GLB contenant la géométrie et ses textures intégrées." };
  }
}

function embeddedLength(uri: string): number {
  const match = /^data:[^,]*;base64,([A-Za-z0-9+/]*={0,2})$/.exec(uri);
  if (!match || match[1].length % 4 !== 0) throw new Error();
  return Buffer.from(match[1], "base64").byteLength;
}
