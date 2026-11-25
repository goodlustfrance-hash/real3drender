import { validateGlbReference } from "../../../../../lib/photo-redesign/product-glb-reference.ts";
import { prepareProductIntegration, buildProductPlacementReference } from "../../../../../lib/photo-redesign/product-glb-integration.ts";
import { isValidPhotoZone } from "../../../../../lib/photo-redesign/photo-zone.ts";
import { requireVerifiedUser } from "../../../../../lib/auth/session.ts";
import { projectStore } from "../../../../../lib/projects/project-store.ts";
import { resolvePhotoProducts } from "../../../../../lib/photo-redesign/photo-product-resolver.ts";
import { parsePhotoProductSelections } from "../../../../../lib/photo-redesign/photo-product-selection.ts";
import { AuthError } from "../../../../../lib/auth/errors.ts";

/** Préparation locale des références, sans appel IA ni débit. Même autorisation que la retouche. */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireVerifiedUser();
    const { id } = await context.params;
    const project = await projectStore.getForUser(id, user.userId);
    if (!project || project.sourceType !== "photo") return Response.json({ error: "Projet photo introuvable." }, { status: 404 });
    const body = await request.json();
    const selections = parsePhotoProductSelections(body.selections);
    const products = await resolvePhotoProducts(selections, user.userId);
    if (products.length !== selections.length) return Response.json({ error: "Un produit sélectionné n'est plus disponible." }, { status: 400 });
    if (body.preview === true) {
      if (typeof body.photo !== "string" || body.photo.length > 12_000_000) return Response.json({ error: "Photo invalide ou trop volumineuse." }, { status: 400 });
      for (const product of products) {
        const key = `${product.source}:${product.productId}`;
        const zone = body.zones?.[key];
        if (zone !== undefined && zone !== null) {
          if (!isValidPhotoZone(zone)) return Response.json({ error: "Zone de destination invalide." }, { status: 400 });
          product.zone = zone;
        }
        if (product.modelUrl) product.glb = validateGlbReference(body.glbReferences?.[key], product.modelUrl, product.dimensions);
      }
      if (body.zone && !isValidPhotoZone(body.zone)) return Response.json({ error: "Zone invalide." }, { status: 400 });
      const prepared = await prepareProductIntegration(body.photo, products, body.zone);
      return Response.json({ preview: prepared ? await buildProductPlacementReference(prepared) : null, productIntegration: prepared?.layers.map(l => l.proof) ?? [] });
    }
    return Response.json({ products });
  } catch (error) {
    return Response.json({ error: error instanceof AuthError ? "Authentification requise." : error instanceof Error ? error.message : "Préparation des produits impossible." }, { status: error instanceof AuthError ? 401 : 400 });
  }
}
