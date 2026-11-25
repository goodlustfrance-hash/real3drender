import { getTranslations } from "@/lib/i18n/server";
import { PageHeader } from "@/components/ui/PageHeader";
import { BackLink } from "@/components/ui/BackLink";
import { portfolioStore } from "@/lib/portfolio/portfolio-store";
import { AdminPortfolioManager } from "@/components/admin/AdminPortfolioManager";

export default async function AdminPortfolioPage() {
  const ui = await getTranslations();

  const items = await portfolioStore.listAll();
  return (
    <>
      <BackLink href="/admin" label={ui("Retour au dashboard admin")} />
      <PageHeader eyebrow={ui("Console Admin")} title={ui("Portfolio")} description={ui("Galerie publique /portfolio et section homepage — jamais un média utilisateur publié automatiquement.")} />
      <AdminPortfolioManager initial={items} />
    </>
  );
}
