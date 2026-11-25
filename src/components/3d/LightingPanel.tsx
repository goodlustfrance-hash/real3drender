"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { findEnvironmentPreset } from "@/lib/3d/environment-catalog";
import { AMBIANCE_PRESETS, type AmbianceChoice } from "@/lib/3d/ambiance-presets";
import { SEASON_PRESETS } from "@/lib/3d/season-catalog";

// Mode Simple uniquement (étape "Lighting / Environment / Camera", point 7) : un seul clic choisit
// une ambiance complète (environnement + lumière à la fois) — jamais de curseur technique
// (roughness/intensité brute) à ce stade, conformément à "ne pas surcharger cette étape". Le Mode
// Pro pourra plus tard exposer les réglages fins (voir le rapport d'étape).
//
// Étape "PASSE CIBLÉE STUDIO 3D" (point 3) : le même panneau porte désormais les ambiances
// EXTÉRIEURES (journée claire, golden hour, coucher de soleil, nuit douce) et les SAISONS. Saison
// et ambiance restent deux réglages indépendants : choisir une saison propose l'ambiance qui va
// avec, mais changer d'ambiance ensuite ne remet jamais la saison à zéro.
const GROUPS: Array<AmbianceChoice["group"]> = ["Intérieur", "Extérieur"];

export function LightingPanel({ activeAmbianceId, onPick, activeSeasonId, onPickSeason, onClose }: { activeAmbianceId: string | null; onPick: (choice: AmbianceChoice) => void; activeSeasonId: string | null; onPickSeason: (seasonId: string | null) => void; onClose: () => void }) {
  const ui = useTranslations();

  return <aside className="entity-panel" aria-label={ui("Choisir une ambiance lumineuse et une saison")}>
    <div className="entity-panel-head">
      <p className="eyebrow">{ui("Ambiance & saison")}</p>
      <button type="button" className="entity-panel-clear" onClick={onClose}>{ui("Fermer")}</button>
    </div>

    {GROUPS.map((group) => (
      <div className="structure-group" key={group}>
        <p className="structure-group-title">{ui("Ambiance — ")}{ui(group)}</p>
        <div className="edit-actions">
          {AMBIANCE_PRESETS.filter((choice) => choice.group === group).map((choice) => (
            <button key={choice.id} type="button" className={choice.id === activeAmbianceId ? "is-selected" : undefined} aria-pressed={choice.id === activeAmbianceId} onClick={() => onPick(choice)} style={{ flex: "1 1 40%", padding: 12 }}><span aria-hidden="true" style={{display:"block",height:40,borderRadius:6,marginBottom:6,background:`linear-gradient(145deg, ${findEnvironmentPreset(choice.environmentId)?.background??"#ddd"} 55%, #958c7f 55%, #c7b8a0)`}} /><span>{ui(choice.label)}</span></button>
          ))}
        </div>
      </div>
    ))}

    <div className="structure-group">
      <p className="structure-group-title">{ui("Saison")}</p>
      <div className="season-grid">
        {SEASON_PRESETS.map((season) => (
          <button
            key={season.id}
            type="button"
            className={`season-choice${season.id === activeSeasonId ? " is-active" : ""}`}
            aria-pressed={season.id === activeSeasonId}
            title={ui(season.description)}
            onClick={() => onPickSeason(season.id === activeSeasonId ? null : season.id)}
          >
            <span className="season-swatch" aria-hidden="true" style={{ background: `linear-gradient(135deg, ${season.foliage}, ${season.groundTint ?? season.shrub})` }} />
            <strong>{season.name}</strong>
          </button>
        ))}
      </div>
      <p className="edit-hint">{ui("Une saison teinte la végétation et la pelouse de la scène, et propose l'ambiance lumineuse qui lui correspond. Cliquez à nouveau sur la saison active pour revenir à la palette neutre. Elle ne modifie ni le plan, ni les matériaux minéraux (dallage, gravier, béton).")}</p>
    </div>

    <p className="entity-panel-note">{ui("L'ambiance choisie règle à la fois le fond de la scène et l'éclairage, sans jamais modifier le plan. Ambiance et saison sont transmises telles quelles au rendu photoréaliste.")}</p>
  </aside>;
}
