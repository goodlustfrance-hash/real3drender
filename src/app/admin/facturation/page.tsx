import { getTranslations } from "@/lib/i18n/server";
import { PageHeader } from "@/components/ui/PageHeader";
import { BackLink } from "@/components/ui/BackLink";
import { AdminBillingManager } from "@/components/admin/AdminBillingManager";
import { billingStore } from "@/lib/billing/billing-store";
import { emailForUser } from "@/lib/billing/billing-deps";
import { toPurchaseView } from "@/lib/billing/billing-handler";
import { stripeStatus } from "@/lib/billing/stripe";

export const dynamic = "force-dynamic";

export default async function AdminBillingPage() {
  const ui = await getTranslations();

  const [packs, purchases] = await Promise.all([billingStore.listPacks(), billingStore.listPurchases()]);
  const transactions = await Promise.all(purchases.map(async (purchase) => ({
    ...toPurchaseView(purchase),
    user: (await emailForUser(purchase.userId).catch(() => null)) ?? purchase.userId,
    creditedAt: purchase.creditedAt ?? null,
  })));
  const paid = transactions.filter((transaction) => transaction.status === "paid");
  return (
    <>
      <BackLink href="/admin" label={ui("Retour au dashboard admin")} />
      <PageHeader
        eyebrow={ui("Console Admin")}
        title={ui("Facturation")}
        description={ui("{0} pack{1} configuré{2} · {3} paiement{4} confirmé{5}. Les clés Stripe restent dans l'environnement du serveur — aucune n'est affichée ici.", packs.length, packs.length > 1 ? "s" : "", packs.length > 1 ? "s" : "", paid.length, paid.length > 1 ? "s" : "", paid.length > 1 ? "s" : "")}
      />
      <AdminBillingManager initialPacks={packs} initialTransactions={transactions} stripe={stripeStatus()} />
    </>
  );
}
