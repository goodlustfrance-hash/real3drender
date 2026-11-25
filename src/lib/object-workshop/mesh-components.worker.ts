import { meshComponents } from './mesh-components';
const worker = self as unknown as {
  onmessage: ((event: MessageEvent<{indices: Uint32Array; vertexCount: number; maxParts: number}>) => void) | null;
  postMessage: (value: unknown, transfer?: Transferable[]) => void;
};
worker.onmessage = event => {
  try {
    const {indices, vertexCount, maxParts} = event.data;
    const result = meshComponents(indices, vertexCount, maxParts);
    worker.postMessage(result, [result.labels.buffer]);
  } catch (error) { worker.postMessage({error: error instanceof Error ? error.message : 'Séparation impossible.'}); }
};
