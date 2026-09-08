import { redirect } from "next/navigation";
import { BackLink } from "@/components/ui/BackLink";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/ui/PageHeader";
import { getSession } from "@/lib/auth/session";
import { CatalogProductEditor } from "@/components/catalog/CatalogProductEditor";

export default async function NewCatalogProductPage() {
  const user = await getSession();
  if (!user) redirect("/connexion?from=/bibliotheque/nouveau");
  return (
    <AppShell>
      <BackLink href="/bibliotheque" label="Retour à la bibliothèque" />
      <PageHeader eyebrow="Bibliothèque Studio" title="Ajouter un produit" description="Photos, modèle 3D et informations pourront être complétés juste après la création." />
      <CatalogProductEditor />
    </AppShell>
  );
}
