"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useEffect, useState } from "react";
import { Icon, type IconName } from "@/components/ui/Icon";

export interface MobileMoreItem { id: string; label: string; icon?: IconName; onSelect: () => void; pressed?: boolean; disabled?: boolean }

// LA BARRE DU TÉLÉPHONE (≤ 760 px). Sur une capture Android réelle, trois barres s'empilaient
// au-dessus et au-dessous de la scène — la pièce, huit pastilles de vue et d'export qui défilaient
// (« Exporter » coupé au bord), sept outils en bas (« Visite 360 » coupé) — et les niveaux
// disparaissaient dessous. Il n'en reste qu'une, au pouce : la pièce, la vue, ajouter, et « Plus »
// pour tout le reste. Chaque commande fait au moins 48 px ; aucune n'est cachée dans un défilement.
// Sur ordinateur, cette barre n'existe pas (CSS) : la barre d'outils et les actions de présentation
// restent celles de toujours.
export function StudioMobileBar({ roomLabel, onRoom, onDone, view, onAdd, more, notice }: {
  roomLabel: string;
  onRoom: () => void;
  /** Un objet est sélectionné : « Terminé » prend la place de la pièce, le temps de la retouche. */
  onDone?: () => void;
  /** La vue qu'on OBTIENT en touchant le bouton : « Intérieur » depuis le dessus, « Dessus » depuis l'intérieur. */
  view: { label: string; ariaLabel: string; icon: IconName; onSelect: () => void };
  onAdd: () => void;
  more: MobileMoreItem[];
  notice?: string | null;
}) {
  const ui = useTranslations();

  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [open]);
  return <>
    <nav className="studio-mobile-bar" aria-label={ui("Commandes essentielles")}>
      {onDone
        ? <button type="button" className="studio-mobile-done" onClick={onDone}><Icon name="check" size={18} /><span>{ui("Terminé")}</span></button>
        : <button type="button" className="studio-mobile-room" onClick={onRoom} aria-label={ui("Pièce : {0}", roomLabel)}><Icon name="plan" size={18} /><span>{roomLabel}</span></button>}
      <button type="button" onClick={view.onSelect} aria-label={ui(view.ariaLabel)}><Icon name={view.icon} size={18} /><span>{ui(view.label)}</span></button>
      <button type="button" className="studio-mobile-add" onClick={onAdd}><Icon name="plus" size={18} /><span>{ui("Ajouter")}</span></button>
      <button type="button" className="studio-mobile-more-toggle" aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen((value) => !value)}><Icon name="tools" size={18} /><span>{ui("Plus")}</span></button>
    </nav>
    {open && <div className="studio-mobile-more" role="dialog" aria-label={ui("Plus de commandes")}>
      <div className="studio-mobile-more-head">
        <strong>{ui("Plus de commandes")}</strong>
        <button type="button" onClick={() => setOpen(false)}>{ui("Fermer")}</button>
      </div>
      {notice && <p className="studio-mobile-more-notice" role="alert">{ui(notice)}</p>}
      <div className="studio-mobile-more-grid">
        {more.map((item) => <button key={item.id} type="button" disabled={item.disabled} aria-pressed={item.pressed} onClick={() => { setOpen(false); item.onSelect(); }}>
          {item.icon && <Icon name={item.icon} size={17} />}<span>{ui(item.label)}</span>
        </button>)}
      </div>
    </div>}
  </>;
}
