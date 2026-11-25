"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";
import Link from "next/link";
import { Badge } from "@/components/ui/Badge";
import { sourceTypeLabel, type ProjectSummary } from "@/lib/projects/project-types";
import { ProjectCardMenu } from "./ProjectCardMenu";

function formatUpdatedAt(iso: string, locale: string): string {
  return new Date(iso).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" });
}

// Réutilise exactement les classes de ProjectCard.tsx (.project-card/.project-card-body/
// .project-card-top/.project-meta/.arrow) : même langage visuel, sans introduire de nouveau CSS.
// Un vrai projet n'a pas d'accent/progress/rooms comme les projets de démonstration (Project, voir
// src/types/index.ts) : ce composant reste volontairement distinct de ProjectCard plutôt que de
// forcer les deux formes très différentes dans un seul composant.
//
// Étape "PASSE FONCTIONNELLE UX" : le conteneur n'est plus un <a> direct mais un <div
// class="project-card"> englobant un <Link> (le corps, "Ouvrir") ET le menu ProjectCardMenu
// (Renommer/Dupliquer/Supprimer), tous deux au même niveau — un <button> ne peut structurellement
// pas vivre DANS un <a> (HTML invalide, comportement de clic ambigu).
export function RealProjectCard({ project }: { project: ProjectSummary }) {
  const ui = useTranslations();

  return <div className="project-card">
    <Link href={`/projets/${project.id}`} className="project-card-link" aria-label={ui("Ouvrir {0}", project.name)}>
      <div className="project-card-body">
        <div className="project-card-top"><div><h3>{project.name}</h3><p>{ui(sourceTypeLabel(project.sourceType))}</p></div><span className="arrow">↗</span></div>
        <div className="project-meta"><Badge tone={project.hasScene ? "green" : "neutral"}>{ui(project.hasScene ? "Analysé" : "Brouillon")}</Badge><span>{ui(formatUpdatedAt(project.updatedAt, ui.formatLocale))}</span></div>
      </div>
    </Link>
    <ProjectCardMenu projectId={project.id} projectName={project.name} />
  </div>;
}
