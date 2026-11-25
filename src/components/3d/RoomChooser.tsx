"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import type { Level, PlanUnit, ProjectPlan, Room } from "@/types";
import { toMeters } from "@/lib/3d/coordinates";
import { roomOpeningCount } from "@/lib/3d/workshop-room";
import { hasDrawnName } from "@/lib/building/drawn-names";
import { isVoidRoom } from "@/lib/3d/room-view";

// CHOISIR LA PIÈCE À AMÉNAGER — le point d'entrée de l'atelier sur un projet DÉJÀ IMPORTÉ.
//
// Avant ce ticket, la seule façon d'entrer dans une pièce était un `<details>` replié, coincé entre
// les boutons d'export et le sélecteur de niveaux, contenant une liste déroulante. Sur un projet de
// démonstration à une seule pièce, cela ne se voyait pas. Sur Villa Mimoun — deux niveaux, six
// pièces — l'utilisateur cliquait « Aménager » puis « Intérieur » sans qu'aucune pièce ne soit
// jamais active : la caméra restait donc sur la vue extérieure enregistrée du projet.
//
// LA DEUXIÈME MOITIÉ DU PROBLÈME était que la liste n'aidait pas à RECONNAÎTRE : « Pièce 1, Pièce 2,
// Pièce 3 » ne dit rien d'une maison, surtout quand ces trois entrées ne sont pas les pièces. Chaque
// carte porte maintenant le nom que le dossier écrit quand il en écrit un, la surface, les
// ouvertures qui y donnent, et l'empreinte du niveau avec la pièce en évidence. Ce qui n'est pas sûr
// est dit tel quel — « à confirmer » — et rangé à part, jamais présenté comme une pièce ordinaire.
//
// Ce panneau ne remplace aucun moteur : il appelle exactement le `frameRoom` existant.

/** Une pièce dont la géométrie n'est pas établie ne se mélange pas aux autres. */
const toConfirm = (room: Room) => room.reconstructionStatus === "needs_confirmation";
/** UN VIDE N'EST PAS UNE PIÈCE. Quand le dossier écrit « Vide sur RDC », « Trémie » ou « Double
 *  hauteur », il dit qu'il n'y a pas de plancher : y poser un canapé le ferait flotter au-dessus du
 *  séjour. La dalle déduite ne le sait pas (elle couvre tout l'étage) — le nom écrit, si. */
const isVoid = isVoidRoom;

export function RoomChooser({ rooms, levels, activeLevelId, unit, plan, title, onChooseLevel, onEnter, onWhole, onFixBoundary, onEdit, hint }: {
  rooms: Room[];
  levels: Level[];
  activeLevelId: string | null;
  unit: PlanUnit;
  plan?: ProjectPlan;
  title?: string;
  hint?: string;
  onChooseLevel: (levelId: string) => void;
  onEnter: (roomId: string) => void;
  onWhole?: () => void;
  onEdit?: (roomId: string) => void;
  /** Ouvrir les outils de structure pour tracer la limite qui manque. */
  onFixBoundary?: () => void;
}) {
  const ui = useTranslations();

  const shown = rooms.filter((room) => !activeLevelId || !room.levelId || room.levelId === activeLevelId);
  const voids = shown.filter(isVoid);
  const sure = shown.filter((room) => !toConfirm(room) && !isVoid(room));
  const unsure = shown.filter((room) => toConfirm(room) && !isVoid(room));
  // Miniature : les pièces RÉELLES du niveau, celle de la carte en évidence. Aucun dessin inventé —
  // ce sont les polygones du plan, dans le repère du plan.
  const points = shown.flatMap((room) => room.polygon ?? []);
  const minX = Math.min(...points.map((p) => p.x), 0), minY = Math.min(...points.map((p) => p.y), 0);
  const width = Math.max(1, Math.max(...points.map((p) => p.x), 1) - minX), height = Math.max(1, Math.max(...points.map((p) => p.y), 1) - minY);
  const squareMetre = toMeters(1, unit) ** 2;
  // Les noms écrits sur la planche que la géométrie ne referme pas : ils existent, l'atelier ne
  // peut pas encore y entrer, et le taire serait pire que le dire.
  const orphans = (plan?.documentedSpaces ?? []).filter((space) => !space.represented && space.reason !== "exterior_space"
    && (!activeLevelId || !space.levelId || space.levelId === activeLevelId));

  const card = (room: Room) => <li key={room.id}>
    <button type="button" data-room={room.id} onClick={() => onEnter(room.id)} className={toConfirm(room) ? "is-unsure" : undefined}>
      <svg viewBox={`${minX - width * .04} ${minY - height * .04} ${width * 1.08} ${height * 1.08}`} aria-hidden="true">
        {shown.map((other) => other.polygon && <polygon key={other.id} points={other.polygon.map((p) => `${p.x},${p.y}`).join(" ")} className={other.id === room.id ? "is-target" : undefined} strokeWidth={width / 160} />)}
      </svg>
      <span className="room-chooser-name">
        {room.name}
        {room.semanticSource === "user" && <em>{ui("défini par vous")}</em>}
        {room.semanticSource !== "user" && room.reconstructionStatus === "documented" && <em title={ui("Nom écrit sur le plan du dossier")}>{ui("plan")}</em>}
        {room.semanticSource !== "user" && hasDrawnName(room) && <em className="is-drawn" title={ui(room.reconstructionNote)}>{ui("d'après le dessin")}</em>}
        {toConfirm(room) && <em className="is-unsure" title={ui(room.reconstructionNote ?? "Contour à confirmer")}>{ui("à confirmer")}</em>}
      </span>
      <span className="room-chooser-meta">
        {ui(room.estimatedArea !== undefined ? `${(room.estimatedArea * squareMetre).toFixed(1)} m²` : "Surface non renseignée")}
        {ui(room.levelId && levels.length > 1 ? ` · ${levels.find((level) => level.id === room.levelId)?.name ?? "Niveau"}` : "")}
        {ui((() => {
          const { doors, windows } = roomOpeningCount(room, plan);
          return doors + windows > 0 ? ` · ${[doors ? ui("{0} porte{1}", doors, doors > 1 ? "s" : "") : "", windows ? ui("{0} fenêtre{1}", windows, windows > 1 ? "s" : "") : ""].filter(Boolean).join(", ")}` : "";
        })())}
      </span>
      <span className="room-chooser-action">{ui("Aménager")}</span>
    </button>
    {onEdit && <button className="room-chooser-edit" type="button" aria-label={ui("Nommer et définir {0}", room.name)} onClick={() => onEdit(room.id)}>{ui("Nommer / définir")}</button>}
  </li>;

  return <section className="room-chooser" data-guide="room-list" aria-label={ui("Choisir la pièce à aménager")}>
    <h3>{ui(title ?? "Choisissez la pièce à aménager")}</h3>
    {levels.length > 1 && <div className="room-chooser-levels" role="group" aria-label={ui("Niveau")}>
      {levels.map((level) => <button key={level.id} type="button" aria-pressed={level.id === activeLevelId} className={level.id === activeLevelId ? "is-active" : undefined} onClick={() => onChooseLevel(level.id)}>{level.name}</button>)}
    </div>}
    {shown.length === 0
      ? <p className="entity-panel-empty">{ui("Aucune pièce exploitable sur ce niveau. Créez-en une avec ses cotes, ou délimitez une zone à aménager.")}</p>
      : activeLevelId || levels.length <= 1
        ? <ul className="room-chooser-grid">{sure.map(card)}</ul>
        // SANS NIVEAU CHOISI, LA LISTE SUIT LA MAISON : RDC d'abord, puis les étages, chacun avec
        // ses pièces. Une liste unique triée par surface mettait le vide sur séjour de l'étage
        // avant le séjour du rez-de-chaussée — l'inverse de la façon dont on parcourt un plan.
        : <>{levels.map((level) => {
          const ofLevel = sure.filter((room) => room.levelId === level.id);
          return ofLevel.length === 0 ? null : <div key={level.id} className="room-chooser-level">
            <h4>{level.name}</h4>
            <ul className="room-chooser-grid">{ofLevel.map(card)}</ul>
          </div>;
        })}</>}
    {unsure.length > 0 && <details className="room-chooser-unsure">
      <summary>{unsure.length} {ui(" espace")}{ui(unsure.length > 1 ? "s" : "")} {ui(" à confirmer")}</summary>
      <p className="entity-panel-note">{ui("Fermés par la géométrie mais sans nom lu sur le plan, et trop petits pour être une pièce à coup sûr : placard, gaine ou dégagement. Vous pouvez les aménager, leur contour reste à vérifier.")}</p>
      <ul className="room-chooser-grid">{unsure.map(card)}</ul>
    </details>}
    {voids.length > 0 && <p className="entity-panel-note room-chooser-voids"><strong>{ui("Sans plancher :")}</strong> {voids.map((room) => `${room.name} (${room.estimatedArea !== undefined ? `${(room.estimatedArea * squareMetre).toFixed(1)} m²` : "surface inconnue"})`).join(", ")} {ui(" — le dossier le nomme comme un vide ; rien ne s’y pose.")}</p>}
    {orphans.length > 0 && <div className="room-chooser-orphans">
      <p className="entity-panel-note"><strong>{ui("Nommés sur le plan, sans limite fermée :")}</strong> {ui([...new Set(orphans.map((space) => space.label))].join(", "))}{ui(". Le dossier écrit ce nom, mais aucun mur ni aucune baie n’y referme d’espace — tracez la limite manquante pour pouvoir y entrer.")}</p>
      {onFixBoundary && <button type="button" onClick={onFixBoundary}>{ui("Corriger la limite")}</button>}
    </div>}
    {hint && <p className="entity-panel-note">{ui(hint)}</p>}
    {onWhole && <button type="button" className="room-chooser-whole" onClick={onWhole}>{ui("Voir toute la maison")}</button>}
  </section>;
}
