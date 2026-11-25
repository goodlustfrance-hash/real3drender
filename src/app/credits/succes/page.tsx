import { getTranslations } from "@/lib/i18n/server";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/ui/PageHeader";
import { BackLink } from "@/components/ui/BackLink";
import { Card } from "@/components/ui/Card";
import { getSession } from "@/lib/auth/session";
import { billingStore } from "@/lib/billing/billing-store";
import { resolveStripe } from "@/lib/billing/billing-deps";
import { creditStore } from "@/lib/credits/credit-store";
import { reconcilePurchaseWithProvider } from "@/lib/billing/purchase-service";
import { formatPackPrice } from "@/lib/billing/credit-packs";
import type { CreditPack } from "@/lib/billing/credit-packs";

export const dynamic = "force-dynamic";

/** Retour de paiement (ticket « PAIEMENT RÉEL », point 4).
 *
 *  Cette page N'ATTRIBUE RIEN par elle-même. Elle ne fait que MONTRER l'état réel de la
 *  transaction. Si le webhook n'est pas encore passé, elle demande au serveur d'aller vérifier
 *  l'état auprès de Stripe — c'est le serveur qui constate le paiement, jamais le fait d'être
 *  arrivé sur cette URL. Un identifiant de session inventé ne produit donc rien, et une session
 *  appartenant à quelqu'un d'autre n'est même pas affichée. */
export default async function CreditPurchaseSuccessPage({ searchParams }: { searchParams: Promise<{ session?: string }> }) {
  const ui = await getTranslations();

  const user = await getSession();
  if (!user) redirect("/connexion?from=/parametres%3Ftab%3Dcredits");
  const sessionId = (await searchParams).session;

  let purchase = sessionId ? await billingStore.getPurchase(sessionId) : null;
  if (purchase && purchase.userId !== user.userId) purchase = null;
  if (purchase && purchase.status !== "paid") {
    const stripe = resolveStripe();
    if (stripe) {
      await reconcilePurchaseWithProvider({ billing: billingStore, credits: creditStore, stripe: stripe.client }, purchase.id).catch(() => undefined);
      purchase = await billingStore.getPurchase(purchase.id);
    }
  }
  const balance = (await creditStore.get(user.userId)).balance;

  return (
    <AppShell>
      <BackLink href="/parametres?tab=credits" label={ui("Retour à mes crédits")} />
      <PageHeader
        eyebrow={ui("Paiement")}
        title={ui(purchase?.status === "paid" ? "Merci — vos crédits sont ajoutés." : "Paiement reçu")}
        description={ui(purchase?.status === "paid"
          ? "Le paiement a été confirmé par notre serveur et les crédits sont inscrits à votre solde."
          : "Le paiement est en cours de confirmation. Vos crédits seront ajoutés dès que notre serveur aura reçu la confirmation — vous n'avez rien d'autre à faire.")}
      />
      <div className="settings-list">
        <Card className="setting-row"><div><h3>{ui("Solde actuel")}</h3><p>{ui(balance.toLocaleString(ui.formatLocale))} {ui(" crédits")}</p></div></Card>
        {purchase && <>
          <Card className="setting-row"><div><h3>{ui(purchase.packName)}</h3><p>{ui(purchase.credits.toLocaleString(ui.formatLocale))} {ui(" crédits · ")}{ui(formatPackPrice(purchase.amountCents, purchase.currency as CreditPack["currency"]))}{ui(purchase.mode === "test" ? " · mode test" : "")}</p></div>
            <span className={`badge ${purchase.status === "paid" ? "badge-green" : "badge-warm"}`}>{ui(purchase.status === "paid" ? "Crédité" : "En attente")}</span></Card>
          <Card className="setting-row"><div><h3>{ui("Référence de paiement")}</h3><p>{purchase.paymentReference ?? purchase.id}</p></div></Card>
        </>}
        {!purchase && <Card className="setting-row"><div><h3>{ui("Transaction introuvable")}</h3><p>{ui("Aucune transaction ne correspond à ce retour pour votre compte. Si vous avez été débité, contactez-nous avec la date et le montant.")}</p></div></Card>}
      </div>
      <p style={{ marginTop: 28 }}><Link href="/parametres?tab=credits" className="button button-secondary">{ui("Voir mes crédits")}</Link></p>
    </AppShell>
  );
}
