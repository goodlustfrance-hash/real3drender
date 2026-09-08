import { redirect, notFound } from "next/navigation";
import { BackLink } from "@/components/ui/BackLink";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/ui/PageHeader";
import { getSession } from "@/lib/auth/session";
import { isAdminUser } from "@/lib/auth/users";
import { catalogProductStore } from "@/lib/catalog/catalog-product-store";
import { toPublicCatalogProduct } from "@/lib/catalog/catalog-product-types";
import { CatalogProductEditor } from "@/components/catalog/CatalogProductEditor";

// Ownership vérifié ICI (page) : un produit d'un autre utilisateur renvoie 404, jamais une fuite
// d'existence (même principe que /projets/[id]) — l'admin reste la seule exception explicite.
export default async function EditCatalogProductPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getSession();
  if (!user) redirect(`/connexion?from=/bibliotheque`);
  const { id } = await params;
  const product = await catalogProductStore.getById(id);
  if (!product) notFound();
  const admin = await isAdminUser(user.userId);
  if (product.ownerId !== user.userId && !admin) notFound();

  return (
    <AppShell>
      <BackLink href="/bibliotheque" label="Retour à la bibliothèque" />
      <PageHeader eyebrow="Bibliothèque Studio" title={product.name} description="Modifiez les informations, ajoutez des photos ou un modèle 3D." />
      <CatalogProductEditor product={toPublicCatalogProduct(product)} />
    </AppShell>
  );
}
