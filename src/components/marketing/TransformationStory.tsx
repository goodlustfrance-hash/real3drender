"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { storyFrame, type StoryBeat } from "@/lib/marketing/home-journey";

// LA TRANSFORMATION, PILOTÉE PAR LE DÉFILEMENT : AVANT (plan) → ÉTAPE (modèle 3D, aménagement) →
// APRÈS (rendu photoréaliste).
//
// Grand écran : la scène reste collée à l'écran (position: sticky) pendant que la section défile ;
// la progression du défilement devient deux variables CSS par calque (`--enter`, `--exit`). Le plan
// se couche en perspective pendant que le modèle 3D se redresse, puis la caméra avance. Une
// vraie interpolation 3D serait lourde et fragile ; celle-ci n'anime que transform et opacity, au
// plus une fois par image, et seulement tant que la section est à l'écran.
//
// Téléphone, tablette étroite ou `prefers-reduced-motion` : aucun défilement capturé. Les mêmes
// temps deviennent une rangée à glisser du doigt (scroll-snap natif, zéro JavaScript), ou une grille.
export function TransformationStory({ beats }: { beats: StoryBeat[] }) {
  const ui = useTranslations();

  const trackRef = useRef<HTMLDivElement>(null);
  const layerRefs = useRef<Array<HTMLDivElement | null>>([]);
  const fillRef = useRef<HTMLSpanElement>(null);
  const [active, setActive] = useState(0);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const enabled = window.matchMedia("(min-width: 960px) and (prefers-reduced-motion: no-preference)");
    let frame = 0, watching = false, lastActive = -1;
    const update = () => {
      frame = 0;
      const rect = track.getBoundingClientRect();
      const travel = rect.height - window.innerHeight;
      const progress = travel > 0 ? -rect.top / travel : 0;
      const { active: next, layers } = storyFrame(progress, beats.length);
      layers.forEach((layer, index) => {
        const node = layerRefs.current[index];
        if (!node) return;
        node.style.setProperty("--enter", layer.enter.toFixed(4));
        node.style.setProperty("--exit", layer.exit.toFixed(4));
      });
      fillRef.current?.style.setProperty("--progress", Math.min(1, Math.max(0, progress)).toFixed(4));
      if (next !== lastActive) { lastActive = next; setActive(next); }
    };
    const onScroll = () => { if (watching && !frame) frame = requestAnimationFrame(update); };
    const observer = new IntersectionObserver((entries) => { watching = enabled.matches && (entries[0]?.isIntersecting ?? false); if (watching) onScroll(); });
    observer.observe(track);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => { observer.disconnect(); window.removeEventListener("scroll", onScroll); window.removeEventListener("resize", onScroll); if (frame) cancelAnimationFrame(frame); };
  }, [beats.length]);

  const scrollToBeat = (index: number) => {
    const track = trackRef.current;
    if (!track) return;
    const travel = track.offsetHeight - window.innerHeight;
    const top = track.getBoundingClientRect().top + window.scrollY + travel * (index / Math.max(1, beats.length - 1));
    window.scrollTo({ top, behavior: "smooth" });
  };

  return (
    <div className="ts">
      {/* GRAND ÉCRAN — scène collée, pilotée par le défilement. */}
      <div ref={trackRef} className="ts-track" style={{ height: `${beats.length * 85 + 40}vh` }}>
        <div className="ts-sticky">
          <div className="container ts-grid">
            <div className="ts-panel">
              <p className="eyebrow">{ui("La transformation")}</p>
              <h2 className="ts-heading">{ui("Un plan devient")}<br /><em>{ui("un lieu.")}</em></h2>
              <div className="ts-beats-wrap">
              <span className="ts-beats-rail" aria-hidden="true"><span ref={fillRef} className="ts-beats-fill" /></span>
              <ol className="ts-beats">
                {beats.map((beat, index) => (
                  <li key={beat.id} className="ts-beat" data-state={index === active ? "active" : index < active ? "done" : "todo"}>
                    <button type="button" className="ts-beat-button" onClick={() => scrollToBeat(index)} aria-current={index === active ? "step" : undefined}>
                      <span className="ts-beat-phase">{ui(beat.phase)}</span>
                      <strong>{ui(beat.title)}</strong>
                    </button>
                    <p className="ts-beat-copy"><span>{ui(beat.copy)}</span></p>
                  </li>
                ))}
              </ol>
              </div>
            </div>
            <div className="ts-stage">
              <div className="ts-stage-frame">
                {beats.map((beat, index) => (
                  <div key={beat.id} ref={(node) => { layerRefs.current[index] = node; }} className={`ts-layer ts-layer-${beat.id}`}>
                    <Image src={beat.image} alt={ui(beat.alt)} fill loading="lazy" sizes="(max-width: 1400px) 58vw, 860px" style={{ objectFit: "cover" }} />
                  </div>
                ))}
                <span className="ts-stage-vignette" aria-hidden="true" />
              </div>
              <div className="ts-stage-meta">
                <span className="ts-counter text-numeric"><strong>{ui(String(active + 1).padStart(2, "0"))}</strong> / {ui(String(beats.length).padStart(2, "0"))}</span>
                <span className="ts-stage-label">{ui(beats[active].phase)} · {ui(beats[active].title)}</span>
                <span className="ts-stage-note">{ui("Visuels d'illustration")}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* TÉLÉPHONE / MOUVEMENT RÉDUIT — mêmes temps, à glisser du doigt. */}
      <div className="container ts-compact">
        <p className="eyebrow">{ui("La transformation")}</p>
        <h2 className="ts-heading">{ui("Un plan devient")}<br /><em>{ui("un lieu.")}</em></h2>
        <ol className="ts-rail" aria-label={ui("Du plan 2D au rendu photoréaliste")}>
          {beats.map((beat, index) => (
            <li key={beat.id} className="ts-card">
              <div className="ts-card-media">
                <Image src={beat.image} alt={ui(beat.alt)} fill loading="lazy" sizes="(max-width: 960px) 84vw, 25vw" style={{ objectFit: "cover" }} />
                <span className="ts-card-phase">{ui(beat.phase)}</span>
              </div>
              <div className="ts-card-body">
                <span className="text-numeric ts-card-num">{ui(String(index + 1).padStart(2, "0"))} / {ui(String(beats.length).padStart(2, "0"))}</span>
                <strong>{ui(beat.title)}</strong>
                <p>{ui(beat.copy)}</p>
              </div>
            </li>
          ))}
        </ol>
        <p className="ts-compact-hint"><span className="ts-swipe-hint"><span aria-hidden="true">←</span>{ui(" ")}{ui("Faites glisser")}{ui(" ")}<span aria-hidden="true">→</span></span><span className="ts-stage-note">{ui("Visuels d'illustration")}</span></p>
      </div>
    </div>
  );
}
