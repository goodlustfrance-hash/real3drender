import { AiConnectionPanel } from '@/components/ai/AiConnectionCheck';
import { getTranslations } from "@/lib/i18n/server";
import Link from "next/link";
import { Icon } from "@/components/ui/Icon";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card } from "@/components/ui/Card";
import { getAdminOverview, getAdminUsageSummary, getSystemStatus } from "@/lib/admin/admin-stats";
import { formatBytes } from "@/lib/account-usage";

const QUOTA_LABELS: Record<string, string> = { "plan-analysis": "Analyses de plans", imagine: "Imagine", "image-render": "Rendus image", "photo-redesign": "Photo Studio", video: "Vidéos" };

export default async function AdminDashboardPage() {
  const ui = await getTranslations();

  const [overview, usage] = await Promise.all([getAdminOverview(), getAdminUsageSummary()]);
  const system = getSystemStatus();
  return (
    <>
      <PageHeader eyebrow={ui("Console Admin")} title={ui("Pilotez votre studio.")} description={ui("Les chiffres essentiels et les actions utiles, au même endroit.")} />
      <section className="admin-quick-actions" aria-label={ui("Actions rapides")}>
        <Link href="/admin/utilisateurs"><Icon name="user" size={24} /><span><strong>{ui("Accompagner vos utilisateurs")}</strong><small>{ui("Comptes, clés et quotas individuels")}</small></span><Icon name="arrow-right" size={18} /></Link>
        <Link href="/admin/catalogue"><Icon name="library" size={24} /><span><strong>{ui("Enrichir le catalogue")}</strong><small>{ui("Produits, collections et publication")}</small></span><Icon name="arrow-right" size={18} /></Link>
        <Link href="/admin/usage-ia"><Icon name="sparkle" size={24} /><span><strong>{ui("Suivre les générations")}</strong><small>{ui("Usage IA et crédits")}</small></span><Icon name="arrow-right" size={18} /></Link>
      </section>
      <AiConnectionPanel />
      <div className="stats-grid">
        <Link href="/admin/utilisateurs" className="card stat-card stat-card-link"><p>{ui("Utilisateurs")}</p><strong className="stat-value">{overview.userCount}</strong><div className="stat-foot"><span>{ui("comptes réels")}</span><span>→</span></div></Link>
        <Link href="/admin/projets" className="card stat-card stat-card-link"><p>{ui("Projets")}</p><strong className="stat-value">{overview.projectCount}</strong><div className="stat-foot"><span>{ui("tous utilisateurs")}</span><span>→</span></div></Link>
        <Card className="stat-card"><p>{ui("Stockage total")}</p><strong className="stat-value">{ui(formatBytes(overview.storageBytes))}</strong><div className="stat-foot"><span>{ui("rendus, vidéos, plans")}</span></div></Card>
      </div>

      <div className="subhead"><h2>{ui("Usage IA ce mois-ci (")}{ui(usage.period)})</h2><Link href="/admin/usage-ia" className="text-link">{ui("Détails ↗")}</Link></div>
      <div className="settings-list" style={{ marginBottom: 50 }}>
        {Object.entries(usage.totals).map(([capability, total]) => <Card className="setting-row" key={capability}><div><h3>{ui(QUOTA_LABELS[capability] ?? capability)}</h3><p>{ui("Demandes comptabilisées : {0}", total)}</p></div></Card>)}
      </div>

      <div className="subhead"><h2>{ui("Système")}</h2><Link href="/admin/systeme" className="text-link">{ui("Détails ↗")}</Link></div>
      <div className="settings-list">
        <Card className="setting-row"><div><h3>{ui("Resend (emails)")}</h3><p>{ui(system.resendConfigured ? "Configuré" : "Non configuré")}</p></div><span className={`badge ${system.resendConfigured ? "badge-green" : "badge-neutral"}`}>{ui(system.resendConfigured ? "OK" : "—")}</span></Card>
        <Card className="setting-row"><div><h3>{ui("Analyse de plan")}</h3><p>{ui(system.planAnalysisConfigured ? "Configuré" : "Non configuré")}</p></div><span className={`badge ${system.planAnalysisConfigured ? "badge-green" : "badge-neutral"}`}>{ui(system.planAnalysisConfigured ? "OK" : "—")}</span></Card>
        <Card className="setting-row"><div><h3>{ui("Video Studio")}</h3><p>{ui(system.videoConfigured ? "Configuré" : "Non configuré")}</p></div><span className={`badge ${system.videoConfigured ? "badge-green" : "badge-neutral"}`}>{ui(system.videoConfigured ? "OK" : "—")}</span></Card>
      </div>
    </>
  );
}
