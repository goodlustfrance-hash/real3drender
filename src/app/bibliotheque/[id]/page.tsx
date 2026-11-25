import { getTranslations } from "@/lib/i18n/server";
import { redirect, notFound } from "next/navigation";
import Link from 'next/link';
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
  const ui = await getTranslations();

  const user = await getSession();
  if (!user) redirect(`/connexion?from=/bibliotheque`);
  const { id } = await params;
  const product = await catalogProductStore.getById(id);
  if (!product) notFound();
  const admin = await isAdminUser(user.userId);
  if (product.ownerId !== user.userId && !admin) notFound();

  return (
    <AppShell>
      <BackLink href="/bibliotheque" label={ui("Retour à la bibliothèque")} />
      <PageHeader eyebrow={ui("Bibliothèque Studio")} title={product.name} translateTitle={false} description={ui("Modifiez les informations, ajoutez des photos ou un modèle 3D.")} />
      {product.ownerId===user.userId&&Boolean(product.files.model)&&<p style={{marginBottom:24}}><Link className="button button-primary" href={`/bibliotheque/atelier?produit=${product.id}`}>{ui("Modifier les cotes et les finitions de ma création 3D ↗")}</Link></p>}
      {product.ownerId===user.userId&&product.files.model&&product.files.model.format!=="obj"&&<p style={{marginBottom:24}}><Link className="button button-secondary" href={`/bibliotheque/mockup?produit=${encodeURIComponent(product.id)}`}>{ui("Créer un visuel de ce produit sur fond transparent ↗")}</Link></p>}
      <CatalogProductEditor product={toPublicCatalogProduct(product)} />
    </AppShell>
  );
}
