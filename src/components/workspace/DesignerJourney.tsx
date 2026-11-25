"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";
import Image from "next/image";
import Link from "next/link";
import { Icon } from "@/components/ui/Icon";
import { DESIGNER_MATERIALS, DESIGNER_PHOTO_ACTIONS, DESIGNER_STYLES, type DesignerJourney as Journey } from "@/lib/workspace/designer-journey";

// Le parcours d'un DESIGNER / DÉCORATEUR (ticket « PARCOURS DESIGNER »).
//
// Cinq étapes, une seule action recommandée, puis trois bandeaux très visuels : les styles (vraies
// photos d'inspiration), les actions du Photo Studio (celles qui existent, telles qu'elles
// existent), et les matières (les VRAIES textures du catalogue en vignette). Peu de texte : ici,
// c'est l'image qui dit ce que fait le bouton.
//
// Aucun moteur n'est touché : chaque entrée ouvre un écran qui existe déjà.
export function DesignerJourney({ journey, photoHref, materialsHref }: { journey: Journey; photoHref: string; materialsHref: string }) {
  const ui = useTranslations();

  return <section className="workspace-section journey" data-testid="designer-journey">
    <div className="subhead">
      <h2>{ui("Créer, transformer, présenter")}</h2>
      <Link href="/aide" className="text-link">{ui("Besoin d'aide ? ↗")}</Link>
    </div>

    <Link href={journey.next.href} className="journey-next" data-testid="designer-next">
      <span className="journey-next-body">
        <span className="eyebrow">{ui("Prochaine action")}</span>
        <strong>{ui(journey.next.label)}</strong>
        {journey.summary
          ? <small data-field="designer-summary">{ui(journey.summary)}</small>
          : <small>{ui(journey.next.copy)}</small>}
      </span>
      <span className="journey-next-go" aria-hidden="true"><Icon name="arrow-right" size={20} /></span>
    </Link>

    <ol className="journey-grid">
      {journey.steps.map((step) => (
        <li key={step.id} className={`journey-card is-${step.state}`} data-step={step.id} data-state={step.state}>
          <Link href={step.href}>
            <span className="journey-visual">
              <Image src={step.media} alt="" fill sizes="(max-width: 900px) 100vw, 320px" style={{ objectFit: "cover" }} loading="eager" />
              <span className="journey-num" aria-hidden="true">{ui(String(step.index).padStart(2, "0"))}</span>
              {step.state === "done" && <span className="journey-done" aria-label={ui("Étape faite")}>✓</span>}
            </span>
            <span className="journey-body">
              <strong>{ui(step.title)}</strong>
              <small>{ui(step.copy)}</small>
              {step.detail && <small className="journey-detail">{ui(step.detail)}</small>}
              <span className="journey-cta">{ui(step.cta)} →</span>
            </span>
          </Link>
        </li>
      ))}
    </ol>

    {/* STYLES — chaque direction ouvre Photo Studio avec le style DÉJÀ coché. */}
    <div className="design-strip" data-testid="designer-styles">
      <p className="design-strip-title">{ui("Styles")}</p>
      <div className="design-style-row">
        {DESIGNER_STYLES.map((style) => (
          <Link key={style.id} href={`/projets/nouveau?type=photo&style=${encodeURIComponent(style.label)}`} className="design-style" data-style={style.id}>
            <span className="design-style-visual"><Image src={style.image} alt="" fill sizes="(max-width: 900px) 40vw, 200px" style={{ objectFit: "cover" }} loading="eager" /></span>
            <strong>{ui(style.label)}</strong>
          </Link>
        ))}
      </div>
    </div>

    {/* ACTIONS PHOTO STUDIO — les huit gestes réels, remontés ici plutôt que découverts au fond
       d'un panneau. Elles ouvrent le Photo Studio, qui les porte. */}
    <div className="design-strip" data-testid="designer-actions">
      <p className="design-strip-title">{ui("Sur une photo")}</p>
      <div className="design-chip-row">
        {DESIGNER_PHOTO_ACTIONS.map((action) => (
          <Link key={action.id} href={photoHref} className="design-chip" data-action={action.id}>{ui(action.label)}</Link>
        ))}
      </div>
    </div>

    {/* MATIÈRES — la vraie texture du catalogue en vignette, jamais un aplat inventé. */}
    <div className="design-strip" data-testid="designer-materials">
      <p className="design-strip-title">{ui("Matières")}</p>
      <div className="design-material-row">
        {DESIGNER_MATERIALS.map((material) => (
          <Link key={material.id} href={materialsHref} className="design-material" data-material={material.id}>
            <span className="design-material-visual" style={material.thumbnail ? undefined : { background: material.swatch }}>
              {/* Vignette DÉJÀ à la bonne taille (96 px, voir scripts/build-material-thumbnails.mjs),
                  servie telle quelle : passer onze textures d'un mégaoctet par l'optimiseur au
                  chargement de la page en laissait plusieurs vides — constaté en production. */}
              {material.thumbnail && <Image src={material.thumbnail} alt="" width={96} height={96} unoptimized loading="eager" />}
            </span>
            <small>{ui(material.label)}</small>
          </Link>
        ))}
      </div>
    </div>
  </section>;
}
