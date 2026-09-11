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
    return Response.json({ products });
  } catch (error) {
    return Response.json({ error: "Préparation des produits impossible." }, { status: error instanceof AuthError ? 401 : 400 });
  }
}
