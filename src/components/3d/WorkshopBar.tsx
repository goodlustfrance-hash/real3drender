"use client";
import type { Level, Room } from "@/types";

// BANDEAU DE L'ATELIER — « projet / niveau / pièce », toujours visible pendant qu'on aménage.
//
// Il remplace le `<details>` replié « Atelier par pièce » comme repère principal : une fois dans
// une pièce, l'utilisateur doit voir OÙ il travaille, et pouvoir en sortir ou en changer sans
// rouvrir un tiroir. Les actions qu'il porte sont exactement celles qui existaient déjà (frameRoom,
// wholeHouse) — rien de nouveau côté moteur.
export function WorkshopBar({ projectName, level, room, saveLabel, onChangeRoom, onWhole }: {
  projectName?: string;
  level?: Level;
  room: Room;
  /** État d'enregistrement réel du projet (« Enregistré », « Enregistrement… »), jamais une promesse. */
  saveLabel?: string | null;
  onChangeRoom: () => void;
  onWhole: () => void;
}) {
  return <div className="workshop-bar" aria-label="Pièce en cours d'aménagement">
    <p className="workshop-bar-path">
      {projectName && <><span className="workshop-bar-project">{projectName}</span><span aria-hidden="true"> · </span></>}
      <span className="workshop-bar-level">{level?.name ?? "Niveau non renseigné"}</span>
      <span aria-hidden="true"> · </span>
      <strong className="workshop-bar-room">{room.name}</strong>
      {saveLabel && <span className="workshop-bar-save">{saveLabel}</span>}
    </p>
    <div className="workshop-bar-actions">
      <button type="button" aria-label="Changer de pièce" onClick={onChangeRoom}><span className="label-long">Changer de pièce</span><span className="label-short" aria-hidden="true">Pièces</span></button>
      <button type="button" aria-label="Toute la maison" onClick={onWhole}><span className="label-long">Toute la maison</span><span className="label-short" aria-hidden="true">Maison</span></button>
    </div>
  </div>;
}
