"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";
import type { VideoTechnicalCheck } from "@/lib/video/video-validation";
import styles from "./VideoWorkspace.module.css";

/** Keep an intact delivery available without calling it conforming to the order. */
export function VideoDeliveryNotice({ check, duration, format }: { check?: VideoTechnicalCheck; duration?: number; format?: string }) {
  const ui = useTranslations();
  if (!check?.warnings?.length) return null;
  return <div className={styles.deliveryNotice}>
    <strong>{ui("Vidéo disponible · paramètres différents")}</strong>
    <p>{ui("Le fournisseur a livré ")}{check.durationSeconds.toFixed(1)}{ui(" s en ")}{check.width} × {check.height}{ui(" px. Votre demande : ")}{duration} s, {format}{ui(". Vous pouvez lire et télécharger ce fichier.")}</p>
    <p>{ui("Aucun crédit Real3DRender débité pour ce résultat. La facturation du fournisseur reste distincte.")}</p>
  </div>;
}
