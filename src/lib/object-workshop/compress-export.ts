// Lossless repacking of our GLTFExporter output only, never a substitute for import validation.
// EXT spec: https://github.com/KhronosGroup/glTF/tree/main/extensions/2.0/Vendor/EXT_meshopt_compression
const EXTENSION = 'EXT_meshopt_compression';
interface View { buffer: number; byteOffset?: number; byteLength: number; byteStride?: number; target?: number; extensions?: Record<string, unknown> }
interface Accessor { bufferView?: number; componentType: number; type: string }
const align = (n: number) => Math.ceil(n / 4) * 4;

export async function compressWorkshopExport(source: ArrayBuffer): Promise<ArrayBuffer> {
  const bytes = new Uint8Array(source), header = new DataView(source);
  if (bytes.length < 28 || header.getUint32(0, true) !== 0x46546c67 || header.getUint32(8, true) !== bytes.length) throw Error('Export GLB invalide.');
  const jsonLength = header.getUint32(12, true), binHeader = 20 + jsonLength;
  const document = JSON.parse(new TextDecoder().decode(bytes.subarray(20, binHeader)));
  if (document.buffers?.length !== 1 || document.buffers[0].uri || document.extensionsRequired?.includes(EXTENSION)) return source;
  if (header.getUint32(16, true) !== 0x4e4f534a || header.getUint32(binHeader + 4, true) !== 0x004e4942) throw Error('Export GLB invalide.');
  const binary = bytes.subarray(binHeader + 8), views: View[] = document.bufferViews ?? [], accessors: Accessor[] = document.accessors ?? [];
  const { MeshoptEncoder } = await import('meshoptimizer/encoder');
  await MeshoptEncoder.ready;
  let storedLength = 0, decodedLength = 0;
  const chunks: { offset: number; data: Uint8Array }[] = [];
  for (const [index, view] of views.entries()) {
    const offset = view.byteOffset ?? 0;
    if (view.buffer !== 0 || offset < 0 || offset + view.byteLength > binary.length) throw Error('Export GLB invalide.');
    const data = binary.subarray(offset, offset + view.byteLength);
    const refs = accessors.filter(accessor => accessor.bufferView === index);
    const indexSize = refs[0]?.componentType === 5123 ? 2 : refs[0]?.componentType === 5125 ? 4 : 0;
    const isIndices = view.target === 34963 && indexSize > 0 && refs.every(a => a.type === 'SCALAR' && a.componentType === refs[0].componentType);
    const stride = isIndices ? indexSize : view.byteStride ?? 0;
    const compressible = !view.extensions && refs.length > 0 && stride > 0 && data.length % stride === 0
      && (isIndices || view.target === 34962 && stride % 4 === 0 && stride <= 256);
    storedLength = align(storedLength);
    if (compressible && decodedLength + data.length <= 128 * 1024 * 1024) {
      // INDICES preserves the exact index sequence (TRIANGLES can rotate each triangle).
      // Explicit bitstream v0 remains compatible with the EXT decoder already in the app.
      const mode = isIndices ? 'INDICES' : 'ATTRIBUTES', count = data.length / stride;
      const encoded = MeshoptEncoder.encodeGltfBuffer(data, count, stride, mode, 0);
      view.buffer = 1; view.byteOffset = decodedLength;
      view.extensions = { [EXTENSION]: { buffer: 0, byteOffset: storedLength, byteLength: encoded.length, byteStride: stride, count, mode } };
      chunks.push({ offset: storedLength, data: encoded }); storedLength += encoded.length;
      decodedLength = align(decodedLength + data.length);
    } else {
      view.byteOffset = storedLength;
      chunks.push({ offset: storedLength, data }); storedLength += data.length;
    }
  }
  if (!decodedLength) return source;
  document.buffers = [{ byteLength: storedLength }, { byteLength: decodedLength, extensions: { [EXTENSION]: { fallback: true } } }];
  document.extensionsUsed = [...new Set([...(document.extensionsUsed ?? []), EXTENSION])];
  document.extensionsRequired = [...new Set([...(document.extensionsRequired ?? []), EXTENSION])];
  const json = new TextEncoder().encode(JSON.stringify(document)), paddedJson = align(json.length), paddedBinary = align(storedLength);
  const output = new Uint8Array(28 + paddedJson + paddedBinary);
  if (output.length >= bytes.length) return source;
  const result = new DataView(output.buffer);
  result.setUint32(0, 0x46546c67, true); result.setUint32(4, 2, true); result.setUint32(8, output.length, true);
  result.setUint32(12, paddedJson, true); result.setUint32(16, 0x4e4f534a, true);
  output.fill(32, 20, 20 + paddedJson); output.set(json, 20);
  result.setUint32(20 + paddedJson, paddedBinary, true); result.setUint32(24 + paddedJson, 0x004e4942, true);
  for (const chunk of chunks) output.set(chunk.data, 28 + paddedJson + chunk.offset);
  return output.buffer;
}
