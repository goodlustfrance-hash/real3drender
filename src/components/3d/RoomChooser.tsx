"use client";
import type { Level, PlanUnit, Room } from "@/types";
import { toMeters } from "@/lib/3d/coordinates";

// CHOISIR LA PIÈCE À AMÉNAGER — le point d'entrée de l'atelier sur un projet DÉJÀ IMPORTÉ.
//
// Avant ce ticket, la seule façon d'entrer dans une pièce était un `<details>` replié, coincé entre
// les boutons d'export et le sélecteur de niveaux, contenant une liste déroulante. Sur un projet de
// démonstration à une seule pièce, cela ne se voyait pas. Sur Villa Mimoun — deux niveaux, six
// pièces — l'utilisateur cliquait « Aménager » puis « Intérieur » sans qu'aucune pièce ne soit
// jamais active : la caméra restait donc sur la vue extérieure enregistrée du projet.
//
// Ce panneau ne remplace aucun moteur : il appelle exactement le `frameRoom` existant. Il rend
// seulement visible, et réellement choisissable, ce que le Studio savait déjà faire.
export function RoomChooser({ rooms, levels, activeLevelId, unit, title, onChooseLevel, onEnter, onWhole, hint }: {
  rooms: Room[];
  levels: Level[];
  activeLevelId: string | null;
  unit: PlanUnit;
  title?: string;
  hint?: string;
  onChooseLevel: (levelId: string) => void;
  onEnter: (roomId: string) => void;
  onWhole?: () => void;
}) {
  const shown = rooms.filter((room) => !activeLevelId || !room.levelId || room.levelId === activeLevelId);
  // Miniature : les pièces RÉELLES du niveau, celle de la carte en évidence. Aucun dessin inventé —
  // ce sont les polygones du plan, dans le repère du plan.
  const points = shown.flatMap((room) => room.polygon ?? []);
  const minX = Math.min(...points.map((p) => p.x), 0), minY = Math.min(...points.map((p) => p.y), 0);
  const width = Math.max(1, Math.max(...points.map((p) => p.x), 1) - minX), height = Math.max(1, Math.max(...points.map((p) => p.y), 1) - minY);

  return <section className="room-chooser" aria-label="Choisir la pièce à aménager">
    <h3>{title ?? "Choisissez la pièce à aménager"}</h3>
    {levels.length > 1 && <div className="room-chooser-levels" role="group" aria-label="Niveau">
      {levels.map((level) => <button key={level.id} type="button" aria-pressed={level.id === activeLevelId} className={level.id === activeLevelId ? "is-active" : undefined} onClick={() => onChooseLevel(level.id)}>{level.name}</button>)}
    </div>}
    {shown.length === 0
      ? <p className="entity-panel-empty">Aucune pièce exploitable sur ce niveau. Créez-en une avec ses cotes, ou délimitez une zone à aménager.</p>
      : <ul className="room-chooser-grid">
        {shown.map((room) => <li key={room.id}>
          <button type="button" data-room={room.id} onClick={() => onEnter(room.id)}>
            <svg viewBox={`${minX - width * .04} ${minY - height * .04} ${width * 1.08} ${height * 1.08}`} aria-hidden="true">
              {shown.map((other) => other.polygon && <polygon key={other.id} points={other.polygon.map((p) => `${p.x},${p.y}`).join(" ")} className={other.id === room.id ? "is-target" : undefined} strokeWidth={width / 160} />)}
            </svg>
            <span className="room-chooser-name">{room.name}</span>
            <span className="room-chooser-meta">
              {room.estimatedArea !== undefined ? `${(room.estimatedArea * toMeters(1, unit) ** 2).toFixed(1)} m²` : "Surface non renseignée"}
              {room.levelId && levels.length > 1 ? ` · ${levels.find((level) => level.id === room.levelId)?.name ?? "Niveau"}` : ""}
            </span>
            <span className="room-chooser-action">Aménager</span>
          </button>
        </li>)}
      </ul>}
    {hint && <p className="entity-panel-note">{hint}</p>}
    {onWhole && <button type="button" className="room-chooser-whole" onClick={onWhole}>Voir toute la maison</button>}
  </section>;
}
