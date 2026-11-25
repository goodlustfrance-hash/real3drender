"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useLocale } from "@/components/i18n/LanguageProvider";
import type { PremiumLicenseTerms, PremiumLicenseView } from "@/lib/premium/license";
import styles from "./PremiumPlanAnalysis.module.css";

type Access = Omit<PremiumLicenseView, "license"> & { license: PremiumLicenseTerms | null; configured: boolean; model: string };
const messages: Record<string, [string, string]> = {
  LICENSE_REQUIRED: ["Une licence Premium active est nécessaire. Contactez votre administrateur.", "An active Premium licence is required. Contact your administrator."],
  LIMIT_REACHED: ["Toutes les analyses de ce mois ont été utilisées.", "You have used all of this month's analyses."],
  NOT_CONFIGURED: ["Le service Premium n’est pas encore activé par votre administrateur.", "Your administrator has not activated the Premium service yet."],
  BUSY: ["Une analyse est déjà en cours. Retrouvez son résultat dans Mes projets.", "An analysis is already running. Find its result in My projects."],
  DUPLICATE: ["Cette demande a déjà été envoyée. Consultez Mes projets avant de réessayer.", "This request was already submitted. Check My projects before trying again."],
  RATE_LIMITED: ["Veuillez patienter quelques minutes avant une nouvelle analyse.", "Please wait a few minutes before starting another analysis."],
  EMAIL_NOT_VERIFIED: ["Vérifiez votre adresse email pour utiliser l’analyse Premium.", "Verify your email address to use Premium analysis."],
  UNAUTHENTICATED: ["Reconnectez-vous pour continuer.", "Sign in again to continue."],
  FILE_TOO_LARGE: ["Choisissez un fichier de 20 Mo maximum.", "Choose a file no larger than 20 MB."],
  UNSUPPORTED_TYPE: ["Utilisez un PDF, PNG, JPG ou WebP.", "Use a PDF, PNG, JPG or WebP."],
  INVALID_SIGNATURE: ["Ce fichier ne correspond pas au format indiqué.", "This file does not match its stated format."],
  INVALID_RESULT: ["La lecture n’a pas fourni de maquette exploitable. L’analyse incluse est restituée. Choisissez une page de plan cotée plus lisible.", "The analysis did not produce a usable model. Your allowance was restored. Choose a clearer dimensioned floor plan."],
  PROVIDER_TIMEOUT: ["Le délai d’analyse a été dépassé. L’analyse incluse est restituée.", "The analysis timed out. Your allowance was restored."],
  PROVIDER_FAILED: ["Le service IA n’a pas abouti. L’analyse incluse est restituée.", "The AI service could not complete the analysis. Your allowance was restored."],
  QUOTA_PENDING: ["La demande doit être vérifiée. Consultez Mes projets avant de relancer une analyse.", "The request needs checking. Look in My projects before starting another analysis."],
  UNAVAILABLE: ["Impossible de terminer la demande. Consultez Mes projets avant de réessayer.", "The request could not be completed. Check My projects before trying again."],
  NETWORK: ["Connexion interrompue : l’analyse peut continuer sur le serveur. Consultez Mes projets avant de relancer.", "Connection interrupted: the analysis may continue on the server. Check My projects before trying again."],
};

export function PremiumPlanAnalysis() {
  const locale = useLocale();
  const tr = (fr: string, en: string) => locale === "en" ? en : fr;
  const [access, setAccess] = useState<Access | null>(null);
  const [error, setError] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [projectId, setProjectId] = useState<string | null>(null);
  const lock = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/plans/premium", { signal: controller.signal, cache: "no-store" })
      .then(async response => { const result = await response.json(); if (!response.ok) throw new Error(result.error); setAccess(result); })
      .catch(reason => { if (!controller.signal.aborted) setError(reason.message || "UNAVAILABLE"); });
    return () => controller.abort();
  }, []);
  const allowed = access?.status === "active" && access.remaining > 0 && access.configured && !access.reserved;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current || !allowed || !file || !confirmed) return;
    if (file.size > 20 * 1024 * 1024) { setError("FILE_TOO_LARGE"); return; }
    const form = new FormData(event.currentTarget);
    form.set("file", file); form.set("confirmed", "true"); form.set("requestId", crypto.randomUUID());
    lock.current = true; setBusy(true); setError("");
    try {
      const response = await fetch("/api/plans/premium", { method: "POST", body: form });
      const result = await response.json();
      if (!response.ok) { setError(result.error || "UNAVAILABLE"); return; }
      setProjectId(result.projectId);
      if (typeof result.remaining === "number") setAccess(previous => previous && { ...previous, remaining: result.remaining });
    } catch { setError("NETWORK"); }
    finally { lock.current = false; setBusy(false); setConfirmed(false); }
  }
  const displayError = messages[error] ?? messages.UNAVAILABLE;
  return <div className={styles.shell}>
    <header className={styles.hero}>
      <span className={styles.badge}>{tr("Analyse Premium · Version pilote", "Premium analysis · Pilot")}</span>
      <h1>{tr("Du plan à une première maquette. Avec vous aux commandes.", "From a floor plan to an editable model. You stay in control.")}</h1>
      <p>{tr("Confiez une page de plan cotée à GPT-6 Astra. Retrouvez une proposition de murs, pièces et ouvertures dans votre studio 3D, puis vérifiez et ajustez chaque élément.", "Give GPT-6 Astra a dimensioned floor-plan page. Open its proposed walls, rooms and openings in your 3D studio, then review and adjust each element.")}</p>
    </header>
    <div className={styles.grid}>
      <section className={styles.card}>
        <h2>{tr("Votre plan, votre point de départ", "Your plan, your starting point")}</h2>
        {projectId ? <div className={styles.form}>
          <p role="status" className={`${styles.notice} ${styles.success}`}>{tr("Votre proposition est enregistrée. Vérifiez les dimensions et les ouvertures avec le document source avant de préparer vos rendus.", "Your proposal is saved. Check dimensions and openings against the source document before preparing your renders.")}</p>
          <Link className={styles.submit} href={`/projets/${projectId}`}>{tr("Ouvrir et vérifier la maquette", "Open and review the model")} →</Link>
        </div> : <form className={styles.form} onSubmit={submit}>
          <label className={styles.field}>{tr("Nom du nouveau projet", "New project name")}<input name="name" required maxLength={120} placeholder={tr("Ex. Maison jardin — RDC", "E.g. Garden house — Ground floor")} disabled={busy} /></label>
          <label className={styles.field}>{tr("Choisir un document", "Choose a document")}<input type="file" required accept="application/pdf,image/png,image/jpeg,image/webp" disabled={busy} onChange={event => { setFile(event.target.files?.[0] ?? null); setConfirmed(false); setError(""); }} /><span className={styles.help}>PDF, PNG, JPG, WebP · 20 {tr("Mo maximum", "MB maximum")}</span></label>
          {file?.type === "application/pdf" && <label className={styles.field}>{tr("Page contenant le plan de niveau", "Page containing the floor plan")}<input key={file.name} name="page" type="number" min={1} max={500} defaultValue={1} required disabled={busy} onChange={() => setConfirmed(false)} /><span className={styles.help}>{tr("Une seule page sera analysée. Choisissez le plan coté du niveau, plutôt qu’une façade ou une perspective.", "Only this page will be analysed. Choose the dimensioned floor plan rather than an elevation or a perspective.")}</span></label>}
          {access && !allowed && <p className={styles.notice}>{tr(...(!access.configured ? messages.NOT_CONFIGURED : access.status !== "active" ? messages.LICENSE_REQUIRED : access.reserved ? messages.BUSY : messages.LIMIT_REACHED))}</p>}
          <label className={styles.check}><input type="checkbox" checked={confirmed} disabled={busy || !allowed} onChange={event => setConfirmed(event.target.checked)} /><span>{tr("Je confirme l’envoi de cette page à OpenAI et l’utilisation de 1 analyse incluse dans ma licence. Aucun achat supplémentaire. Un échec d’analyse restitue ce quota.", "I confirm sending this page to OpenAI and using 1 analysis from my licence. No additional purchase. A failed analysis restores this allowance.")}</span></label>
          {busy ? <div className={styles.progress} role="status"><strong>{tr("Lecture et préparation de la maquette…", "Reading and preparing the model…")}</strong><progress aria-label={tr("Analyse en cours", "Analysis in progress")} /><span className={styles.help}>{tr("Cela peut prendre quelques minutes. Gardez cette page ouverte.", "This can take a few minutes. Keep this page open.")}</span></div> : <button className={styles.submit} disabled={!allowed || !file || !confirmed}>{tr("Analyser · 1 analyse incluse", "Analyse · 1 included analysis")} →</button>}
        </form>}
        {error && <p role="alert" className={`${styles.notice} ${styles.error}`}>{tr(...displayError)} <Link href="/projets">{tr("Mes projets", "My projects")}</Link></p>}
      </section>
      <aside className={styles.card}>
        <div className={styles.quota} aria-live="polite"><span className={styles.help}>{access?.license?.label || tr("Votre accès Premium", "Your Premium access")}</span><strong>{access ? access.remaining : "—"}</strong><span>{tr("analyses restantes ce mois-ci", "analyses remaining this month")}</span>{access?.license && <span className={styles.help}>{tr("Licence jusqu’au", "Licence until")} {new Date(access.license.expiresAt).toLocaleDateString(locale === "en" ? "en-GB" : "fr-FR")} · {access.license.monthlyAnalyses}/{tr("mois", "month")}</span>}</div>
        <ol className={styles.steps}>
          <li><div><b>{tr("Un plan lisible et coté", "A clear, dimensioned plan")}</b><p className={styles.help}>{tr("Les cotes donnent les mesures. Un croquis sans dimensions ne suffit pas à établir une échelle fiable.", "Dimensions provide measurements. A sketch without dimensions cannot establish a reliable scale.")}</p></div></li>
          <li><div><b>{tr("Une proposition éditable", "An editable proposal")}</b><p className={styles.help}>{tr("Un nouveau projet est créé avec son document source. Sélectionnez ensuite un mur, une ouverture ou une pièce pour les corriger.", "A new project is created with its source document. Select a wall, opening or room to make corrections.")}</p></div></li>
          <li><div><b>{tr("Vous vérifiez, puis vous créez", "Review, then create")}</b><p className={styles.help}>{tr("Cette version pilote analyse une page. La cohérence d’un dossier complet, les façades et les hauteurs restent à vérifier avant les rendus.", "This pilot analyses one page. Full-document consistency, elevations and heights still need checking before rendering.")}</p></div></li>
        </ol>
        <p className={styles.help} style={{ marginTop: 24 }}>{tr("Quota renouvelé au début du mois civil (UTC), tant que la licence est active. Les rendus et vidéos suivent leurs propres conditions.", "Allowance renews at the start of each calendar month (UTC) while the licence is active. Renders and videos have separate terms.")}</p>
      </aside>
    </div>
  </div>;
}
