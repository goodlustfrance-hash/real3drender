"use client";

import { useRef, useState } from "react";
import { useTranslations } from "@/components/i18n/LanguageProvider";
import { formatModelImportDiagnostic, type ModelImportDiagnostic } from "@/lib/catalog/model-import-diagnostic";
import styles from "./WorkshopWorkspace.module.css";

/** Copy is user-initiated and local. No upload, telemetry or remote support request. */
export function ImportErrorDetails({ diagnostic }: { diagnostic: ModelImportDiagnostic }) {
  const ui = useTranslations();
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState(false);
  const text = useRef<HTMLTextAreaElement>(null);
  const report = formatModelImportDiagnostic(diagnostic);
  async function copy() {
    try {
      await navigator.clipboard.writeText(report);
      setCopied(true); setManual(false);
    } catch {
      setCopied(false); setManual(true);
      requestAnimationFrame(() => { text.current?.focus(); text.current?.select(); });
    }
  }
  return <div className={styles.importDiagnostic}>
    <button className={styles.primary} type="button" onClick={() => void copy()}>{ui("Copier les détails de l’erreur")}</button>
    <p className={styles.help}>{ui("Collez ces détails dans votre demande d’aide. Ce texte ne contient ni votre modèle ni ses textures.")}</p>
    {copied && <p role="status">{ui("Détails copiés. Vous pouvez les coller dans la conversation.")}</p>}
    {manual && <label>{ui("La copie automatique est indisponible. Sélectionnez ce texte et copiez-le.")}
      <textarea ref={text} readOnly aria-label={ui("Détails de l’erreur d’import")} rows={8} value={report} onFocus={event => event.currentTarget.select()}/>
    </label>}
  </div>;
}
