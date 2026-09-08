import { PageHeader } from "@/components/ui/PageHeader";
import { BackLink } from "@/components/ui/BackLink";
import { portfolioStore } from "@/lib/portfolio/portfolio-store";
import { AdminPortfolioManager } from "@/components/admin/AdminPortfolioManager";

export default async function AdminPortfolioPage() {
  const items = await portfolioStore.listAll();
  return (
    <>
      <BackLink href="/admin" label="Retour au dashboard admin" />
      <PageHeader eyebrow="Console Admin" title="Portfolio" description="Galerie publique /portfolio et section homepage — jamais un média utilisateur publié automatiquement." />
      <AdminPortfolioManager initial={items} />
    </>
  );
}
