// BoxGeometry(1, 1, 1), encoded with meshoptimizer 1.1.1, version-0 vertex bitstream.
// Static bytes keep regression tests independent of the optional encoder package.
export const MESHOPT_POSITIONS = Buffer.from('oAAAAAUAwD//////////////PwAA/////////wAAAAUMzMDA///////MzAAA/////wAAAAU/P8wM////////////wMAAAP//AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/AAAAPwAAAD8=', 'base64');
export const MESHOPT_INDICES = Buffer.from('4f4e/x//H/8f/x//H/AE/wIEAQT/AgQBBP8CBAEE/wIEAQT/AgQBBAB2h1ZneKmGZYlomAFpAAA=', 'base64');

export function meshoptDocument(extension = 'EXT_meshopt_compression') {
  const binary = Buffer.concat([MESHOPT_POSITIONS, MESHOPT_INDICES]);
  return {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    extensionsUsed: [extension], extensionsRequired: [extension],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 24, type: 'VEC3', min: [-.5, -.5, -.5], max: [.5, .5, .5] },
      { bufferView: 1, componentType: 5123, count: 36, type: 'SCALAR' },
    ],
    buffers: [
      { byteLength: binary.length, uri: `data:application/octet-stream;base64,${binary.toString('base64')}` },
      { byteLength: 360, extensions: { [extension]: { fallback: true } } },
    ],
    bufferViews: [
      { buffer: 1, byteOffset: 0, byteLength: 288, extensions: { [extension]: { buffer: 0, byteOffset: 0, byteLength: MESHOPT_POSITIONS.length, count: 24, byteStride: 12, mode: 'ATTRIBUTES' } } },
      { buffer: 1, byteOffset: 288, byteLength: 72, extensions: { [extension]: { buffer: 0, byteOffset: MESHOPT_POSITIONS.length, byteLength: MESHOPT_INDICES.length, count: 36, byteStride: 2, mode: 'TRIANGLES' } } },
    ],
  };
}

export function meshoptGlb(document: { buffers: { byteLength: number; uri?: string }[] } = meshoptDocument()): Buffer {
  const binary = Buffer.from(document.buffers[0].uri!.split(',')[1], 'base64');
  const json = Buffer.from(JSON.stringify({ ...document, buffers: document.buffers.map((buffer, i) => i === 0 ? { byteLength: buffer.byteLength } : buffer) }));
  const paddedJson = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 32)]);
  const paddedBinary = Buffer.concat([binary, Buffer.alloc((4 - binary.length % 4) % 4)]);
  const header = Buffer.alloc(20);
  header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4);
  header.writeUInt32LE(28 + paddedJson.length + paddedBinary.length, 8);
  header.writeUInt32LE(paddedJson.length, 12); header.writeUInt32LE(0x4e4f534a, 16);
  const binHeader = Buffer.alloc(8); binHeader.writeUInt32LE(paddedBinary.length, 0); binHeader.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([header, paddedJson, binHeader, paddedBinary]);
}
