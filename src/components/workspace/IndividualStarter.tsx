"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";
import Image from "next/image";
import Link from "next/link";
import { Icon } from "@/components/ui/Icon";
import type { IndividualStarter as Starter } from "@/lib/workspace/individual-journey";

// Le point de départ d'un PARTICULIER (ticket « PARCOURS PARTICULIER SIMPLE ET LUDIQUE »).
//
// Quatre grandes images, quatre phrases, quatre boutons : transformer une pièce, imaginer, partir
// de ses plans, aménager l'extérieur. En dessous, la même chose en plus discret pour tout le reste
// — rien n'est retiré, tout n'est simplement plus au même niveau.
//
// Aucune capacité ajoutée ici : chaque carte ouvre un écran qui existe déjà, choisi en fonction de
// ce que le compte possède au moment où la page est rendue.
export function IndividualStarter({ starter }: { starter: Starter }) {
  const ui = useTranslations();

  return <section className="workspace-section starter" data-testid="individual-starter">
    <div className="subhead">
      <h2>{ui("Par où commencer ?")}</h2>
      <Link href="/aide" className="text-link">{ui("Besoin d'aide ? ↗")}</Link>
    </div>

    <div className="starter-grid">
      {starter.actions.map((action, index) => (
        <Link key={action.id} href={action.href} className="starter-card" data-starter={action.id}>
          <span className="starter-visual">
            <Image src={action.media} alt="" fill sizes="(max-width: 900px) 100vw, 50vw" style={{ objectFit: "cover" }} priority={index === 0} loading={index === 0 ? "eager" : undefined} />
            <span className="starter-overlay" aria-hidden="true" />
          </span>
          <span className="starter-body">
            <strong>{ui(action.title)}</strong>
            <small>{ui(action.copy)}</small>
            <span className="starter-cta">{ui(action.cta)} <Icon name="arrow-right" size={14} /></span>
          </span>
        </Link>
      ))}
    </div>

    <div className="starter-secondary" data-testid="starter-secondary">
      <span className="starter-secondary-label">{ui("Et aussi")}</span>
      {starter.secondary.map((item) => (
        <Link key={item.id} href={item.href} className="starter-chip" data-secondary={item.id}>{ui(item.label)}</Link>
      ))}
    </div>
  </section>;
}
