/** Index connectivity only: no invented cuts, welding, deleted faces or semantic guesses. */
export function meshComponents(indices: Uint32Array, vertexCount: number, maxParts = 500) {
  if (!Number.isInteger(vertexCount) || vertexCount < 1 || vertexCount > 2_000_000 || !indices.length || indices.length % 3) throw Error('Géométrie incompatible avec la séparation.');
  const parent = new Int32Array(vertexCount), rank = new Uint8Array(vertexCount);
  for (let i = 0; i < vertexCount; i++) parent[i] = i;
  function root(i: number): number {
    while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; }
    return i;
  }
  function join(a: number, b: number) {
    a = root(a); b = root(b); if (a === b) return;
    if (rank[a] < rank[b]) parent[a] = b;
    else { parent[b] = a; if (rank[a] === rank[b]) rank[a]++; }
  }
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i], b = indices[i + 1], c = indices[i + 2];
    if (a >= vertexCount || b >= vertexCount || c >= vertexCount) throw Error('Géométrie incompatible avec la séparation.');
    join(a, b); join(a, c);
  }
  const components = new Map<number, number>(), labels = new Int32Array(vertexCount).fill(-1);
  for (const index of indices) {
    if (labels[index] !== -1) continue;
    const key = root(index);
    if (!components.has(key)) components.set(key, components.size);
    if (components.size > maxParts) throw Error('Trop de fragments détectés. Préparez les pièces dans votre logiciel 3D avant l’import.');
    labels[index] = components.get(key)!;
  }
  return { labels, count: components.size };
}
