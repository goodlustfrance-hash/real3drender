"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { Icon } from "@/components/ui/Icon";
import Link from "next/link";
import { useId, useMemo, useRef, useState } from "react";
import { TOOL_CATALOG, filterTools } from "@/lib/workspace/tool-catalog";

interface SearchableProject { id: string; name: string; typeLabel: string }

/** Barre de recherche de l'Espace de travail (étape "CONSOLIDATION PRODUIT", point 4) : cherche
 *  RÉELLEMENT dans deux jeux de données présents — les outils (TOOL_CATALOG) et les projets de
 *  l'utilisateur (passés en prop par le Server Component) — et n'affiche que des résultats
 *  cliquables. Jamais un champ décoratif : sans résultat, elle le dit. */
export function WorkspaceSearch({ projects }: { projects: SearchableProject[] }) {
  const ui = useTranslations();

  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const resultsId = useId();
  const trimmed = query.trim();

  const tools = useMemo(() => (trimmed ? filterTools(TOOL_CATALOG, { query: trimmed, translate: ui }).slice(0, 6) : []), [trimmed, ui]);
  const matchedProjects = useMemo(() => {
    if (!trimmed) return [];
    const needle = trimmed.toLowerCase();
    return projects.filter((project) => `${project.name} ${project.typeLabel} ${ui(project.typeLabel)}`.toLowerCase().includes(needle)).slice(0, 5);
  }, [trimmed, projects, ui]);

  const empty = trimmed.length > 0 && tools.length === 0 && matchedProjects.length === 0;

  return <div className="workspace-search" ref={root}
    onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setExpanded(false); }}
    onKeyDown={(event) => {
      if (event.key === "Escape") { input.current?.focus(); setExpanded(false); return; }
      if (!expanded || !trimmed) return;
      const links = Array.from(root.current?.querySelectorAll<HTMLAnchorElement>(".workspace-search-item") ?? []);
      if (!links.length) return;
      if (event.key === "Enter" && event.target === input.current) { event.preventDefault(); links[0].click(); }
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const index = links.indexOf(event.target as HTMLAnchorElement);
        links[event.key === "ArrowDown" ? (index + 1) % links.length : (index <= 0 ? links.length - 1 : index - 1)].focus();
      }
    }}>
    <span className="workspace-search-leading"><Icon name="search" size={18} /></span>
    <input ref={input} type="search" className="tool-search" aria-label={ui("Rechercher un projet ou un outil")} aria-controls={expanded && trimmed ? resultsId : undefined} placeholder={ui("Un projet, un outil…")} value={query} onFocus={() => setExpanded(true)} onChange={(event) => { setQuery(event.target.value); setExpanded(true); }} />
    {query && <button className="workspace-search-clear" type="button" aria-label={ui("Effacer la recherche")} onClick={() => { setQuery(""); input.current?.focus(); }}><Icon name="plus" size={16} /></button>}
    {expanded && trimmed.length > 0 && <div className="workspace-search-results" id={resultsId}>
      <p className="workspace-search-count" role="status">{matchedProjects.length + tools.length} {ui(" résultat")}{ui(matchedProjects.length + tools.length > 1 ? "s" : "")}</p>
      {matchedProjects.map((project) => (
        <Link key={project.id} href={`/projets/${project.id}`} className="workspace-search-item">
          <span className="workspace-search-icon" aria-hidden="true"><Icon name="projects" size={17} /></span>
          <span><strong>{project.name}</strong><small>{ui(project.typeLabel)} {ui(" · reprendre")}</small></span>
        </Link>
      ))}
      {tools.map((tool) => (
        <Link key={tool.id} href={tool.href} className="workspace-search-item">
          <span className="workspace-search-icon" aria-hidden="true"><Icon name={tool.icon} size={15} /></span>
          <span><strong>{ui(tool.label)}</strong><small>{ui(tool.family)} · {ui(tool.description)}</small></span>
        </Link>
      ))}
      {empty && <p className="workspace-search-empty">{ui("Aucun outil ni projet ne correspond à « ")}{ui(trimmed)} ».</p>}
    </div>}
  </div>;
}
