import { compressWorkshopExport } from './compress-export';

// Dedicated worker: compression does not occupy the interface thread.
const worker = self as unknown as {
  onmessage: ((event: MessageEvent<ArrayBuffer>) => void) | null;
  postMessage: (value: { bytes: ArrayBuffer } | { error: string }, transfer?: Transferable[]) => void;
};
worker.onmessage = async event => {
  try {
    const bytes = await compressWorkshopExport(event.data);
    worker.postMessage({ bytes }, [bytes]);
  } catch {
    worker.postMessage({ error: 'La compression du modèle a échoué. Réessayez son export.' });
  }
};
