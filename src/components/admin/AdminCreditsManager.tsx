"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useCallback, useEffect, useState } from "react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { formatCredits } from "@/lib/credits/credit-pricing";
import type { CreditEntry, CreditEntryKind } from "@/lib/credits/credit-store";

// Console des crédits (ticket « CRÉDITS + ESTIMATION DU COÛT IA ») : attribuer, retirer, et LIRE le
// ledger. Chaque mouvement est inscrit dans l'historique du compte avec l'identifiant de
// l'administrateur qui l'a fait — un solde ne bouge jamais sans trace.
//
// Tout ce qui est affiché ici vient du serveur (voir credit-handler.ts) : ce composant ne calcule
// aucun solde et n'invente aucun montant.
interface AccountRow { userId: string; email: string | null; balance: number; held: number; entries: number }
interface AccountDetail { userId: string; email: string | null; balance: number; held: number; entries: CreditEntry[] }

const ENTRY_LABELS: Record<CreditEntryKind, string> = { grant: "Crédits attribués", debit: "Génération", refund: "Crédits restitués", adjustment: "Ajustement" };
const dateFormatter = (locale: string) => new Intl.DateTimeFormat(locale, { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

export function AdminCreditsManager({ users }: { users: Array<{ id: string; email: string }> }) {
  const ui = useTranslations();

  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [detail, setDetail] = useState<AccountDetail | null>(null);
  const [userId, setUserId] = useState(users[0]?.id ?? "");
  const [credits, setCredits] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // `reloadKey` : la liste est relue au montage puis après chaque mouvement. L'effet ne fait que
  // DÉCLENCHER la lecture — l'état n'est posé qu'à l'arrivée de la réponse (voir la règle
  // react-hooks : aucun setState synchrone dans un effet).
  const [reloadKey, setReloadKey] = useState(0);
  const refresh = useCallback(() => setReloadKey((key) => key + 1), []);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/admin/credits")
      .then((response) => (response.ok ? response.json() : null))
      .then((payload: { accounts: AccountRow[] } | null) => { if (!cancelled && payload) setAccounts(payload.accounts); })
      .catch(() => { /* liste indisponible ponctuellement : l'écran reste utilisable */ });
    return () => { cancelled = true; };
  }, [reloadKey]);

  async function openDetail(id: string) {
    const response = await fetch(`/api/admin/credits?userId=${encodeURIComponent(id)}`);
    if (!response.ok) return;
    setDetail(await response.json() as AccountDetail);
  }

  async function submit() {
    const amount = Number(credits);
    if (!userId || !Number.isFinite(amount) || amount === 0) { setError("Choisissez un compte et un nombre de crédits non nul."); return; }
    setBusy(true); setError(""); setNotice("");
    const response = await fetch("/api/admin/credits", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ userId, credits: Math.round(amount), note: note.trim() || undefined }) });
    const payload = await response.json().catch(() => null) as { error?: string; balance?: number } | null;
    setBusy(false);
    if (!response.ok) { setError(payload?.error ?? "Mouvement impossible."); return; }
    setNotice(`Nouveau solde : ${formatCredits(payload?.balance ?? 0)}.`);
    setCredits(""); setNote("");
    refresh();
    if (detail?.userId === userId) await openDetail(userId);
  }

  return <>
    <p className="eyebrow" style={{ marginTop: 4 }}>{ui("Attribuer ou retirer des crédits")}</p>
    <Card className="setting-row" style={{ flexDirection: "column", alignItems: "stretch", marginBottom: 36 }}>
      <div className="field"><label htmlFor="credit-user">{ui("COMPTE")}</label>
        <select id="credit-user" value={userId} onChange={(event) => setUserId(event.target.value)} disabled={busy} data-field="credit-user">
          {users.map((user) => <option key={user.id} value={user.id}>{user.email}</option>)}
        </select>
      </div>
      <div className="field"><label htmlFor="credit-amount">{ui("CRÉDITS (NÉGATIF POUR RETIRER)")}</label>
        <input id="credit-amount" type="number" value={credits} onChange={(event) => setCredits(event.target.value)} disabled={busy} placeholder={ui("ex. 1000")} data-field="credit-amount" />
      </div>
      <div className="field"><label htmlFor="credit-note">{ui("MOTIF (FACULTATIF)")}</label>
        <input id="credit-note" type="text" value={note} onChange={(event) => setNote(event.target.value)} disabled={busy} maxLength={160} placeholder={ui("ex. Offre de lancement")} data-field="credit-note" />
      </div>
      {error && <p className="upload-error" role="alert">{ui(error)}</p>}
      {notice && <p className="auth-success">{ui(notice)}</p>}
      <Button type="button" onClick={submit} disabled={busy} data-action="grant-credits">{ui("Enregistrer le mouvement ↗")}</Button>
    </Card>

    <p className="eyebrow">{ui("Soldes")}</p>
    <div className="settings-list" style={{ marginBottom: 36 }}>
      {accounts.length === 0 && <Card className="setting-row"><div><h3>{ui("Aucun compte crédité")}</h3><p>{ui("Aucun solde ni mouvement enregistré pour l'instant.")}</p></div></Card>}
      {accounts.map((account) => (
        <Card className="setting-row" key={account.userId} data-credit-account={account.userId}>
          <div><h3>{account.email ?? account.userId}</h3><p>{ui(formatCredits(account.balance))}{ui(account.held > 0 ? ui(" · {0} retenus", formatCredits(account.held)) : "")} · {account.entries} {ui(" mouvement")}{ui(account.entries > 1 ? "s" : "")}</p></div>
          <Button type="button" variant="secondary" onClick={() => openDetail(account.userId)} data-action="open-ledger">{ui("Voir le ledger")}</Button>
        </Card>
      ))}
    </div>

    {detail && <>
      <p className="eyebrow">{ui("Ledger — ")}{detail.email ?? detail.userId}</p>
      <Card className="setting-row" style={{ flexDirection: "column", alignItems: "stretch" }}>
        {detail.entries.length === 0
          ? <p className="page-description" style={{ margin: 0 }}>{ui("Aucun mouvement.")}</p>
          : <div className="credit-scroll"><table className="credit-table">
            <thead><tr><th>{ui("Date")}</th><th>{ui("Opération")}</th><th>{ui("Fournisseur / modèle")}</th><th style={{ textAlign: "right" }}>{ui("Crédits")}</th></tr></thead>
            <tbody>
              {detail.entries.map((entry) => (
                <tr key={entry.id}>
                  <td>{ui(dateFormatter(ui.formatLocale).format(new Date(entry.at)))}</td>
                  <td>{ui(ENTRY_LABELS[entry.kind])}{ui(entry.capability ? ` · ${entry.capability}` : "")}{entry.note ? <small>{ui(entry.note)}</small> : null}{entry.actor ? <small>{ui("par ")}{ui(entry.actor)}</small> : null}</td>
                  <td>{ui(entry.provider ?? "—")}{entry.model ? <small>{ui(entry.model)}</small> : null}</td>
                  <td className="credit-amount" data-kind={entry.kind}>{ui(entry.kind === "debit" || entry.kind === "adjustment" ? "−" : "+")}{entry.credits}<small>{ui("solde ")}{entry.balanceAfter}</small></td>
                </tr>
              ))}
            </tbody>
          </table></div>}
      </Card>
    </>}
  </>;
}
