import { getTranslations } from "@/lib/i18n/server";
import { requireAdmin } from "@/lib/auth/session";
import { PageHeader } from "@/components/ui/PageHeader";
import { BackLink } from "@/components/ui/BackLink";
import { getProviderConfigStatuses, listProviderAudit } from "@/lib/ai-guard/provider-config-store";
import { providersForCapability } from "@/lib/ai-guard/provider-catalog";
import { AdminProvidersManager } from "@/components/admin/AdminProvidersManager";

// Étape "PASSE PRODUIT MAJEURE", point 1A/1B : configuration RÉELLE des fournisseurs IA depuis
// l'UI — clé plateforme (super_admin, s'applique à tout le monde) et clé personnelle (l'admin
// courant, prioritaire sur la clé plateforme pour SON propre usage). Lecture initiale faite
// directement côté serveur (même principe que /admin/usage-ia) : la clé en clair n'existe jamais
// dans ce composant serveur non plus, voir getProviderConfigStatuses (masque uniquement).
export default async function AdminProvidersPage() {
  const ui = await getTranslations();

  const admin = await requireAdmin();
  // Le catalogue réel par capacité accompagne les statuts (même forme que la réponse de la route) :
  // l'UI ne recopie plus de liste de fournisseurs.
  const statuses = getProviderConfigStatuses(admin.userId).map((status) => ({ ...status, providers: providersForCapability(status.capability).map((choice) => ({ id: choice.id, name: choice.name })) }));
  const audit = listProviderAudit(20);
  return (
    <>
      <BackLink href="/admin" label={ui("Retour au dashboard admin")} />
      <PageHeader eyebrow={ui("Console Admin")} title={ui("Providers & Clés API")} description={ui("Configurez les fournisseurs IA depuis l'interface — jamais besoin de modifier le .env ni de redémarrer le serveur. Une clé n'est jamais affichée en clair une fois enregistrée.")} />
      <AdminProvidersManager initialStatuses={statuses} initialAudit={audit} currentUserId={admin.userId} />
    </>
  );
}
