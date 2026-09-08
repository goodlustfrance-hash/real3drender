import { PageHeader } from "@/components/ui/PageHeader";
import { BackLink } from "@/components/ui/BackLink";
import { AdminBillingManager } from "@/components/admin/AdminBillingManager";
import { billingStore } from "@/lib/billing/billing-store";
import { emailForUser } from "@/lib/billing/billing-deps";
import { toPurchaseView } from "@/lib/billing/billing-handler";
import { stripeStatus } from "@/lib/billing/stripe";

export const dynamic = "force-dynamic";

export default async function AdminBillingPage() {
  const [packs, purchases] = await Promise.all([billingStore.listPacks(), billingStore.listPurchases()]);
  const transactions = await Promise.all(purchases.map(async (purchase) => ({
    ...toPurchaseView(purchase),
    user: (await emailForUser(purchase.userId).catch(() => null)) ?? purchase.userId,
    creditedAt: purchase.creditedAt ?? null,
  })));
  const paid = transactions.filter((transaction) => transaction.status === "paid");
  return (
    <>
      <BackLink href="/admin" label="Retour au dashboard admin" />
      <PageHeader
        eyebrow="Console Admin"
        title="Facturation"
        description={`${packs.length} pack${packs.length > 1 ? "s" : ""} configuré${packs.length > 1 ? "s" : ""} · ${paid.length} paiement${paid.length > 1 ? "s" : ""} confirmé${paid.length > 1 ? "s" : ""}. Les clés Stripe restent dans l'environnement du serveur — aucune n'est affichée ici.`}
      />
      <AdminBillingManager initialPacks={packs} initialTransactions={transactions} stripe={stripeStatus()} />
    </>
  );
}
