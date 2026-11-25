"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";

// Action "•••" discrète (étape "PASSE FONCTIONNELLE UX") plutôt que multiplier les boutons sur
// chaque carte — "Ouvrir" reste l'action PAR DÉFAUT de la carte elle-même (le clic sur le corps de
// la carte, voir RealProjectCard), jamais dupliquée ici. Renommer/Dupliquer/Supprimer appellent les
// vraies routes (PATCH/POST/DELETE /api/projects/[id]) puis router.refresh() : la page serveur
// (Dashboard ou /projets) relit alors les VRAIES données à jour, jamais un état client dupliqué qui
// pourrait diverger. window.prompt/window.confirm : boîtes de dialogue natives, accessibles au
// clavier et au tactile sans construire un système de modales dédié pour cette passe.
export function ProjectCardMenu({ projectId, projectName }: { projectId: string; projectName: string }) {
  const ui = useTranslations();

  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Bug réel confirmé (étape "PRIORITÉ ABSOLUE — REFONTE VISUELLE + FONCTIONS RÉELLES", vérifié via
  // Playwright sur le site public) : `.project-card` a `overflow: hidden` (nécessaire pour arrondir
  // les coins de la vignette) — un menu `position: absolute` À L'INTÉRIEUR de la carte se fait donc
  // rogner par ce même overflow dès que la carte est courte, rendant "Supprimer" invisible et/ou
  // non cliquable (confirmé par elementFromPoint : le clic à l'endroit visuel du bouton retombait
  // sur la page derrière la carte). Un simple `position: fixed` ne suffit PAS : dès que la souris
  // survole la carte, `.project-card:hover` applique un `transform`, qui fait de la carte le
  // containing block de tout descendant `fixed` (règle CSS Transforms) — le menu se refait alors
  // piéger par le MÊME `overflow: hidden`, cette fois-ci en conditions réelles d'usage (confirmé de
  // nouveau via elementsFromPoint : le clic retombait derrière la carte dès que le curseur la
  // survolait). Seul un vrai portail React vers `document.body` échappe structurellement à TOUT
  // ancêtre (overflow, transform, filter...), quel que soit l'état de survol.
  function toggleOpen() {
    if (!open && triggerRef.current) {
      const rect = triggerRef.current.getBoundingClientRect();
      setMenuPos({ top: rect.bottom + 6, left: Math.max(8, rect.right - 176) });
    }
    setOpen((value) => !value);
  }

  useEffect(() => {
    if (!open) return;
    function closeIfOutside(event: Event) {
      const target = event.target as Node;
      const insideTrigger = containerRef.current?.contains(target);
      const insideDropdown = dropdownRef.current?.contains(target);
      if (!insideTrigger && !insideDropdown) setOpen(false);
    }
    // Le menu est `position: fixed` (voir toggleOpen) : sa position est calculée une seule fois à
    // l'ouverture, donc un défilement la rendrait visuellement détachée de son bouton — fermer au
    // scroll plutôt que de recalculer en continu (le menu n'a pas vocation à rester ouvert pendant
    // qu'on parcourt la page).
    function closeOnScroll() { setOpen(false); }
    document.addEventListener("mousedown", closeIfOutside);
    document.addEventListener("touchstart", closeIfOutside);
    window.addEventListener("scroll", closeOnScroll, { capture: true, passive: true });
    return () => {
      document.removeEventListener("mousedown", closeIfOutside);
      document.removeEventListener("touchstart", closeIfOutside);
      window.removeEventListener("scroll", closeOnScroll, true);
    };
  }, [open]);

  async function handleRename() {
    setOpen(false);
    const input = window.prompt("Nouveau nom du projet :", projectName)?.trim();
    if (!input || input === projectName) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/projects/${projectId}`, { method: "PATCH", signal: AbortSignal.timeout(30_000), headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: input }) });
      if (response.ok) router.refresh();
      else window.alert("Le renommage a échoué.");
    } catch {
      window.alert("Le renommage n’a pas pu être confirmé. Actualisez la liste pour vérifier le résultat.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDuplicate() {
    setOpen(false);
    setBusy(true);
    try {
      const response = await fetch(`/api/projects/${projectId}/duplicate`, { method: "POST", signal: AbortSignal.timeout(30_000) });
      if (response.ok) router.refresh();
      else {
        const body = await response.json().catch(() => null);
        window.alert(body?.error || "La duplication a échoué. Réessayez.");
      }
    } catch {
      window.alert("La duplication n’a pas pu être confirmée. Actualisez la liste avant de réessayer pour éviter une seconde copie.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    setOpen(false);
    const confirmed = window.confirm(`Supprimer définitivement « ${projectName} » ?\n\nCette action supprime aussi ses rendus et vidéos associés. Elle est irréversible.`);
    if (!confirmed) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/projects/${projectId}`, { method: "DELETE", signal: AbortSignal.timeout(30_000) });
      if (response.ok) router.refresh();
      else window.alert("La suppression a échoué.");
    } catch {
      window.alert("La suppression n’a pas pu être confirmée. Actualisez la liste pour vérifier le résultat.");
    } finally {
      setBusy(false);
    }
  }

  function stop(event: React.MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
  }

  return (
    <div className="project-card-menu" ref={containerRef}>
      <button
        ref={triggerRef}
        type="button"
        className="project-card-menu-trigger"
        aria-label={ui("Actions pour {0}", projectName)}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={busy}
        onClick={(event) => { stop(event); toggleOpen(); }}
      >
        ⋯
      </button>
      {open && menuPos && typeof document !== "undefined" && createPortal(
        <div ref={dropdownRef} className="project-card-menu-dropdown" role="menu" style={{ top: menuPos.top, left: menuPos.left }}>
          <button type="button" role="menuitem" onClick={(event) => { stop(event); void handleRename(); }}>{ui("Renommer")}</button>
          <button type="button" role="menuitem" onClick={(event) => { stop(event); void handleDuplicate(); }}>{ui("Dupliquer")}</button>
          <button type="button" role="menuitem" className="project-card-menu-danger" onClick={(event) => { stop(event); void handleDelete(); }}>{ui("Supprimer")}</button>
        </div>,
        document.body,
      )}
    </div>
  );
}
