"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { HELP_SECTIONS } from "@/lib/help-content";

// Recherche simple côté client (étape "PASSE FONCTIONNELLE UX", page 13) : filtre question+réponse
// par sous-chaîne, sans backend ni index dédié — un contenu d'aide de cette taille n'en a pas besoin.
// Les <details>/<summary> natifs fournissent l'accordéon (clavier ET tactile, sans JS supplémentaire) ;
// la recherche ne fait qu'ajouter/retirer des sections du DOM, jamais une réimplémentation du
// comportement d'accordéon lui-même.
export function HelpBrowser() {
  const [query, setQuery] = useState("");

  const filteredSections = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return HELP_SECTIONS;
    return HELP_SECTIONS.map((section) => ({
      ...section,
      questions: section.questions.filter((item) => `${item.question} ${item.answer}`.toLowerCase().includes(normalized)),
    })).filter((section) => section.questions.length > 0);
  }, [query]);

  return (
    <>
      <div className="help-search">
        <input type="search" aria-label="Rechercher dans l'aide" placeholder="Rechercher une question..." value={query} onChange={(event) => setQuery(event.target.value)} />
      </div>

      {!query && (
        <ul className="help-toc">
          {HELP_SECTIONS.map((section) => <li key={section.id}><a href={`#${section.id}`}>{section.title}</a></li>)}
        </ul>
      )}

      {filteredSections.length === 0 && <p className="help-empty">Aucune question ne correspond à votre recherche.</p>}

      {filteredSections.map((section) => (
        <div className="help-section" id={section.id} key={section.id}>
          <h2>{section.title}</h2>
          {section.questions.map((item) => (
            <details className="help-item" key={item.question}>
              <summary>{item.question}</summary>
              <div className="help-item-body"><p>{item.answer}</p>{item.link && <Link href={item.link.href} className="text-link">{item.link.label} ↗</Link>}</div>
            </details>
          ))}
        </div>
      ))}
    </>
  );
}
