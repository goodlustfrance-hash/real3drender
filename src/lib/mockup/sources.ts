import type { CatalogProduct } from '../catalog/catalog-product-types';
import type { ResolvedCommonAsset } from '../catalog/common-catalog-types';

export interface MockupSource {
  id: string;
  name: string;
  modelUrl: string;
  thumbnailUrl?: string;
  origin: 'private' | 'catalog';
  workshopHref?: string;
}

/** Only owned products or published catalog entries may reach the client. No owner IDs. */
export function mockupSources(ownerId: string, products: CatalogProduct[], common: ResolvedCommonAsset[]): MockupSource[] {
  const result: MockupSource[] = [], seen = new Set<string>();
  for (const product of products) {
    const model = product.files.model;
    if (seen.has(product.id) || !model || !['glb', 'gltf'].includes(model.format)) continue;
    if (product.ownerId !== ownerId && product.status !== 'published') continue;
    seen.add(product.id);
    const base = `/api/catalog/products/${encodeURIComponent(product.id)}/files/`;
    result.push({
      id: `product:${product.id}`, name: product.name,
      modelUrl: base + encodeURIComponent(model.file),
      thumbnailUrl: product.files.thumbnail ? base + encodeURIComponent(product.files.thumbnail) : undefined,
      origin: product.ownerId === ownerId ? 'private' : 'catalog',
      workshopHref: product.ownerId === ownerId
        ? `/bibliotheque/atelier?produit=${encodeURIComponent(product.id)}&atelier=motifs` : undefined,
    });
  }
  for (const asset of common) {
    if (asset.status !== 'published' || !/\.(glb|gltf)(?:$|\?)/i.test(asset.modelRef)) continue;
    result.push({id: `common:${asset.id}`, name: asset.name, modelUrl: asset.modelRef, thumbnailUrl: asset.thumbnailRef, origin: 'catalog'});
  }
  return result;
}
