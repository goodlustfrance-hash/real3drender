"use client";

import { useTranslations } from "@/components/i18n/LanguageProvider";
import { Icon } from "@/components/ui/Icon";
import styles from "./RenderWorkspace.module.css";

export type RenderingMode = "local" | "cloud" | "server";
export function RenderingModeSelector({
  value,
  onChange,
  serverAvailable,
  localAvailable,
  disabled,
}: {
  value: RenderingMode;
  onChange: (value: RenderingMode) => void;
  localAvailable: boolean;
  serverAvailable?: boolean;
  disabled?: boolean;
}) {
  const t = useTranslations();
  return (
    <div
      className={styles.methods}
      role="group"
      aria-label={t("Méthode de rendu")}
    >
      {serverAvailable && <button type="button" disabled={disabled} aria-pressed={value === "server"} onClick={() => onChange("server")}><Icon name="render" size={20} /><strong>{t("Lumière physique · serveur")}</strong><small>{t("Cycles calcule votre vraie scène. Aucun crédit IA, aucun calcul lourd sur votre GPU.")}</small></button>}
      <button
        type="button"
        disabled={disabled || !localAvailable}
        aria-pressed={value === "local"}
        onClick={() => onChange("local")}
      >
        <Icon name="product" size={20} />
        <strong>{t("Aperçu 3D · sans IA")}</strong>
        <small>{t("Vue exacte de la maquette. Mode léger ; calcul physique uniquement sur GPU compatible.")}</small>
      </button>
      <button
        type="button"
        disabled={disabled}
        aria-pressed={value === "cloud"}
        onClick={() => onChange("cloud")}
      >
        <Icon name="sparkle" size={20} />
        <strong>{t("Image réaliste · avec IA")}</strong>
        <small>
          {t(
            "Calcul chez le fournisseur, sans path tracing sur votre PC. Coût confirmé avant lancement ; fidélité à comparer.",
          )}
        </small>
      </button>
    </div>
  );
}
