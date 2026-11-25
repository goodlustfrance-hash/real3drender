"use client";

import type { ReactNode } from "react";
import { useLocale } from "@/components/i18n/LanguageProvider";
import { Icon, type IconName } from "@/components/ui/Icon";
import type { GuideTarget } from "./CanvasGuide";
import styles from "./StudioWorkbench.module.css";

export function StudioOverview({ rooms, walls, levels, onNavigate, children }: {
  rooms: number; walls: number; levels: number; onNavigate: (target: GuideTarget) => void; children: ReactNode;
}) {
  const en = useLocale() === "en", t = (fr: string, english: string) => en ? english : fr;
  const actions: Array<{ target: GuideTarget; icon: IconName; title: string; description: string }> = [
    { target: "review", icon: "plan", title: t("Vérifier mon plan", "Review my plan"), description: t("Plans source, niveaux et dimensions", "Source plans, floors and dimensions") },
    { target: "structure", icon: "structure", title: t("Modifier le bâtiment", "Edit the building"), description: t("Murs, portes, fenêtres et toiture", "Walls, doors, windows and roof") },
    { target: "room", icon: "workspace", title: t("Aménager une pièce", "Design a room"), description: t("Nommer les espaces et les meubler", "Name your spaces and furnish them") },
    { target: "render", icon: "render", title: t("Préparer ma présentation", "Prepare my presentation"), description: t("Images, comparaison et vidéos", "Images, comparison and videos") },
  ];
  return <section className={styles.overview} aria-label={t("Votre espace de création", "Your creative workspace")}>
    <div className={styles.overviewHeading}><span className={styles.eyebrow}>REAL3D STUDIO</span><h2>{t("Donnons vie à votre projet.", "Bring your project to life.")}</h2><p>{t("Explorez la maquette. Cliquez sur un élément pour le modifier.", "Explore the model. Click an element to edit it.")}</p></div>
    <dl className={styles.metrics}>{[[rooms, t(rooms === 1 ? "pièce" : "pièces", rooms === 1 ? "room" : "rooms")], [walls, t(walls === 1 ? "mur" : "murs", walls === 1 ? "wall" : "walls")], [levels, t(levels === 1 ? "niveau" : "niveaux", levels === 1 ? "floor" : "floors")]].map(([count, label]) => <div key={label}><dt>{label}</dt><dd>{count}</dd></div>)}</dl>
    <div className={styles.quickActions}>{actions.map(action => <button key={action.target} type="button" onClick={() => onNavigate(action.target)}><span className={styles.actionIcon}><Icon name={action.icon} size={20} /></span><span><strong>{action.title}</strong><small>{action.description}</small></span><Icon name="arrow-right" size={15} /></button>)}</div>
    <button type="button" className={styles.learnCard} onClick={() => window.dispatchEvent(new Event("real3d:guide-open"))}><Icon name="help" size={23} /><span><strong>{t("Montrez-moi comment faire", "Show me how")}</strong><small>{t("8 gestes expliqués, directement dans le Studio", "8 guided steps, right inside Studio")}</small></span><Icon name="arrow-right" size={16} /></button>
    <details className={styles.projectChecks}><summary><Icon name="plan" size={16} />{t("État du plan et points à vérifier", "Plan status and items to review")}<Icon name="plus" size={14} /></summary><p>{t("La maquette est une reconstruction à comparer au dossier. Ouvrez ces contrôles pour examiner les éléments incertains.", "Compare the reconstructed model with the source documents. Open these checks to review uncertain elements.")}</p>{children}</details>
  </section>;
}
