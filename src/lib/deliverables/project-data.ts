import type { SavedProject } from '../projects/project-store.ts';
import { catalogProductStore } from '../catalog/catalog-product-store.ts';
import { commonCatalogStore } from '../catalog/common-catalog-store.ts';
import { resolvableCommonAsset } from '../catalog/common-catalog-resolve.ts';
import { renderStore } from '../render/render-store.ts';
import { dataUriToBuffer, toJpeg } from '../dat/dat-assets.ts';
import { DeliverableError, type ProductOption, type VisualOption } from './model.ts';

export async function projectData(project: SavedProject) {
  const [renders, products, published, common] = await Promise.all([
    renderStore.list({ userId: project.userId, projectId: project.id }), catalogProductStore.listByOwner(project.userId), catalogProductStore.listPublished(), commonCatalogStore.read(),
  ]);
  const visuals: VisualOption[] = [
    ...(project.photo ? [{ id: 'original', label: 'Photo originale du client' }] : []),
    ...project.photoProposals.map((v, i) => ({ id: `proposal:${v.id}`, label: `Proposition ${i + 1}` })),
    ...[...renders].reverse().map((v, i) => ({ id: `render:${v.id}`, label: `Rendu ${i + 1}` })),
  ];
  const options = new Map<string, ProductOption>();
  const addProduct = (product: (typeof products)[number], linkedTo: string[] = []) => {
    const id = `user:${product.id}`;
    const previous = options.get(id);
    options.set(id, { id, name: product.name, detail: [product.sku ? `Réf. ${product.sku}` : '', product.manufacturer || ''].filter(Boolean).join(' · '), price: typeof product.price === 'number' ? product.price : null, currency: product.currency || 'EUR', linkedTo: [...(previous?.linkedTo || []), ...linkedTo] });
  };
  products.forEach(p => addProduct(p));
  const allowed = new Map([...published, ...products].map(p => [p.id, p]));
  for (const proposal of project.photoProposals) {
    const refs = [...(proposal.products || []), ...(proposal.product?.productId ? [{ id: proposal.product.productId, source: 'user', name: '' }] : [])];
    for (const ref of refs) {
      const visualId = `proposal:${proposal.id}`;
      if (ref.source === 'user') { const p = allowed.get(ref.id); if (p) addProduct(p, [visualId]); }
      if (ref.source === 'common') {
        const asset = resolvableCommonAsset(common, ref.id);
        if (asset) { const id = `common:${ref.id}`, previous = options.get(id); options.set(id, { id, name: asset.name, detail: '', price: asset.price ?? null, currency: asset.currency || 'EUR', linkedTo: [...(previous?.linkedTo || []), visualId] }); }
      }
    }
  }
  return { visuals, products: [...options.values()] };
}
export async function projectVisual(project: SavedProject, id: string): Promise<Buffer | null> {
  if (!id) return null;
  let image: string | null = null;
  if (id === 'original') image = project.photo;
  else if (id.startsWith('proposal:')) image = project.photoProposals.find(v => `proposal:${v.id}` === id)?.image ?? null;
  else if (/^render:[a-zA-Z0-9_-]+$/.test(id)) {
    const file = await renderStore.getFile({ userId: project.userId, projectId: project.id, renderId: id.slice(7) });
    if (file) return toJpeg(file.bytes, file.metadata.mimeType);
  }
  // Only bytes actually stored in this owned project. Never fetch a URL supplied by a client.
  const decoded = image ? dataUriToBuffer(image) : null;
  if (decoded && ['image/jpeg', 'image/png', 'image/webp'].includes(decoded.mimeType)) return toJpeg(decoded.bytes, decoded.mimeType);
  throw new DeliverableError('Ce visuel n’est plus disponible dans le projet. Choisissez une autre image.', 422);
}
