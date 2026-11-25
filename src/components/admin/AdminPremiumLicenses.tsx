"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useLocale } from "@/components/i18n/LanguageProvider";
import type { PremiumLicenseView } from "@/lib/premium/license";
import styles from "@/components/projects/PremiumPlanAnalysis.module.css";

export function AdminPremiumLicenses({ users }: { users: Array<{ id: string; email: string }> }) {
  const locale = useLocale();
  const tr = (fr: string, en: string) => locale === "en" ? en : fr;
  const [userId, setUserId] = useState(users[0]?.id ?? "");
  const [view, setView] = useState<PremiumLicenseView | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<"saved" | "error" | "" >("");
  const locked = useRef(false);
  const [expiresDefault] = useState(() => new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10));
  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    fetch(`/api/admin/users/${encodeURIComponent(userId)}/premium-license`, { signal: controller.signal, cache: "no-store" })
      .then(async response => { if (!response.ok) throw new Error(); setView(await response.json()); })
      .catch(() => { if (!controller.signal.aborted) setNotice("error"); });
    return () => controller.abort();
  }, [userId]);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await update("PUT", { label: form.get("label"), monthlyAnalyses: Number(form.get("monthlyAnalyses")), expiresAt: `${form.get("expiresAt")}T23:59:59.999Z` });
  }
  async function update(method: "PUT" | "DELETE", body?: object) {
    if (locked.current) return;
    locked.current = true; setBusy(true); setNotice("");
    try {
      const response = await fetch(`/api/admin/users/${encodeURIComponent(userId)}/premium-license`, { method, headers: { "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
      if (!response.ok) throw new Error();
      setView(await response.json()); setNotice("saved");
    } catch { setNotice("error"); }
    finally { locked.current = false; setBusy(false); }
  }
  const statuses = { active: tr("Active", "Active"), expired: tr("Expirée", "Expired"), revoked: tr("Révoquée", "Revoked"), none: tr("Aucune licence", "No licence") };
  return <div className={styles.shell}>
    <header className={styles.hero}><span className={styles.badge}>{tr("Administration · Accès Premium", "Administration · Premium access")}</span><h1>{tr("Une offre adaptée à chaque client.", "An offer tailored to each customer.")}</h1><p>{tr("Attribuez les analyses incluses selon le contrat ou l’abonnement de votre client. Cette console gère l’accès ; elle ne déclenche ni paiement ni renouvellement automatique.", "Assign included analyses according to your customer's contract or subscription. This console manages access; it does not trigger payments or automatic renewals.")}</p></header>
    <div className={styles.grid}>
      <section className={styles.card}>
        <label className={styles.field}>{tr("Client", "Customer")}<select value={userId} disabled={busy || !users.length} onChange={event => { setUserId(event.target.value); setView(null); setNotice(""); }}>{users.map(user => <option key={user.id} value={user.id}>{user.email}</option>)}</select></label>
        {!users.length && <p>{tr("Aucun compte disponible.", "No accounts available.")}</p>}
        {view && <form className={styles.form} key={`${userId}:${view.license?.updatedAt ?? "new"}`} onSubmit={save} style={{ marginTop: 24 }}>
          <p className={styles.help}>{statuses[view.status]} · {view.used} {tr("utilisée(s)", "used")} · {view.reserved} {tr("en cours", "in progress")} · {view.remaining} {tr("restante(s)", "remaining")}</p>
          <label className={styles.field}>{tr("Nom de l’offre ou référence du contrat", "Offer name or contract reference")}<input name="label" required maxLength={80} defaultValue={view.license?.label ?? "Studio Premium"} disabled={busy} /></label>
          <label className={styles.field}>{tr("Analyses incluses par mois", "Included analyses per month")}<input name="monthlyAnalyses" required type="number" min={1} max={1000} step={1} defaultValue={view.license?.monthlyAnalyses ?? 5} disabled={busy} /></label>
          <label className={styles.field}>{tr("Valable jusqu’au (fin de journée UTC)", "Valid until (end of day UTC)")}<input name="expiresAt" required type="date" defaultValue={view.license?.expiresAt.slice(0, 10) ?? expiresDefault} min={new Date().toISOString().slice(0, 10)} disabled={busy} /></label>
          <div className={styles.actions}><button className={styles.submit} disabled={busy}>{busy ? tr("Enregistrement…", "Saving…") : tr("Enregistrer la licence", "Save licence")}</button>{view.status === "active" && <button className={styles.secondary} type="button" disabled={busy} onClick={() => update("DELETE")}>{tr("Révoquer l’accès", "Revoke access")}</button>}</div>
        </form>}
        {notice && <p role={notice === "error" ? "alert" : "status"} className={`${styles.notice} ${notice === "error" ? styles.error : styles.success}`}>{notice === "error" ? tr("Impossible de traiter la licence. Vérifiez la date d’expiration et vos droits super administrateur, puis rechargez la page.", "The licence could not be processed. Check the expiry date and your super administrator permissions, then reload the page.") : tr("Licence enregistrée. Les analyses déjà utilisées ce mois restent comptabilisées.", "Licence saved. Analyses already used this month remain counted.")}</p>}
      </section>
      <aside className={styles.card}><h2>{tr("Avant d’activer une offre", "Before activating an offer")}</h2><ol className={styles.steps}>
        <li><div><b>{tr("Configurer le fournisseur", "Configure the provider")}</b><p className={styles.help}>{tr("L’analyse Premium utilise GPT-6 Astra via la clé OpenAI de la plateforme pour l’analyse de plans. Vérifiez l’accès à ce modèle sur votre compte fournisseur.", "Premium analysis uses GPT-6 Astra with the platform's OpenAI key for plan analysis. Verify model access with your provider account.")}</p><Link href="/admin/providers">{tr("Fournisseurs IA", "AI providers")} →</Link></div></li>
        <li><div><b>{tr("Définir le quota du contrat", "Set the contract allowance")}</b><p className={styles.help}>{tr("Les quotas sont mensuels (mois civil UTC), bornés par l’expiration. Modifier une licence ne remet pas la consommation à zéro.", "Allowances are monthly (UTC calendar month), subject to expiry. Editing a licence does not reset usage.")}</p></div></li>
        <li><div><b>{tr("Tester avant commercialisation", "Test before selling")}</b><p className={styles.help}>{tr("Version pilote sur une page de plan. Mesurez la fidélité, le temps et le coût réel sur vos dossiers avant de fixer votre tarif. Les rendus et vidéos ne sont pas inclus dans ce quota.", "Pilot for one floor-plan page. Measure accuracy, time and actual cost on your documents before setting prices. Renders and videos are not included in this allowance.")}</p></div></li>
      </ol><div className={styles.actions} style={{ marginTop: 24 }}><Link href="/outils/analyse-premium" className={styles.secondary}>{tr("Voir le parcours client", "View the customer workflow")} →</Link></div></aside>
    </div>
  </div>;
}
