import { getTranslations } from "@/lib/i18n/server";
import { requireAdmin } from "@/lib/auth/session";
import { PageHeader } from "@/components/ui/PageHeader";
import { BackLink } from "@/components/ui/BackLink";
import { AdminCreditsManager } from "@/components/admin/AdminCreditsManager";
import { listUsersForAdmin } from "@/lib/auth/users";

// Crédits Real3DRender, côté Super Admin (ticket « CRÉDITS + ESTIMATION DU COÛT IA ») : attribuer,
// retirer, lire le ledger. Le PRIX en crédits de chaque capacité se règle sur /admin/systeme, avec
// les autres réglages appliqués par le serveur — un seul endroit pour la configuration.
//
// requireAdmin() est appelée ici ET dans chaque route appelée par le composant client : masquer
// l'écran ne protège rien, c'est la vérification serveur qui protège.
export async function generateMetadata() { const ui = await getTranslations(); return { title: ui("Crédits — Console Admin") }; }

export default async function AdminCreditsPage() {
  const ui = await getTranslations();

  await requireAdmin();
  const users = (await listUsersForAdmin()).map((user) => ({ id: user.id, email: user.email }));
  return (
    <>
      <BackLink href="/admin" label={ui("Retour au dashboard admin")} />
      <PageHeader eyebrow={ui("Console Admin")} title={ui("Crédits")} description={ui("Solde et historique de chaque compte. Aucun prix n'est inventé : le coût d'une génération vient de la grille définie dans Système, et sans grille, rien n'est débité.")} />
      <AdminCreditsManager users={users} />
    </>
  );
}
