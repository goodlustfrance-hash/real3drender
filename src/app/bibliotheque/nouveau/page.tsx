import { getTranslations } from "@/lib/i18n/server";
import { redirect } from "next/navigation";
import Link from 'next/link';
import { BackLink } from "@/components/ui/BackLink";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/ui/PageHeader";
import { getSession } from "@/lib/auth/session";
import { CatalogProductEditor } from "@/components/catalog/CatalogProductEditor";

export default async function NewCatalogProductPage() {
  const ui = await getTranslations();

  const user = await getSession();
  if (!user) redirect("/connexion?from=/bibliotheque/nouveau");
  return (
    <AppShell>
      <BackLink href="/bibliotheque" label={ui("Retour à la bibliothèque")} />
      <PageHeader eyebrow={ui("Bibliothèque Studio")} title={ui("Ajouter un produit")} description={ui("Photos, modèle 3D et informations pourront être complétés juste après la création.")} />
      <p style={{marginBottom:24}}><Link href="/bibliotheque/atelier" className="button button-secondary">{ui("Créer mon objet 3D à partir de mesures ou d’un croquis ↗")}</Link></p>
      <CatalogProductEditor />
    </AppShell>
  );
}
