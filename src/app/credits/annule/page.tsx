import { getTranslations } from "@/lib/i18n/server";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/ui/PageHeader";
import { BackLink } from "@/components/ui/BackLink";
import { Card } from "@/components/ui/Card";
import { getSession } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

/** Annulation de paiement (point 9) : aucun crédit, aucun débit, rien à régulariser. La
 *  transaction reste « en attente » jusqu'à ce que Stripe signale l'expiration de la session —
 *  elle passe alors « annulée ». Dans tous les cas, zéro crédit. */
export default async function CreditPurchaseCancelledPage() {
  const ui = await getTranslations();

  const user = await getSession();
  if (!user) redirect("/connexion?from=/parametres%3Ftab%3Dcredits");
  return (
    <AppShell>
      <BackLink href="/parametres?tab=credits" label={ui("Retour à mes crédits")} />
      <PageHeader eyebrow={ui("Paiement")} title={ui("Paiement annulé")} description={ui("Vous avez quitté la page de paiement. Aucun montant n'a été prélevé et aucun crédit n'a été ajouté.")} />
      <div className="settings-list">
        <Card className="setting-row"><div><h3>{ui("Rien n'a été débité")}</h3><p>{ui("Votre solde de crédits est inchangé. Vous pouvez relancer l'achat quand vous le souhaitez.")}</p></div></Card>
      </div>
      <p style={{ marginTop: 28 }}><Link href="/parametres?tab=credits" className="button button-primary">{ui("Revenir aux packs")}</Link></p>
    </AppShell>
  );
}
