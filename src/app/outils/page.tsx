import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/ui/PageHeader";
import { ToolBrowser } from "@/components/workspace/ToolBrowser";
import { TOOL_CATALOG, TOOL_FAMILIES, type ToolFamily } from "@/lib/workspace/tool-catalog";

// "Explorer les outils Real3DRender" (étape "CONSOLIDATION PRODUIT", point 7) : une seule page qui
// nomme TOUT ce que la plateforme sait faire, groupé par famille et réellement cliquable. Chaque
// entrée mène à l'outil correspondant — jamais une carte décorative.
export default async function ToolsPage({ searchParams }: { searchParams: Promise<{ famille?: string }> }) {
  // ?famille=… : les vignettes de familles de l'Espace de travail (point 8) ouvrent cette page DÉJÀ
  // filtrée. Une valeur inconnue est simplement ignorée — jamais un filtre vide sans explication.
  const { famille } = await searchParams;
  const initialFamily = TOOL_FAMILIES.find((item) => item === famille) as ToolFamily | undefined;
  return <AppShell>
    <PageHeader eyebrow="Explorer" title="Les outils Real3DRender" description={`${TOOL_CATALOG.length} outils, de l'import du plan à la vidéo — architecture, intérieur, photo, extérieur, rendu et vidéo.`} />
    <ToolBrowser initialFamily={initialFamily ?? null} />
  </AppShell>;
}
