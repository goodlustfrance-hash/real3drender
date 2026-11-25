"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { PACK_CURRENCIES, formatPackPrice, type CreditPack, type PackCurrency } from "@/lib/billing/credit-packs";
import type { PurchaseView } from "@/lib/billing/billing-handler";
import type { StripeStatus } from "@/lib/billing/stripe";

/** Facturation, côté Super Admin (ticket « PAIEMENT RÉEL », point 8).
 *
 *  Cet écran écrit des PACKS, et rien d'autre. Il n'existe aucun bouton, ici ou ailleurs, capable
 *  de fabriquer une transaction ou d'attribuer des crédits « comme si » un paiement avait eu lieu :
 *  les transactions n'apparaissent que lorsqu'un paiement réel a été confirmé par le webhook. Les
 *  attributions manuelles de crédits restent où elles étaient, dans /admin/credits, et portent un
 *  acteur différent dans le ledger. */

interface Transaction extends PurchaseView { user: string; creditedAt: string | null }
type Draft = { id?: string; name: string; credits: string; price: string; currency: PackCurrency; badge: string; description: string; active: boolean; order: string };

const EMPTY: Draft = { name: "", credits: "", price: "", currency: "EUR", badge: "", description: "", active: true, order: "0" };
const STATUS_LABELS: Record<PurchaseView["status"], string> = { paid: "Crédité", pending: "En attente", cancelled: "Annulé", failed: "Échoué" };

export function AdminBillingManager({ initialPacks, initialTransactions, stripe }: { initialPacks: CreditPack[]; initialTransactions: Transaction[]; stripe: StripeStatus }) {
  const ui = useTranslations();

  const [packs, setPacks] = useState(initialPacks);
  const [transactions] = useState(initialTransactions);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function refresh() {
    const response = await fetch("/api/admin/billing");
    if (response.ok) setPacks(((await response.json()) as { packs: CreditPack[] }).packs);
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setError(""); setNotice(""); setBusy(true);
    try {
      // Le prix est saisi en unités courantes (19,90) et converti en centimes ICI : le serveur ne
      // reçoit jamais un flottant, et le montant facturé reste un entier d'unités mineures.
      const priceCents = Math.round(Number(draft.price.replace(",", ".")) * 100);
      const response = await fetch("/api/admin/billing/packs", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...(draft.id ? { id: draft.id } : {}), name: draft.name, credits: Number(draft.credits), priceCents, currency: draft.currency, active: draft.active, order: Number(draft.order) || 0, badge: draft.badge || undefined, description: draft.description || undefined }),
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) { setError(payload.error ?? "Enregistrement impossible."); return; }
      setNotice(draft.id ? "Pack mis à jour." : "Pack créé.");
      setDraft(EMPTY);
      await refresh();
    } finally { setBusy(false); }
  }

  async function toggle(pack: CreditPack) {
    setBusy(true);
    await fetch("/api/admin/billing/packs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...pack, active: !pack.active }) });
    await refresh();
    setBusy(false);
  }

  async function remove(pack: CreditPack) {
    if (!window.confirm(`Retirer « ${pack.name} » de la grille ? Les achats déjà passés gardent leur libellé et leur montant.`)) return;
    setBusy(true);
    await fetch(`/api/admin/billing/packs/${pack.id}`, { method: "DELETE" });
    await refresh();
    setBusy(false);
  }

  return <div className="admin-billing">
    {error && <p className="upload-error" role="alert">{ui(error)}</p>}
    {notice && <p className="form-notice" role="status">{ui(notice)}</p>}

    <div className="settings-list" style={{ marginBottom: 34 }}>
      <div className="card setting-row">
        <div>
          <h3>{ui("Fournisseur de paiement")}</h3>
          <p>{ui(stripe.configured ? ui("Stripe configuré — mode {0}.", stripe.mode === "live" ? "PRODUCTION" : "TEST") : "Stripe n'est pas configuré sur cet environnement : aucun achat n'est possible.")}</p>
          <p>{ui("Clé secrète ")}{ui(stripe.secretKeyPresent ? "présente" : "absente")} {ui(" · Secret de webhook ")}{ui(stripe.webhookSecretPresent ? "présent" : "absent")} {ui(" — les clés vivent uniquement dans l'environnement du serveur et ne sont jamais affichées ici.")}</p>
        </div>
        <span className={`badge ${stripe.configured ? "badge-green" : "badge-neutral"}`}>{ui(stripe.configured ? (stripe.mode === "live" ? "Production" : "Test") : "Non configuré")}</span>
      </div>
    </div>

    <form className="form-card card" onSubmit={save}>
      <h3>{ui(draft.id ? "Modifier le pack" : "Créer un pack")}</h3>
      <p className="form-hint">{ui("Les montants ne sont écrits nulle part dans le code : ce sont ceux saisis ici qui seront facturés, et eux seuls.")}</p>
      <div className="field-row">
        <div className="field"><label htmlFor="pk-name">{ui("NOM")}</label><input id="pk-name" value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} placeholder={ui("Pack Standard")} required /></div>
        <div className="field"><label htmlFor="pk-credits">{ui("CRÉDITS")}</label><input id="pk-credits" type="number" min={1} value={draft.credits} onChange={(event) => setDraft({ ...draft, credits: event.target.value })} required /></div>
      </div>
      <div className="field-row">
        <div className="field"><label htmlFor="pk-price">{ui("PRIX AFFICHÉ (TTC)")}</label><input id="pk-price" inputMode="decimal" value={draft.price} onChange={(event) => setDraft({ ...draft, price: event.target.value })} placeholder="19,90" required /></div>
        <div className="field"><label htmlFor="pk-currency">{ui("DEVISE")}</label>
          <select id="pk-currency" value={draft.currency} onChange={(event) => setDraft({ ...draft, currency: event.target.value as PackCurrency })}>
            {PACK_CURRENCIES.map((currency) => <option key={currency} value={currency}>{ui(currency)}</option>)}
          </select>
        </div>
      </div>
      <div className="field-row">
        <div className="field"><label htmlFor="pk-badge">{ui("BADGE (FACULTATIF)")}</label><input id="pk-badge" value={draft.badge} onChange={(event) => setDraft({ ...draft, badge: event.target.value })} placeholder={ui("Populaire")} /></div>
        <div className="field"><label htmlFor="pk-order">{ui("ORDRE D'AFFICHAGE")}</label><input id="pk-order" type="number" value={draft.order} onChange={(event) => setDraft({ ...draft, order: event.target.value })} /></div>
      </div>
      <div className="field"><label htmlFor="pk-desc">{ui("DESCRIPTION (FACULTATIF)")}</label><textarea id="pk-desc" rows={2} value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} /></div>
      <div className="field"><label htmlFor="pk-active"><input id="pk-active" type="checkbox" checked={draft.active} onChange={(event) => setDraft({ ...draft, active: event.target.checked })} style={{ marginRight: 8 }} />{ui("Proposé à la vente")}</label></div>
      <div style={{ display: "flex", gap: 8 }}>
        <Button type="submit" disabled={busy}>{ui(draft.id ? "Enregistrer" : "Créer ↗")}</Button>
        {draft.id && <button type="button" className="button button-quiet" onClick={() => setDraft(EMPTY)}>{ui("Annuler")}</button>}
      </div>
    </form>

    <div className="subhead" style={{ marginTop: 36 }}><h2>{ui("Packs")}</h2><p>{packs.length} {ui(" pack")}{ui(packs.length > 1 ? "s" : "")} {ui(" dans la grille.")}</p></div>
    <div className="settings-list">
      {packs.map((pack) => (
        <div className="card setting-row" key={pack.id} data-admin-pack={pack.id}>
          <div>
            <h3>{pack.name}{ui(pack.badge ? ` · ${pack.badge}` : "")}</h3>
            <p>{ui(pack.credits.toLocaleString(ui.formatLocale))} {ui(" crédits · ")}{ui(formatPackPrice(pack.priceCents, pack.currency))} {ui(" · ordre ")}{pack.order}</p>
          </div>
          <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <span className={`badge ${pack.active ? "badge-green" : "badge-neutral"}`}>{ui(pack.active ? "En vente" : "Désactivé")}</span>
            <button type="button" className="button button-quiet" disabled={busy} onClick={() => setDraft({ id: pack.id, name: pack.name, credits: String(pack.credits), price: (pack.priceCents / 100).toFixed(2).replace(".", ","), currency: pack.currency, badge: pack.badge ?? "", description: pack.description ?? "", active: pack.active, order: String(pack.order) })}>{ui("Modifier")}</button>
            <button type="button" className="button button-secondary" disabled={busy} onClick={() => void toggle(pack)}>{ui(pack.active ? "Désactiver" : "Activer")}</button>
            <button type="button" className="button button-quiet" data-danger disabled={busy} onClick={() => void remove(pack)}>{ui("Retirer")}</button>
          </div>
        </div>
      ))}
      {packs.length === 0 && <div className="empty-state"><h3>{ui("Aucun pack")}</h3><p>{ui("Créez un premier pack pour ouvrir la vente de crédits.")}</p></div>}
    </div>

    <div className="subhead" style={{ marginTop: 40 }}><h2>{ui("Transactions")}</h2><p>{ui("Paiements réels uniquement — aucune transaction ne peut être créée depuis cet écran.")}</p></div>
    <div className="card setting-row" style={{ flexDirection: "column", alignItems: "stretch" }}>
      {transactions.length === 0
        ? <p className="page-description" style={{ margin: 0 }}>{ui("Aucune transaction pour l'instant.")}</p>
        : <div className="credit-scroll"><table className="credit-table purchase-table">
          <thead><tr><th>{ui("Date")}</th><th>{ui("Utilisateur")}</th><th>{ui("Pack")}</th><th style={{ textAlign: "right" }}>{ui("Crédits")}</th><th style={{ textAlign: "right" }}>{ui("Montant")}</th><th>{ui("Statut")}</th><th>{ui("Référence")}</th></tr></thead>
          <tbody>
            {transactions.map((transaction) => (
              <tr key={transaction.id} data-transaction-status={transaction.status}>
                <td>{ui(new Date(transaction.date).toLocaleString(ui.formatLocale, { dateStyle: "short", timeStyle: "short" }))}</td>
                <td>{ui(transaction.user)}</td>
                <td>{ui(transaction.packName)}{transaction.mode === "test" ? <small>{ui("mode test")}</small> : null}</td>
                <td className="credit-amount">{transaction.credits}</td>
                <td className="credit-amount">{ui(formatPackPrice(transaction.amountCents, transaction.currency as PackCurrency))}</td>
                <td><span className={`badge ${transaction.status === "paid" ? "badge-green" : transaction.status === "pending" ? "badge-warm" : "badge-neutral"}`}>{ui(STATUS_LABELS[transaction.status])}</span></td>
                <td className="purchase-reference">{ui(transaction.reference)}</td>
              </tr>
            ))}
          </tbody>
        </table></div>}
    </div>
  </div>;
}
