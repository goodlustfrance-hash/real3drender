import type { Object3D } from 'three';

// The parent owns model disposal; React may tear it down before the material-effect cleanup.
const pending = new WeakMap<Object3D, Set<() => void>>();
export function registerMockupCleanup(model: Object3D, cleanup: () => void): () => void {
  const callbacks = pending.get(model) ?? new Set<() => void>();
  callbacks.add(cleanup); pending.set(model, callbacks);
  return () => {callbacks.delete(cleanup); if (!callbacks.size) pending.delete(model);};
}
export function clearMockupCleanups(model: Object3D) {
  const callbacks = pending.get(model); pending.delete(model);
  if (callbacks) for (const cleanup of [...callbacks]) cleanup();
}
