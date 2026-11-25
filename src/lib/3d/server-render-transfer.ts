import type { exportServerScene } from './server-render-export';

export async function serverRenderForm(scene: Awaited<ReturnType<typeof exportServerScene>>, longEdge: 1600 | 2048, signal: AbortSignal) {
  signal.throwIfAborted();
  if (typeof CompressionStream === 'undefined') throw Error('Ce navigateur ne permet pas le transfert compressé de la scène. Utilisez une version récente de Chrome, Edge, Firefox ou Safari.');
  const compress = async (bytes: ArrayBuffer | Uint8Array<ArrayBuffer>) => new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
  const model = await compress(scene.bytes); signal.throwIfAborted();
  const sky = scene.hdr ? await compress(scene.hdr) : undefined; signal.throwIfAborted();
  // Both nginx and Next cap the complete multipart body at 30 MiB. Leave space
  // for boundaries/settings; compression is lossless and never changes geometry.
  if (model.size + (sky?.size ?? 0) > 30 * 1024 ** 2 - 128 * 1024) throw Error('Cette scène dépasse la limite de transfert de 30 Mo, même compressée. Réduisez les objets visibles avant le rendu.');
  const form = new FormData(); form.set('scene', model, 'scene.glb.gz');
  if (sky) form.set('sky', sky, 'sky.hdr.gz');
  form.set('settings', JSON.stringify({ ...scene.settings, longEdge }));
  return form;
}
