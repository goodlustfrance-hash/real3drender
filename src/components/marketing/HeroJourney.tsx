"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { HERO_STEP_SECONDS, cycleStep, swipeDelta, type HeroJourneyStep } from "@/lib/marketing/home-journey";

// HERO EN QUATRE TEMPS : Plan 2D → Scène 3D → Aménagement & matériaux → Rendu réaliste.
//
// Quatre images superposées, une seule visible ; le passage de l'une à l'autre n'est pas un simple
// fondu : le plan BASCULE (perspective + rotateX) pendant que la scène 3D se redresse en sens
// inverse, puis la caméra « entre » dans la scène (scale) jusqu'à la pièce aménagée, recule, et le
// rendu se pose. Tout est en transform / opacity (plus un flou bref sur les seuls calques en
// transition), piloté par des attributs `data-state` — aucune bibliothèque d'animation.
//
// LE PLAN NE QUITTE JAMAIS L'ÉCRAN : dès la deuxième étape, une vignette « Plan d'origine » reste
// posée au-dessus du sélecteur. Elle rappelle d'où vient tout ce que l'on regarde — et ramène au
// plan d'un clic. C'est le produit en une image : tout ceci sort de CE plan.
//
// L'HORLOGE EST LA BARRE DE PROGRESSION : son animation CSS dure une étape, sa fin déclenche la
// suivante. Mettre en pause (survol, focus clavier, onglet caché, hero hors écran) = suspendre
// cette animation ; la reprise repart exactement où elle s'était arrêtée, sans minuterie à recaler.
// Sous `prefers-reduced-motion`, l'animation n'existe pas : pas de lecture automatique, pas de
// zoom, changement d'étape immédiat — le sélecteur reste entièrement utilisable.
export function HeroJourney({ steps }: { steps: HeroJourneyStep[] }) {
  const ui = useTranslations();

  // L'étape affichée et celle qui s'en va (elle joue sa pose de sortie) : un seul état, mis à jour d'un bloc.
  const [{ active, previous }, setSequence] = useState<{ active: number; previous: number | null }>({ active: 0, previous: null });
  // Les images suivantes ne sont montées qu'une fois la première affichée (voir `ready`) : le navigateur ne
  // met jamais plusieurs grandes images en concurrence pour le premier rendu.
  const [armed, setArmed] = useState(false);
  // L'horloge ne démarre qu'une fois la PREMIÈRE image réellement affichée : sur une connexion lente,
  // le hero n'avance jamais « à vide » pendant que le plan se charge encore.
  const [ready, setReady] = useState(false);
  const [held, setHeld] = useState(false);
  const [offscreen, setOffscreen] = useState(false);
  const rootRef = useRef<HTMLElement>(null);
  const mediaRef = useRef<HTMLDivElement>(null);
  const tabsRef = useRef<Array<HTMLButtonElement | null>>([]);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const suppressImageClick = useRef(false);

  const go = useCallback((next: number) => setSequence((state) => (next === state.active ? state : { active: next, previous: state.active })), []);
  const step = useCallback((delta: number) => setSequence((state) => ({ active: cycleStep(state.active, delta, steps.length), previous: state.active })), [steps.length]);

  useEffect(() => {
    if (!ready) return;
    const idle = window.setTimeout(() => setArmed(true), 600);
    return () => window.clearTimeout(idle);
  }, [ready]);

  // Hors écran ou onglet caché : l'horloge s'arrête (aucun changement d'image que personne ne voit).
  useEffect(() => {
    const node = rootRef.current;
    if (!node) return;
    const observer = new IntersectionObserver((entries) => setOffscreen(!(entries[0]?.isIntersecting ?? true)), { threshold: 0.25 });
    observer.observe(node);
    const onVisibility = () => setOffscreen(document.hidden || node.getBoundingClientRect().bottom < window.innerHeight * 0.25);
    document.addEventListener("visibilitychange", onVisibility);
    return () => { observer.disconnect(); document.removeEventListener("visibilitychange", onVisibility); };
  }, []);

  // Parallax au pointeur, très léger, souris seulement : deux variables CSS mises à jour au plus une
  // fois par image. Ni au doigt, ni sous prefers-reduced-motion.
  useEffect(() => {
    const node = rootRef.current, media = mediaRef.current;
    if (!node || !media) return;
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0, x = 0, y = 0;
    const apply = () => { frame = 0; media.style.setProperty("--hj-x", x.toFixed(3)); media.style.setProperty("--hj-y", y.toFixed(3)); };
    const onMove = (event: PointerEvent) => {
      const rect = node.getBoundingClientRect();
      x = ((event.clientX - rect.left) / rect.width - 0.5) * 2;
      y = ((event.clientY - rect.top) / rect.height - 0.5) * 2;
      if (!frame) frame = requestAnimationFrame(apply);
    };
    node.addEventListener("pointermove", onMove, { passive: true });
    return () => { node.removeEventListener("pointermove", onMove); if (frame) cancelAnimationFrame(frame); };
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const delta = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
    if (!delta) return;
    event.preventDefault();
    const next = cycleStep(active, delta, steps.length);
    go(next);
    tabsRef.current[next]?.focus();
  };

  const current = steps[active];
  const paused = held || offscreen || !ready;

  return (
    <section
      ref={rootRef}
      className="hero hero-cinematic hj"
      data-paused={paused ? "true" : "false"}
      style={{ "--hj-seconds": `${current.seconds ?? HERO_STEP_SECONDS}s` } as CSSProperties}
      aria-roledescription="carrousel"
      aria-label={ui("Du plan 2D au rendu photoréaliste")}
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocusCapture={() => setHeld(true)}
      onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setHeld(false); }}
      onPointerDown={() => { suppressImageClick.current = false; }}
      onTouchStart={(event) => { const point = event.touches[0]; touch.current = point ? { x: point.clientX, y: point.clientY } : null; }}
      onTouchEnd={(event) => {
        const start = touch.current, point = event.changedTouches[0];
        touch.current = null;
        if (!start || !point) return;
        const dx = point.clientX - start.x, dy = point.clientY - start.y;
        // Un glissement ne doit pas déclencher aussi le clic synthétique du navigateur.
        suppressImageClick.current = Math.abs(dx) > 12 || Math.abs(dy) > 12;
        const delta = swipeDelta(dx, dy);
        if (delta) step(delta);
      }}
      onTouchCancel={() => { touch.current = null; suppressImageClick.current = true; }}
    >
      <div ref={mediaRef} className="hj-media" aria-hidden="true">
        {steps.map((item, index) => (index === 0 || armed) && (
          <div key={item.id} className={`hj-layer hj-layer-${item.id}`} data-state={index === active ? "active" : index === previous ? "leaving" : "idle"}>
            {/* En portrait l'image COUVRE la hauteur : sa largeur affichée vaut ~1,8 × la hauteur d'écran, pas
                100vw — sans ce `sizes`, le téléphone recevait une image de 420 px étirée, donc floue. */}
            <div className="hj-layer-zoom">
              <Image src={item.image} alt="" fill priority={index === 0} loading={index === 0 ? undefined : "eager"} sizes="(orientation: portrait) 130vh, 100vw" style={{ objectFit: "cover" }} onLoad={index === 0 ? () => setReady(true) : undefined} onError={index === 0 ? () => setReady(true) : undefined} />
            </div>
          </div>
        ))}
      </div>
      <div className="hero-overlay" aria-hidden="true" />
      <button type="button" className="hj-image-action" onClick={(event) => {
        if (event.detail > 0 && suppressImageClick.current) return;
        setArmed(true);
        step(1);
      }}>
        <span className="container hj-image-hint-position">
          <span className="hj-image-hint">
            <span className="hj-image-hint-icon" aria-hidden="true">▶</span>
            <span className="hj-image-hint-text">
              <strong className="hj-image-hint-desktop">{ui("Cliquez sur l’image")}</strong>
              <strong className="hj-image-hint-touch">{ui("Touchez l’image")}</strong>
              <small>{ui("Pour voir l’animation, étape par étape")}</small>
            </span>
          </span>
        </span>
      </button>

      <div className="container hero-cinematic-inner hj-inner">
        <div className="hero-lead hj-lead">
          <p className="eyebrow hero-eyebrow hj-eyebrow">
            <span>{ui("Real3DRender")}</span>
            <span className="hj-eyebrow-step" key={current.id}>{ui("Étape ")}{ui(String(active + 1).padStart(2, "0"))} · {ui(current.label)}</span>
          </p>
          <h1 className="hero-display hj-title">
            {steps.map((item, index) => (
              <span key={item.id} className="hj-title-line" data-active={index === active ? "true" : "false"} aria-hidden={index === active ? undefined : true}>
                {ui(item.headline[0])}<em>{ui(item.headline[1])}</em>
              </span>
            ))}
          </h1>
          {/* Annoncé aux lecteurs d'écran seulement quand la lecture automatique est suspendue. */}
          <div className="hj-copy" aria-live={paused ? "polite" : "off"}>
            {steps.map((item, index) => (
              <p key={item.id} className="hero-copy hero-copy-cinematic hj-copy-line" data-active={index === active ? "true" : "false"} aria-hidden={index === active ? undefined : true}>{ui(item.copy)}</p>
            ))}
          </div>
          <div className="hero-actions hj-actions">
            <Link href="/projets/nouveau" className="button button-primary button-lg hj-cta"><span key={current.id} className="hj-cta-label">{ui(current.primaryCta)}</span><span className="hj-cta-arrow" aria-hidden="true">→</span></Link>
            <Link href={current.secondary.href} className="button button-ghost button-lg"><span key={current.id} className="hj-cta-label">{ui(current.secondary.label)}</span></Link>
          </div>
          <Link href="#nouveautes" className="hj-discover">{ui('Nouveau · Meubles sur mesure, logos & dossiers PDF')} <span aria-hidden="true">↓</span></Link>
        </div>

        <div className="hj-side">
          {/* Le plan d'origine, toujours là : visible dès que l'on a quitté l'étape du plan. Monté avec les
              autres calques (`armed`) — jamais en concurrence avec l'image du premier rendu. */}
          {armed && (
            <button type="button" className="hj-origin" data-visible={active > 0 ? "true" : "false"} tabIndex={active > 0 ? 0 : -1} aria-hidden={active > 0 ? undefined : true} onClick={() => go(0)}>
              <span className="hj-origin-frame"><Image src={steps[0].image} alt="" fill sizes="120px" style={{ objectFit: "cover" }} /></span>
              <span className="hj-origin-text"><small>{ui("Plan d'origine")}</small><strong>{ui("Tout ceci vient de ce plan")}</strong><em>{ui("Revoir le plan ")}<span aria-hidden="true">↺</span></em></span>
            </button>
          )}
          <div className="hj-steps" role="tablist" aria-label={ui("Étapes du parcours")} onKeyDown={onKeyDown}>
            {steps.map((item, index) => (
              <button
                key={item.id}
                ref={(node) => { tabsRef.current[index] = node; }}
                type="button"
                role="tab"
                aria-selected={index === active}
                tabIndex={index === active ? 0 : -1}
                className="hj-step"
                data-state={index === active ? "active" : index < active ? "done" : "todo"}
                onClick={() => go(index)}
              >
                <span className="text-numeric hj-step-num">{ui(String(index + 1).padStart(2, "0"))}</span>
                <span className="hj-step-text"><strong>{ui(item.label)}</strong><small>{ui(item.caption)}</small></span>
                <span className="hj-step-bar" aria-hidden="true">
                  {/* La fin de CETTE animation fait avancer le hero : c'est l'horloge de la lecture automatique. */}
                  <span className="hj-step-fill" key={index === active ? `run-${active}` : "rest"} onAnimationEnd={index === active ? () => step(1) : undefined} />
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>

      <p className="hj-note">{ui("Visuels d'illustration")}</p>
      <span className="hero-scroll-cue" aria-hidden="true">{ui("Défiler")}</span>
      <span className="hero-fade" aria-hidden="true" />
    </section>
  );
}
