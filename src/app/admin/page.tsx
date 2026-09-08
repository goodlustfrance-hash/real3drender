import Link from "next/link";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card } from "@/components/ui/Card";
import { getAdminOverview, getAdminUsageSummary, getSystemStatus } from "@/lib/admin/admin-stats";
import { formatBytes } from "@/lib/account-usage";

const QUOTA_LABELS: Record<string, string> = { "plan-analysis": "Analyses de plans", imagine: "Imagine", "image-render": "Rendus image", "photo-redesign": "Photo Studio", video: "Vidéos" };

export default async function AdminDashboardPage() {
  const [overview, usage] = await Promise.all([getAdminOverview(), getAdminUsageSummary()]);
  const system = getSystemStatus();
  return (
    <>
      <PageHeader eyebrow="Console Admin" title="Dashboard admin" description="Vue d'ensemble réelle de la plateforme — comptes, projets, usage et configuration." />
      <div className="stats-grid">
        <Link href="/admin/utilisateurs" className="card stat-card stat-card-link"><p>Utilisateurs</p><strong className="stat-value">{overview.userCount}</strong><div className="stat-foot"><span>comptes réels</span><span>→</span></div></Link>
        <Link href="/admin/projets" className="card stat-card stat-card-link"><p>Projets</p><strong className="stat-value">{overview.projectCount}</strong><div className="stat-foot"><span>tous utilisateurs</span><span>→</span></div></Link>
        <Card className="stat-card"><p>Stockage total</p><strong className="stat-value">{formatBytes(overview.storageBytes)}</strong><div className="stat-foot"><span>rendus, vidéos, plans</span></div></Card>
      </div>

      <div className="subhead"><h2>Usage IA ce mois-ci ({usage.period})</h2><Link href="/admin/usage-ia" className="text-link">Détails ↗</Link></div>
      <div className="settings-list" style={{ marginBottom: 50 }}>
        {Object.entries(usage.totals).map(([capability, total]) => <Card className="setting-row" key={capability}><div><h3>{QUOTA_LABELS[capability] ?? capability}</h3><p>{total} appel{total > 1 ? "s" : ""} réel{total > 1 ? "s" : ""}</p></div></Card>)}
      </div>

      <div className="subhead"><h2>Système</h2><Link href="/admin/systeme" className="text-link">Détails ↗</Link></div>
      <div className="settings-list">
        <Card className="setting-row"><div><h3>Resend (emails)</h3><p>{system.resendConfigured ? "Configuré" : "Non configuré"}</p></div><span className={`badge ${system.resendConfigured ? "badge-green" : "badge-neutral"}`}>{system.resendConfigured ? "OK" : "—"}</span></Card>
        <Card className="setting-row"><div><h3>Analyse de plan</h3><p>{system.planAnalysisConfigured ? "Configuré" : "Non configuré"}</p></div><span className={`badge ${system.planAnalysisConfigured ? "badge-green" : "badge-neutral"}`}>{system.planAnalysisConfigured ? "OK" : "—"}</span></Card>
        <Card className="setting-row"><div><h3>Video Studio</h3><p>{system.videoConfigured ? "Configuré" : "Non configuré"}</p></div><span className={`badge ${system.videoConfigured ? "badge-green" : "badge-neutral"}`}>{system.videoConfigured ? "OK" : "—"}</span></Card>
      </div>
    </>
  );
}
