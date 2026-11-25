"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { StarRating } from "@/components/ui/StarRating";

export interface CarouselSlide { id: string; quote: string; authorName: string; role?: string; company?: string; imageUrl?: string; rating?: number }

/** Vitesse du défilement, en pixels par seconde. Volontairement LENTE : le ticket demande « lent et
 *  élégant », et une bande de témoignages qui défile vite se lit mal — on doit avoir le temps de
 *  finir une citation avant qu'elle ne sorte. */
const SPEED_PX_PER_SECOND = 26;
/** Reprise du défilement après une interaction manuelle : assez long pour ne pas arracher la bande
 *  des mains de quelqu'un qui vient de la faire glisser. */
const RESUME_DELAY_MS = 2200;

/** Bande de témoignages premium (ticket « FINITION ADMIN & VITRINE », point 12).
 *
 *  Le défilement est piloté par `scrollLeft` dans un conteneur réellement défilable — jamais par une
 *  translation CSS. C'est ce choix qui permet TOUT le reste sans compromis :
 *   — le geste tactile est le défilement NATIF du navigateur : inertie, rebond, précision, rien à
 *     réimplémenter (un `transform` animé aurait imposé un faux glisser, toujours moins bon) ;
 *   — la boucle est sans couture : la liste est rendue deux fois et, dès que le défilement dépasse
 *     la moitié, on retranche cette moitié — le contenu au même pixel, aucune coupure visible ;
 *   — le survol, le focus clavier et le doigt suspendent l'avance, qui reprend seule ensuite ;
 *   — `prefers-reduced-motion` ne « ralentit » pas l'animation : il la supprime, et la bande
 *     redevient une simple rangée que l'on fait défiler soi-même.
 *
 *  Le doublon est un doublon TECHNIQUE, jamais visible : il n'existe que pour que la fin rejoigne le
 *  début. `aria-hidden` le retire des lecteurs d'écran, qui n'entendent chaque témoignage qu'une
 *  fois. Sous 3 témoignages, aucune bande ne défile : une boucle de deux cartes serait une
 *  répétition évidente, on affiche alors une grille fixe. */
/** Le réglage système est lu comme ce qu'il est : une source extérieure à React, souscrite plutôt
 *  que recopiée dans un état. Au rendu serveur on suppose « pas de réduction » (aucun media query
 *  n'existe là-bas) ; le client tranche dès le premier rendu, avant la moindre animation. */
function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const query = window.matchMedia("(prefers-reduced-motion: reduce)");
      query.addEventListener("change", onChange);
      return () => query.removeEventListener("change", onChange);
    },
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => false,
  );
}

export function TestimonialsCarousel({ slides, isDemo }: { slides: CarouselSlide[]; isDemo: boolean }) {
  const ui = useTranslations();

  const trackRef = useRef<HTMLDivElement | null>(null);
  const [paused, setPaused] = useState(false);
  const reduced = usePrefersReducedMotion();
  const resumeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Position de défilement en FLOTTANT — voir l'effet plus bas : `scrollLeft` est arrondi par le
   *  navigateur, la relire perdrait l'avance sous-pixel de chaque image. */
  const position = useRef(0);

  const loops = slides.length >= 3;

  const holdThenResume = useCallback(() => {
    setPaused(true);
    if (resumeTimer.current) clearTimeout(resumeTimer.current);
    resumeTimer.current = setTimeout(() => setPaused(false), RESUME_DELAY_MS);
  }, []);

  useEffect(() => {
    const track = trackRef.current;
    if (!track || reduced || !loops) return;
    let frame = 0;
    let last = performance.now();
    const step = (now: number) => {
      const elapsed = now - last;
      last = now;
      if (paused) {
        // En pause, c'est le DOM qui fait autorité : la personne peut avoir fait glisser la bande,
        // et la reprise doit partir d'où elle l'a laissée.
        position.current = track.scrollLeft;
      } else {
        // La position est tenue en flottant ICI, jamais relue depuis `scrollLeft` : le navigateur
        // arrondit cette propriété à l'entier, et à 26 px/s (≈ 0,43 px par image) l'arrondi
        // avalait la quasi-totalité de l'avance — la bande rampait à 3 px/s au lieu de 26.
        position.current += (SPEED_PX_PER_SECOND * elapsed) / 1000;
        const half = track.scrollWidth / 2;
        // Le retranchement se fait AVANT l'écriture : le navigateur ne peint jamais la position
        // hors boucle, donc aucun saut n'est visible.
        if (half > 0 && position.current >= half) position.current -= half;
        track.scrollLeft = position.current;
      }
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [paused, reduced, loops]);

  useEffect(() => () => { if (resumeTimer.current) clearTimeout(resumeTimer.current); }, []);

  if (slides.length === 0) return null;
  const rendered = loops && !reduced ? [...slides, ...slides] : slides;

  return (
    <div className="testimonial-marquee" data-paused={paused} data-loops={loops && !reduced}
      onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)} onBlurCapture={() => setPaused(false)}
      onTouchStart={holdThenResume} onPointerDown={holdThenResume}>
      <div className="testimonial-track" ref={trackRef} data-testimonial-track>
        {rendered.map((slide, index) => {
          const duplicate = index >= slides.length;
          return (
            <article className="testimonial-card" key={`${slide.id}-${index}`} aria-hidden={duplicate || undefined} {...(duplicate ? { inert: true } : {})}>
              <StarRating rating={slide.rating} className="testimonial-card-stars" />
              {isDemo
                ? <p className="testimonial-card-quote">{ui(slide.quote)}</p>
                : <blockquote className="testimonial-card-quote">{ui("« ")}{slide.quote}{ui(" »")}</blockquote>}
              <footer className="testimonial-card-author">
                {slide.imageUrl && <span className="testimonial-card-portrait"><Image src={slide.imageUrl} alt="" fill sizes="52px" /></span>}
                <span>
                  <strong>{isDemo ? ui(slide.authorName) : slide.authorName}</strong>
                  {(slide.role || slide.company) && <span className="testimonial-card-role">{[isDemo ? ui(slide.role) : slide.role, isDemo ? ui(slide.company) : slide.company].filter(Boolean).join(" · ")}</span>}
                </span>
              </footer>
            </article>
          );
        })}
      </div>
    </div>
  );
}
