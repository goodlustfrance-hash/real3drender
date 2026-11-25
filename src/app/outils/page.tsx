import { GraphicFeatures } from "@/components/workspace/GraphicFeatures";
import { getTranslations } from "@/lib/i18n/server";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/ui/PageHeader";
import { ToolBrowser } from "@/components/workspace/ToolBrowser";
import { TOOL_CATALOG, TOOL_FAMILIES, type ToolFamily } from "@/lib/workspace/tool-catalog";

// "Explorer les outils Real3DRender" (étape "CONSOLIDATION PRODUIT", point 7) : une seule page qui
// nomme TOUT ce que la plateforme sait faire, groupé par famille et réellement cliquable. Chaque
// entrée mène à l'outil correspondant — jamais une carte décorative.
export default async function ToolsPage({ searchParams }: { searchParams: Promise<{ famille?: string }> }) {
  const ui = await getTranslations();

  // ?famille=… : les vignettes de familles de l'Espace de travail (point 8) ouvrent cette page DÉJÀ
  // filtrée. Une valeur inconnue est simplement ignorée — jamais un filtre vide sans explication.
  const { famille } = await searchParams;
  const initialFamily = TOOL_FAMILIES.find((item) => item === famille) as ToolFamily | undefined;
  return <AppShell>
    <PageHeader eyebrow={ui("Explorer")} title={ui("Les outils Real3DRender")} description={ui("{0} outils pour créer, personnaliser et présenter : plans, meubles 3D, couleurs, logos, rendus, PDF et vidéo.", TOOL_CATALOG.length)} />
    <GraphicFeatures compact />
    <section id="catalogue-outils" style={{ scrollMarginTop: 100 }} aria-labelledby="catalogue-title">
      <h2 id="catalogue-title">{ui("Tous les outils, à votre rythme")}</h2>
      <ToolBrowser initialFamily={initialFamily ?? null} />
    </section>
  </AppShell>;
}
