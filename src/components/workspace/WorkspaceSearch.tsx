"use client";
import { Icon } from "@/components/ui/Icon";
import Link from "next/link";
import { useMemo, useState } from "react";
import { TOOL_CATALOG, filterTools } from "@/lib/workspace/tool-catalog";

interface SearchableProject { id: string; name: string; typeLabel: string }

/** Barre de recherche de l'Espace de travail (étape "CONSOLIDATION PRODUIT", point 4) : cherche
 *  RÉELLEMENT dans deux jeux de données présents — les outils (TOOL_CATALOG) et les projets de
 *  l'utilisateur (passés en prop par le Server Component) — et n'affiche que des résultats
 *  cliquables. Jamais un champ décoratif : sans résultat, elle le dit. */
export function WorkspaceSearch({ projects }: { projects: SearchableProject[] }) {
  const [query, setQuery] = useState("");
  const trimmed = query.trim();

  const tools = useMemo(() => (trimmed ? filterTools(TOOL_CATALOG, { query: trimmed }).slice(0, 6) : []), [trimmed]);
  const matchedProjects = useMemo(() => {
    if (!trimmed) return [];
    const needle = trimmed.toLowerCase();
    return projects.filter((project) => `${project.name} ${project.typeLabel}`.toLowerCase().includes(needle)).slice(0, 5);
  }, [trimmed, projects]);

  const empty = trimmed.length > 0 && tools.length === 0 && matchedProjects.length === 0;

  return <div className="workspace-search">
    <input className="tool-search" aria-label="Rechercher un outil, un projet, un objet" placeholder="Rechercher un outil, un projet, un objet…" value={query} onChange={(event) => setQuery(event.target.value)} />
    {trimmed.length > 0 && <div className="workspace-search-results">
      {matchedProjects.map((project) => (
        <Link key={project.id} href={`/projets/${project.id}`} className="workspace-search-item">
          <span className="workspace-search-icon" aria-hidden="true">□</span>
          <span><strong>{project.name}</strong><small>{project.typeLabel} · reprendre</small></span>
        </Link>
      ))}
      {tools.map((tool) => (
        <Link key={tool.id} href={tool.href} className="workspace-search-item">
          <span className="workspace-search-icon" aria-hidden="true"><Icon name={tool.icon} size={15} /></span>
          <span><strong>{tool.label}</strong><small>{tool.family} · {tool.description}</small></span>
        </Link>
      ))}
      {empty && <p className="workspace-search-empty">Aucun outil ni projet ne correspond à « {trimmed} ».</p>}
    </div>}
  </div>;
}
