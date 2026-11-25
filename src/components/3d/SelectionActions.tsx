"use client";

import { useId, useState } from "react";
import { useTranslations } from "@/components/i18n/LanguageProvider";
import { Icon } from "@/components/ui/Icon";
import { isRoomFunction, ROOM_FUNCTIONS, type RoomFunction } from "@/lib/3d/room-definitions";
import type { ResolvedEntity } from "@/lib/3d/types";

/** Meaning and removal stay next to the selected object, in both Studio modes. */
export function SelectionActions({ entity, onDefineRoom, onConfirmWall, wallConfirmed, onChooseRoom, onDelete, error }: {
  entity: ResolvedEntity;
  onDefineRoom: (name: string, type: RoomFunction) => boolean;
  onConfirmWall: () => void;
  wallConfirmed: boolean;
  onChooseRoom: () => void;
  onDelete?: () => void;
  error: string | null;
}) {
  const ui = useTranslations();
  const fieldId = useId();
  const [name, setName] = useState(entity.name ?? "");
  const [roomType, setRoomType] = useState<RoomFunction | "">(isRoomFunction(entity.roomType) ? entity.roomType : "");
  const [applied, setApplied] = useState(false);
  const room = entity.entityType === "room";
  if (!room && entity.entityType !== "wall" && !onDelete && !error) return null;
  return <section className="selection-actions" data-guide="selection" aria-label={ui("Modifier la sélection")}>
    {room ? <form onSubmit={event => {
      event.preventDefault();
      if (roomType) setApplied(onDefineRoom(name.trim(), roomType));
    }}>
      <div className="selection-actions-heading"><Icon name="plan" size={20} /><strong>{ui("À quoi sert cette pièce ?")}</strong></div>
      <label htmlFor={`${fieldId}-function`}>{ui("Fonction de la pièce")}</label>
        <select id={`${fieldId}-function`} value={roomType} required onChange={event => {
          const type = event.target.value;
          if (!isRoomFunction(type)) return;
          setRoomType(type); setApplied(false);
          // Replace only a generated/default label, never a custom name.
          if (!name.trim() || /^(Pièce|Room)\s+\d+$/i.test(name.trim()) || ROOM_FUNCTIONS.some(([, label]) => ui(label) === name)) {
            setName(ui(ROOM_FUNCTIONS.find(([id]) => id === type)![1]));
          }
        }}>
          <option value="" disabled>{ui("Choisir une fonction")}</option>
          {ROOM_FUNCTIONS.map(([id, label]) => <option key={id} value={id}>{ui(label)}</option>)}
        </select>
      <label htmlFor={`${fieldId}-name`}>{ui("Nom de la pièce")}</label>
        <input id={`${fieldId}-name`} value={name} required maxLength={100} onChange={event => { setName(event.target.value); setApplied(false); }} />
      <p>{ui("Ce nom et cette fonction seront utilisés dans les pièces du projet et les propositions d’aménagement.")}</p>
      <button className="selection-primary" type="submit" disabled={!roomType || !name.trim()}><Icon name="check" size={17} />{ui("Appliquer à la pièce")}</button>
      {(applied || entity.semanticSource === "user") && <span className="selection-saved" role="status"><Icon name="check" size={14} />{ui("Fonction définie par vous")}</span>}
    </form> : entity.entityType === "wall" ? <>
      <div className="selection-actions-heading"><Icon name="structure" size={20} /><strong>{ui("Rôle de cet élément : mur")}</strong></div>
      <button className="selection-primary" type="button" disabled={wallConfirmed} onClick={onConfirmWall}><Icon name="check" size={17} />{ui(wallConfirmed ? "Mur confirmé par vous" : "Confirmer comme mur")}</button>
      <p>{ui("Pour nommer une cuisine, une chambre ou une salle de bain, sélectionnez la pièce : sa fonction concerne tout l’espace.")}</p>
      <button type="button" className="selection-secondary" onClick={onChooseRoom}><Icon name="plan" size={17} />{ui("Identifier une pièce")}<Icon name="arrow-right" size={16} /></button>
    </> : null}
    {onDelete && <div className="selection-removal">
      <button type="button" className="selection-delete" onClick={onDelete}><Icon name="trash" size={17} />{ui(room ? "Retirer cette pièce" : entity.entityType === "boundary" ? "Masquer cette clôture" : "Supprimer cet élément")}</button>
      <p>{ui(room ? "Retire la pièce de la liste des espaces à aménager. Les murs, le sol et le mobilier restent en place." : entity.entityType === "wall" ? "Retire ce mur et ses portes et fenêtres. Les pièces sont recalculées." : "Vous pouvez revenir en arrière avec Annuler.")}</p>
    </div>}
    {error && <p className="edit-rejected" role="alert">{ui("Modification refusée : ")}{ui(error)}</p>}
  </section>;
}
