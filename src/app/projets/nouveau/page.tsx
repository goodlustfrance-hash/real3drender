import { getTranslations } from "@/lib/i18n/server";
import { NewProjectForm } from "@/components/projects/NewProjectForm";
import { BackLink } from "@/components/ui/BackLink";
import { AppShell } from "@/components/layout/AppShell";
import { resolveArchitectureFormats } from "@/lib/plan-import/architecture-formats-server";
import { getSession } from "@/lib/auth/session";
import { catalogProductStore } from "@/lib/catalog/catalog-product-store";
import { CATALOG_PRODUCT_CATEGORY_LABELS } from "@/lib/catalog/catalog-product-types";
import { MAX_PHOTO_PRODUCTS } from "@/lib/photo-redesign/photo-product-selection";
import { readPhotoEntryPoint } from "@/lib/photo-redesign/photo-redesign-actions";

// `type` et `style` (étape "CONSOLIDATION PRODUIT", points 35/39) : les grandes cartes de l'Espace
// de travail et les inspirations pointent ici avec l'intention déjà exprimée — Plan Studio, Photo
// Studio, ou un style précis — pour qu'un utilisateur atteigne son outil en deux clics. Toute autre
// valeur est ignorée : jamais un paramètre d'URL recopié tel quel dans l'état de l'application.
//
// `produits` (ticket « PARCOURS VENDEUR ») : la liste des produits à mettre en situation, déjà
// sélectionnés à l'ouverture. Ils sont résolus ICI, côté serveur, et UNIQUEMENT parmi les produits
// du compte connecté : un identifiant qui ne lui appartient pas est simplement ignoré, jamais
// affiché — le paramètre d'URL ne peut donc pas servir à lire le catalogue de quelqu'un d'autre.
export default async function NewProjectPage({ searchParams }: { searchParams: Promise<{ type?: string; style?: string; produits?: string; action?: string }> }) {
  const ui = await getTranslations();

  const { type, style, produits, action } = await searchParams;
  const initialMode = type === "photo" ? "photo" : type === "plan" ? "plan" : "choose";
  const initialInspiration = typeof style === "string" && style.length > 0 && style.length <= 40 ? style : null;
  // `action` (ticket « SIMPLIFIER REAL3DRENDER », point 5) : les raccourcis Photo du catalogue
  // d'outils ouvrent Photo Studio avec l'action déjà choisie — « Remplacer un meuble » arrive sur
  // « Changer », « Supprimer un objet » sur « Supprimer », « Changer le sol » sur « Modifier ».
  // Une valeur inconnue ne présélectionne rien (voir readPhotoEntryPoint).
  const initialEntryPoint = readPhotoEntryPoint(action);

  const requestedIds = typeof produits === "string" ? produits.split(",").map((id) => id.trim()).filter(Boolean).slice(0, MAX_PHOTO_PRODUCTS) : [];
  const user = requestedIds.length > 0 ? await getSession() : null;
  const owned = user ? await catalogProductStore.listByOwner(user.userId) : [];
  const initialProducts = requestedIds
    .map((id) => owned.find((product) => product.id === id))
    .filter((product) => product !== undefined && Boolean(product.files.thumbnail))
    .map((product) => product!)
    .map((product) => ({
      source: "user" as const,
      id: product.id,
      name: product.name,
      category: CATALOG_PRODUCT_CATEGORY_LABELS[product.category],
      hasModel: Boolean(product.files.model),
      thumbnail: `/api/catalog/products/${product.id}/files/${encodeURIComponent(product.files.thumbnail as string)}`,
    }));

  // Les formats CAD sont résolus ICI (Server Component) : la disponibilité d'un moteur DWG dépend
  // du serveur, jamais du navigateur — le formulaire ne fait que l'afficher.
  const formats = await resolveArchitectureFormats();
  return <AppShell>
    <BackLink href="/projets" label={ui("Retour aux projets")} />
    {/* A different creation intent starts a different form, including its local photo actions.
        Next preserves client state across query-only navigation unless this identity changes. */}
    <NewProjectForm key={JSON.stringify([initialMode, initialEntryPoint, initialInspiration, requestedIds])} initialMode={initialMode} initialInspiration={initialInspiration} initialProducts={initialProducts} initialEntryPoint={initialEntryPoint} formats={formats} />
  </AppShell>;
}
