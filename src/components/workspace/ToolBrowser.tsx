"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import Link from "next/link";
import Image from "next/image";
import { Icon } from "@/components/ui/Icon";
import { useEffect, useMemo, useRef, useState } from "react";
import { TOOL_CATALOG, TOOL_FAMILIES, filterTools, type ToolFamily } from "@/lib/workspace/tool-catalog";

const RECENT_KEY = "real3drender:recent-tools";

function readRecent(): string[] {
  // localStorage peut être indisponible (navigation privée, cookies bloqués) : un échec de lecture
  // ne doit jamais empêcher la page de s'afficher — la section "Récemment utilisés" disparaît
  // simplement, elle n'est qu'un confort local.
  try { return JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? "[]") as string[]; } catch { return []; }
}

/** Bibliothèque d'outils (étape "CONSOLIDATION PRODUIT", point 7) : recherche, familles,
 *  miniatures et "récemment utilisés".
 *  Passe « PATCH PRODUIT COURT » : une carte ouvre /outils/[id] — la fiche de l'outil — et non plus
 *  `tool.href`. La moitié des outils pointaient vers /projets, c'est-à-dire vers la LISTE des
 *  projets : cliquer sur « Matériaux » ne menait à aucun matériau. `tool.href` reste la destination
 *  finale, désormais atteinte par le bouton d'action de la fiche, qui sait ouvrir le bon panneau du
 *  Studio. Aucune carte ne peut plus reboucler vers /outils. */
/** Aperçu vidéo d'une carte d'outil (ticket « VIDÉOS OUTILS »).
 *
 *  `preload="none"` + IntersectionObserver : le fichier n'est demandé QUE lorsque la carte
 *  approche de l'écran. Sans cela, ouvrir /outils déclencherait le téléchargement des quatre
 *  vidéos d'un coup, y compris pour un visiteur qui ne descend jamais jusqu'à la famille Vidéo.
 *  Le poster s'affiche pendant ce temps : la carte n'est jamais vide.
 *
 *  Muet et sans contrôles : `muted` est indispensable pour que la lecture automatique soit
 *  autorisée par les navigateurs, et il n'y a de toute façon aucune raison qu'une vignette
 *  produise du son. `playsInline` évite le passage en plein écran sur iOS. Si la lecture
 *  automatique est refusée (économiseur de données, préférence système), la promesse rejetée est
 *  absorbée : il reste le poster, une image fixe correcte — jamais une carte cassée.
 *
 *  `prefers-reduced-motion` : on ne lance rien, le poster suffit. */
function ToolVideoPreview({ src, poster }: { src: string; poster: string }) {
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          if (!video.src) video.src = src;
          void video.play().catch(() => {});
        } else {
          video.pause();
        }
      }
    }, { rootMargin: "200px" });
    observer.observe(video);
    return () => observer.disconnect();
  }, [src]);

  return <video ref={ref} poster={poster} muted loop playsInline preload="none" aria-hidden="true" tabIndex={-1} />;
}

export function ToolBrowser({ compact = false, initialFamily = null }: { compact?: boolean; initialFamily?: ToolFamily | null }) {
  const ui = useTranslations();

  const [family, setFamily] = useState<ToolFamily | null>(initialFamily);
  const [query, setQuery] = useState("");
  const [recent, setRecent] = useState<string[]>(() => (typeof window === "undefined" ? [] : readRecent()));

  const shown = useMemo(() => filterTools(TOOL_CATALOG, { family, query, translate: ui }), [family, query, ui]);
  const recentTools = useMemo(() => recent.map((id) => TOOL_CATALOG.find((tool) => tool.id === id)).filter((tool): tool is (typeof TOOL_CATALOG)[number] => tool !== undefined).slice(0, 6), [recent]);

  function remember(id: string) {
    const next = [id, ...recent.filter((item) => item !== id)].slice(0, 6);
    setRecent(next);
    try { window.localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* stockage indisponible : le reste fonctionne */ }
  }

  return <div className="tool-browser">
    <div className="tool-search-row">
      <input className="tool-search" aria-label={ui("Rechercher un outil")} placeholder={ui("Rechercher un outil, un projet, un objet…")} value={query} onChange={(event) => setQuery(event.target.value)} />
    </div>
    <div className="catalog-filters">
      <button type="button" className={`filter ${family === null ? "active" : ""}`} onClick={() => setFamily(null)}>{ui("Tout (")}{TOOL_CATALOG.length})</button>
      {TOOL_FAMILIES.map((item) => <button key={item} type="button" className={`filter ${family === item ? "active" : ""}`} onClick={() => setFamily(family === item ? null : item)}>{ui(item)}</button>)}
    </div>

    {!compact && recentTools.length > 0 && query.length === 0 && family === null && (
      <div className="tool-recent">
        <p className="photo-block-title">{ui("Récemment utilisés")}</p>
        <div className="catalog-filters">
          {recentTools.map((tool) => <Link key={tool.id} href={`/outils/${tool.id}`} className="filter" onClick={() => remember(tool.id)}><Icon name={tool.icon} size={14} /> {ui(tool.label)}</Link>)}
        </div>
      </div>
    )}

    {shown.length === 0
      ? <div className="empty-state"><h3>{ui("Aucun outil ne correspond")}</h3><p>{ui("Essayez un autre mot, ou choisissez une autre famille.")}</p></div>
      : <div className="tool-grid">
        {shown.map((tool) => (
          <Link key={tool.id} href={`/outils/${tool.id}`} className={`tool-card${tool.preview || tool.videoPreview ? " has-preview" : ""}`} onClick={() => remember(tool.id)}>
            {/* Aperçu RÉEL du résultat de l'outil quand il en existe un (point 4). L'icône ne reste
               le seul visuel que pour les outils dont aucune capture ne montrerait honnêtement le
               résultat — jamais une image empruntée à un autre outil pour « remplir » la carte. */}
            {tool.videoPreview
              ? <span className="tool-card-media"><ToolVideoPreview src={tool.videoPreview.src} poster={tool.videoPreview.poster} /></span>
              : tool.preview
                ? <span className="tool-card-media"><Image src={tool.preview} alt="" width={480} height={300} sizes="(max-width: 700px) 45vw, 300px" loading="lazy" /></span>
                : <span className="tool-card-icon" aria-hidden="true"><Icon name={tool.icon} size={22} /></span>}
            <strong>{ui(tool.label)}</strong>
            <small>{ui(tool.description)}</small>
            <span className="tool-card-family">{ui(tool.family)}{tool.guide && <> · {ui(tool.guide.cost)}</>}</span>
          </Link>
        ))}
      </div>}
  </div>;
}
