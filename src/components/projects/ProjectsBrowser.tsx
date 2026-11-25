"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useState } from "react";
import Link from "next/link";
import { RealProjectCard } from "@/components/projects/RealProjectCard";
import type { ProjectSummary } from "@/lib/projects/project-types";
import styles from "./ProjectsBrowser.module.css";

type RealSort = "recent" | "name";

// Recherche/tri "simples" (étape "PASSE FONCTIONNELLE UX", point 2) : purement côté client sur les
// données déjà chargées par la page serveur — aucune route supplémentaire nécessaire. La section
// "Projets de démonstration" (mock statique src/lib/data.ts) a été retirée (étape "MASTER PRODUCT
// PASS", point 1) : voir la note dans /projets/page.tsx.
export function ProjectsBrowser({ realProjects }: { realProjects: ProjectSummary[] }) {
  const ui = useTranslations();

  const [realQuery, setRealQuery] = useState("");
  const [realSort, setRealSort] = useState<RealSort>("recent");
  const shownReal = realProjects
    .filter((project) => project.name.toLowerCase().includes(realQuery.toLowerCase()))
    .sort((a, b) => (realSort === "name" ? a.name.localeCompare(b.name) : b.updatedAt.localeCompare(a.updatedAt)));

  return <>
    <header className="page-header"><div><p className="eyebrow">{ui("Votre espace de travail")}</p><h1>{ui("Projets")}</h1><p className="page-description">{ui("Retrouvez ici toutes vos explorations, de la première ligne au rendu final.")}</p></div><Link href="/projets/nouveau" className="button button-primary">{ui("Nouveau projet ↗")}</Link></header>

    {realProjects.length > 0 && (
      <div className={`project-toolbar ${styles.toolbar}`}>
        <label className={styles.field}><span>{ui("Rechercher un projet")}</span>
        <input type="search" placeholder={ui("Rechercher un projet...")} value={realQuery} onChange={(event) => setRealQuery(event.target.value)} />
        </label>
        <label className={styles.field}><span>{ui("Trier vos projets")}</span>
        <select value={realSort} onChange={(event) => setRealSort(event.target.value as RealSort)}>
          <option value="recent">{ui("Plus récents")}</option>
          <option value="name">{ui("Nom (A→Z)")}</option>
        </select>
        </label>
      </div>
    )}
    {realProjects.length === 0
      ? <p className="page-description">{ui("Vous n'avez pas encore de projet enregistré. Créez-en un pour commencer.")}</p>
      : shownReal.length > 0
        ? <div className="project-grid">{shownReal.map((project) => <RealProjectCard key={project.id} project={project} />)}</div>
        : <p className="page-description">{ui("Aucun projet ne correspond à votre recherche.")}</p>}
  </>;
}
