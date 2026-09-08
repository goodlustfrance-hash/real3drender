import { PageHeader } from "@/components/ui/PageHeader";
import { BackLink } from "@/components/ui/BackLink";
import { Card } from "@/components/ui/Card";
import { getAdminUsageSummary } from "@/lib/admin/admin-stats";
import { currentQuotaLimits } from "@/lib/quota/quota-store";

const CAPABILITY_LABELS: Record<string, string> = { "plan-analysis": "Analyses de plans", imagine: "Imagine", "image-render": "Rendus image", "photo-redesign": "Photo Studio", video: "Vidéos" };

export default async function AdminAiUsagePage() {
  const usage = await getAdminUsageSummary();
  const limits = currentQuotaLimits();
  return (
    <>
      <BackLink href="/admin" label="Retour au dashboard admin" />
      <PageHeader eyebrow="Console Admin" title="Usage IA" description={`Compteurs d'appels réels agrégés, période ${usage.period}.`} />
      <div className="settings-list">
        {Object.entries(usage.totals).map(([capability, total]) => (
          <Card className="setting-row" key={capability}>
            <div><h3>{CAPABILITY_LABELS[capability] ?? capability}</h3><p>{total} appel{total > 1 ? "s" : ""} réel{total > 1 ? "s" : ""} ce mois-ci (limite {limits[capability as keyof typeof limits]}/utilisateur/mois)</p></div>
          </Card>
        ))}
      </div>
      <p className="page-description" style={{ marginTop: 30, maxWidth: 640 }}>Le coût réel par appel (costUsd) n&apos;est journalisé que dans les logs applicatifs (PM2, quand AI_CALL_LOG=1) et n&apos;est jamais persisté de façon agrégeable — aucun coût total n&apos;est donc inventé ici, seulement des compteurs d&apos;usage réels.</p>
    </>
  );
}
