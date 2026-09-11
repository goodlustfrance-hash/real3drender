"use client";
import Image from "next/image";
import { STAGING_GROUPS, STAGING_PRESETS } from "@/lib/render/staging-catalog";

// MISE EN SITUATION — un seul sélecteur pour tout le produit (ticket « SIMPLIFIER REAL3DRENDER »,
// points 4 et 18 : « Les 13 décors doivent être accessibles dans DÉCORER et/ou RENDU sans créer deux
// systèmes concurrents »).
//
// Il était déjà rendu à l'identique dans RenderPanel ; DÉCORER en avait besoin aussi. Deux copies du
// même balisage auraient divergé au premier ajustement — et un décor présent d'un côté, absent de
// l'autre, est exactement le genre d'incohérence que ce ticket cherche à supprimer.
//
// Ce que choisir un décor fait RÉELLEMENT : ouvrir DECOR_LOCK pour la prochaine génération (voir
// lockSystemFor, geometry-lock.ts). ARCHITECTURE_LOCK, lui, reste actif quoi qu'il arrive — un décor
// ne peut jamais déplacer un mur, une ouverture ou une toiture.
export function StagingPicker({ stagingId, onStagingChange }: { stagingId: string | null; onStagingChange: (stagingId: string | null) => void }) {
  return <div className="structure-group" data-section="staging">
    <p className="structure-group-title">Mise en situation</p>
    <div className="staging-grid" data-testid="staging-grid">
      <button type="button" data-staging="" className={`staging-card${stagingId === null ? " is-active" : ""}`} aria-pressed={stagingId === null} onClick={() => onStagingChange(null)}>
        <span className="staging-card-body"><strong>Conforme au projet</strong><small>Aucun décor ajouté : la scène est rendue telle qu&apos;elle est composée.</small></span>
      </button>
      {STAGING_GROUPS.map((group) => STAGING_PRESETS.filter((preset) => preset.group === group).map((preset) => (
        <button key={preset.id} type="button" data-staging={preset.id} className={`staging-card${stagingId === preset.id ? " is-active" : ""}`} aria-pressed={stagingId === preset.id} onClick={() => onStagingChange(preset.id)}>
          <Image src={preset.thumbnail} alt="" width={132} height={88} className="staging-card-thumb" unoptimized />
          <span className="staging-card-body"><strong>{preset.name}</strong><small>{preset.summary}</small></span>
        </button>
      )))}
    </div>
    {/* ARCHITECTURE_LOCK vs DECOR_LOCK (point 17), dit en clair à l'utilisateur. */}
    <p className="edit-hint">Architecture <strong>verrouillée</strong> — murs, ouvertures, toiture, volumes, piscine et terrasses ne bougent pas. Décor <strong>modifiable</strong> dès qu&apos;une mise en situation est choisie. Les vignettes sont des indicateurs d&apos;ambiance produits depuis notre propre rendu, pas des résultats.</p>
  </div>;
}
