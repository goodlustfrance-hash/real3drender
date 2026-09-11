// « AJOUTER À MA BIBLIOTHÈQUE » depuis un import (ticket « IMPORT LOCAL », point 5C).
//
// Deux appels aux routes catalogue DÉJÀ en place : créer la fiche, puis y attacher le fichier. Rien
// n'est réécrit — et surtout, le magasin catalogue refait sa PROPRE validation du modèle
// (catalog-product-store.saveModelFile) : un fichier accepté comme import de projet n'entre donc
// pas dans la bibliothèque sans repasser par les règles de la bibliothèque.
//
// La fiche est créée en BROUILLON. Elle appartient à l'utilisateur, apparaît dans « Mes produits »,
// et n'est publiée dans le catalogue public que s'il le décide — importer un meuble ne doit pas le
// publier au monde entier.
export interface LibraryDraft { name: string; category: string; dimensions?: { width: number; depth: number; height: number } }

export interface CreatedLibraryProduct { id: string; name: string }

/** Renvoie la fiche créée, ou lève une erreur portant le message du serveur — jamais un succès
 *  silencieux quand le fichier a été refusé. */
export async function addImportedToLibrary(
  draft: LibraryDraft,
  file: File,
  kind: "model" | "thumbnail",
  fetchImpl: typeof fetch = fetch,
): Promise<CreatedLibraryProduct> {
  const created = await fetchImpl("/api/catalog/products", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: draft.name,
      category: draft.category,
      // Les dimensions du catalogue sont en CENTIMÈTRES ; celles d'un import sont en mètres (unités
      // glTF). La conversion se fait ici, une fois, plutôt que dans chaque appelant.
      ...(draft.dimensions ? { dimensions: { width: Math.round(draft.dimensions.width * 100), depth: Math.round(draft.dimensions.depth * 100), height: Math.round(draft.dimensions.height * 100), unit: "cm" } } : {}),
    }),
  });
  const payload = await created.json().catch(() => ({})) as { product?: { id: string; name: string }; error?: string };
  if (!created.ok || !payload.product) throw new Error(payload.error ?? "La fiche produit n'a pas pu être créée.");

  const form = new FormData();
  form.set("kind", kind);
  form.set("file", file);
  const attached = await fetchImpl(`/api/catalog/products/${payload.product.id}/assets`, { method: "POST", body: form });
  if (!attached.ok) {
    const detail = await attached.json().catch(() => ({})) as { error?: string };
    // La fiche existe déjà à ce stade : on le DIT, plutôt que de laisser croire que rien n'a été
    // créé. L'utilisateur la retrouvera dans sa bibliothèque, sans son fichier.
    throw new Error(`${detail.error ?? "Le fichier n'a pas pu être attaché."} La fiche « ${payload.product.name} » a bien été créée : complétez-la depuis votre bibliothèque.`);
  }
  return payload.product;
}

/** La catégorie catalogue correspondant à une catégorie de scène. Le catalogue a son propre
 *  vocabulaire (minuscules, sans accent) : traduire ici évite de le disperser dans les composants. */
export function libraryCategoryFor(sceneCategory: string): string {
  const map: Record<string, string> = {
    "Canapés": "canape", "Fauteuils": "fauteuil", "Tables": "table", "Chaises": "chaise",
    "Lits": "autre", "Rangements": "rangement", "Bureaux": "table", "Luminaires": "luminaire",
    "Tapis": "tapis", "Plantes": "plante", "Décoration": "decoration", "Cuisine": "autre", "Extérieur": "autre",
  };
  return map[sceneCategory] ?? "autre";
}
