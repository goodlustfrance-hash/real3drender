import { requireAdmin } from "@/lib/auth/session";
import { PageHeader } from "@/components/ui/PageHeader";
import { BackLink } from "@/components/ui/BackLink";
import { Card } from "@/components/ui/Card";
import { getAdminOverview, getSystemStatus } from "@/lib/admin/admin-stats";
import { formatBytes } from "@/lib/account-usage";
import { STORAGE_QUOTA_BYTES } from "@/lib/quota/quota-store";
import { AdminSystemSettings } from "@/components/admin/AdminSystemSettings";
import { loadPlatformSettingsPayload } from "@/lib/admin/platform-settings-deps";
import type { SystemSettingsPayload } from "@/components/admin/AdminSystemSettings";
import { cadEngineStatus } from "@/lib/cad/cad-registry";

// Ticket « SUPER ADMIN CONFIGURATION ÉDITABLE » : cet écran n'affiche plus des statuts « Configuré »
// en lecture seule, il MODIFIE réellement la configuration appliquée par le serveur (voir
// platform-settings.ts). L'état initial est chargé par la MÊME route que les rafraîchissements du
// composant client — une seule autorité, jamais deux calculs parallèles qui pourraient diverger.
// Aucune clé API en clair ne traverse ce composant serveur : la route ne renvoie que des masques.
export default async function AdminSystemPage() {
  await requireAdmin();
  const version = getSystemStatus().appVersion;
  const [overview, settings, cad] = await Promise.all([getAdminOverview(), loadPlatformSettingsPayload() as Promise<SystemSettingsPayload>, cadEngineStatus()]);
  return (
    <>
      <BackLink href="/admin" label="Retour au dashboard admin" />
      <PageHeader eyebrow="Console Admin" title="Système" description="Configuration réellement appliquée par le serveur. Une clé API n'est jamais affichée : seulement son statut, son remplacement, son test et sa suppression." />
      <AdminSystemSettings initial={settings} />
      {/* Import CAD (ticket « IMPORT CAD INDÉPENDANT ») : l'état RÉEL des moteurs installés sur ce
         serveur, adapter par adapter, avec le lieu de traitement. La confidentialité est une
         information de premier plan : un moteur qui envoie le fichier du client chez un tiers est
         signalé comme tel, et les moteurs locaux passent toujours en premier. */}
      <p className="eyebrow" style={{ marginTop: 36 }}>Import CAD</p>
      <div className="settings-list" data-section="cad-engines">
        <Card className="setting-row">
          <div>
            <h3>Moteur DWG actif</h3>
            <p>{cad.activeDwgEngine
              ? `${cad.adapters.find((adapter) => adapter.id === cad.activeDwgEngine)?.label ?? cad.activeDwgEngine}${cad.externalProcessing ? " — ce moteur transmet le fichier à un service externe" : " — traitement entièrement local"}`
              : "Aucun. Les fichiers DWG sont refusés avec la marche à suivre ; DXF reste importable nativement."}
              {cad.preferredDwgEngine && cad.preferredDwgEngine !== cad.activeDwgEngine ? ` · Moteur demandé par CAD_DWG_ENGINE (${cad.preferredDwgEngine}) indisponible : l'ordre par défaut s'applique.` : ""}</p>
          </div>
          <span className={`badge ${cad.activeDwgEngine ? (cad.externalProcessing ? "badge-warm" : "badge-green") : "badge-neutral"}`} data-field="dwg-engine">{cad.activeDwgEngine ?? "aucun"}</span>
        </Card>
        {cad.adapters.map((adapter) => (
          <Card key={adapter.id} className="setting-row" data-cad-adapter={adapter.id} data-available={adapter.available} data-processing={adapter.processing}>
            <div>
              <h3>{adapter.label}</h3>
              <p>{adapter.reason ?? adapter.capabilities.join(" · ")}</p>
              {adapter.reason && <p style={{ opacity: .72 }}>{adapter.capabilities.join(" · ")}</p>}
            </div>
            <span className="badge badge-neutral">{adapter.processing === "local" ? "Traitement local" : "Service externe"}</span>
            <span className={`badge ${adapter.available ? "badge-green" : "badge-neutral"}`}>{adapter.available ? "Disponible" : "Non activé"}</span>
          </Card>
        ))}
        <Card className="setting-row"><div><h3>Formats importables aujourd&apos;hui</h3><p>Un format absent de cette liste est refusé par le serveur, jamais accepté puis échoué en silence.</p></div><span className="badge badge-neutral" data-field="cad-formats">{cad.availableFormats.length > 0 ? cad.availableFormats.join(", ") : "aucun"}</span></Card>
      </div>

      <p className="eyebrow" style={{ marginTop: 36 }}>État du déploiement</p>
      <div className="settings-list">
        <Card className="setting-row"><div><h3>Stockage total utilisé</h3><p>Tous utilisateurs confondus</p></div><span className="badge badge-neutral">{formatBytes(overview.storageBytes)} / {formatBytes(STORAGE_QUOTA_BYTES * overview.userCount || STORAGE_QUOTA_BYTES)}</span></Card>
        <Card className="setting-row"><div><h3>Version de l&apos;application</h3><p>package.json</p></div><span className="badge badge-neutral">{version ?? "inconnue"}</span></Card>
      </div>
    </>
  );
}
