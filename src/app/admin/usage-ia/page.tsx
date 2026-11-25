import { getTranslations } from "@/lib/i18n/server";
import { PageHeader } from "@/components/ui/PageHeader";
import { BackLink } from "@/components/ui/BackLink";
import { Card } from "@/components/ui/Card";
import { getAdminUsageSummary } from "@/lib/admin/admin-stats";
import { currentQuotaLimits } from "@/lib/quota/quota-store";

const CAPABILITY_LABELS: Record<string, string> = { "plan-analysis": "Analyses de plans", imagine: "Imagine", "image-render": "Rendus image", "photo-redesign": "Photo Studio", video: "Vidéos" };

export default async function AdminAiUsagePage() {
  const ui = await getTranslations();

  const usage = await getAdminUsageSummary();
  const limits = currentQuotaLimits();
  return (
    <>
      <BackLink href="/admin" label={ui("Retour au dashboard admin")} />
      <PageHeader eyebrow={ui("Console Admin")} title={ui("Usage IA")} description={ui("Demandes comptabilisées dans les quotas mensuels, période {0}. Une tentative peut être comptée même si le fournisseur échoue.", usage.period)} />
      <div className="settings-list">
        {Object.entries(usage.totals).map(([capability, total]) => (
          <Card className="setting-row" key={capability}>
            <div><h3>{ui(CAPABILITY_LABELS[capability] ?? capability)}</h3><p>{total} {ui(" appel")}{ui(total > 1 ? "s" : "")} {ui(" comptabilisé")}{ui(total > 1 ? "s" : "")} {ui(" ce mois-ci (limite par défaut ")}{limits[capability as keyof typeof limits]}{ui("/utilisateur/mois)")}</p></div>
          </Card>
        ))}
      </div>
      <p className="page-description" style={{ marginTop: 30, maxWidth: 640 }}>{ui("Le coût comptabilisé par appel (costUsd) n'est journalisé que dans les logs applicatifs (PM2, quand AI_CALL_LOG=1) et n'est jamais persisté de façon agrégeable — aucun coût total n'est donc inventé ici, seulement des compteurs d'usage comptabilisés.")}</p>
    </>
  );
}
