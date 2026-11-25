"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useState } from "react";
import { formatCreditUnitPrice, formatPackPrice, type CreditPack } from "@/lib/billing/credit-packs";
import type { PurchaseView } from "@/lib/billing/billing-handler";

/** Achat de crédits (ticket « PAIEMENT RÉEL + ACHAT DE CRÉDITS », points 3 et 7).
 *
 *  Ce composant n'envoie JAMAIS de montant : le clic ne transmet qu'un `packId`, et c'est le
 *  serveur qui relit le prix et les crédits dans la grille avant d'ouvrir la page de paiement. Un
 *  prix modifié dans le navigateur n'aurait donc aucun effet sur ce qui est facturé.
 *
 *  Aucun prix n'est écrit en dur ici : tout vient de la grille administrable. Sans pack configuré,
 *  l'écran le dit franchement plutôt que d'afficher un tarif d'illustration. */

const STATUS_LABELS: Record<PurchaseView["status"], string> = {
  paid: "Crédité", pending: "En attente", cancelled: "Annulé", failed: "Échoué",
};

export function CreditPurchasePanel({ packs, purchases, payment }: { packs: CreditPack[]; purchases: PurchaseView[]; payment: { available: boolean; mode: "test" | "live" | null } }) {
  const ui = useTranslations();

  const [busyPack, setBusyPack] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function buy(pack: CreditPack) {
    setError(""); setBusyPack(pack.id);
    try {
      const response = await fetch("/api/billing/checkout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ packId: pack.id }) });
      const payload = (await response.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!response.ok || !payload.url) { setError(payload.error ?? "La page de paiement n'a pas pu être ouverte."); setBusyPack(null); return; }
      window.location.assign(payload.url);
    } catch {
      setError("La page de paiement n'a pas pu être ouverte.");
      setBusyPack(null);
    }
  }

  return <div className="credit-purchase">
    {error && <p className="upload-error" role="alert">{ui(error)}</p>}

    {packs.length === 0
      ? <div className="empty-state"><h3>{ui("Aucun pack disponible")}</h3><p>{ui("Les packs de crédits sont configurés par Real3DRender. Aucun n'est proposé à la vente pour l'instant.")}</p></div>
      : <>
        {!payment.available && <p className="form-notice" role="status">{ui("Le paiement n'est pas encore actif sur cet environnement : les packs sont visibles, mais l'achat n'est pas possible.")}</p>}
        {payment.mode === "test" && <p className="form-notice" role="status">{ui("Paiement en mode TEST : aucune somme réelle n'est encaissée.")}</p>}
        <div className="pack-grid">
          {packs.map((pack) => (
            <article className="card pack-card" key={pack.id} data-pack-id={pack.id}>
              {pack.badge && <span className="pack-badge">{ui(pack.badge)}</span>}
              <h3>{pack.name}</h3>
              <p className="pack-credits" data-pack-credits={pack.credits}>{ui(pack.credits.toLocaleString(ui.formatLocale))} <span>{ui("crédits")}</span></p>
              <p className="pack-price" data-pack-price={pack.priceCents}>{ui(formatPackPrice(pack.priceCents, pack.currency))}</p>
              {formatCreditUnitPrice(pack) && <p className="pack-unit">{ui(formatCreditUnitPrice(pack))}</p>}
              {pack.description && <p className="pack-description">{ui(pack.description)}</p>}
              <button type="button" className="button button-primary pack-buy" disabled={!payment.available || busyPack !== null} onClick={() => void buy(pack)}>
                {ui(busyPack === pack.id ? "Ouverture du paiement…" : "Acheter")}
              </button>
            </article>
          ))}
        </div>
      </>}

    <div className="subhead" style={{ marginTop: 36 }}><h2>{ui("Achats")}</h2><p>{ui("Vos paiements — distincts de l'historique des crédits ci-dessous.")}</p></div>
    <div className="card setting-row" style={{ flexDirection: "column", alignItems: "stretch" }}>
      {purchases.length === 0
        ? <p className="page-description" style={{ margin: 0 }}>{ui("Aucun achat pour l'instant.")}</p>
        : <div className="credit-scroll"><table className="credit-table purchase-table">
          <thead><tr><th>{ui("Date")}</th><th>{ui("Pack")}</th><th style={{ textAlign: "right" }}>{ui("Crédits")}</th><th style={{ textAlign: "right" }}>{ui("Montant")}</th><th>{ui("Statut")}</th><th>{ui("Référence")}</th></tr></thead>
          <tbody>
            {purchases.map((purchase) => (
              <tr key={purchase.id} data-purchase-status={purchase.status}>
                <td>{ui(new Date(purchase.date).toLocaleString(ui.formatLocale, { dateStyle: "short", timeStyle: "short" }))}</td>
                <td>{ui(purchase.packName)}{purchase.mode === "test" ? <small>{ui("mode test")}</small> : null}</td>
                <td className="credit-amount">{ui(purchase.status === "paid" ? `+${purchase.credits}` : purchase.credits)}</td>
                <td className="credit-amount">{ui(formatPackPrice(purchase.amountCents, purchase.currency as CreditPack["currency"]))}</td>
                <td><span className={`badge ${purchase.status === "paid" ? "badge-green" : purchase.status === "pending" ? "badge-warm" : "badge-neutral"}`}>{ui(STATUS_LABELS[purchase.status])}</span></td>
                <td className="purchase-reference">{ui(purchase.reference)}</td>
              </tr>
            ))}
          </tbody>
        </table></div>}
    </div>
  </div>;
}
