"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { CinematicFilm } from "./CinematicFilm";
import { useTranslations } from "@/components/i18n/LanguageProvider";

// Keep whole words together at narrow widths. The heading's accessible name is read once;
// these decorative character spans only supply transform targets to the reveal timeline.
function HeroWords({ text }) {
  return text.split(" ").map((word, index) => (
    <span key={`${word}-${index}`} className="couture-hero-word">
      {[...word].map((letter, i) => (
        <span className="couture-hero-letter" key={i}>
          {letter}
        </span>
      ))}
      {index < text.split(" ").length - 1 ? "\u00a0" : ""}
    </span>
  ));
}

/** Transform-only title reveal. A still is kept as the useful first paint and fallback;
 * the footage is licensed architecture imagery, not a claimed output of the renderer. */
export function CinematicHero() {
  const ui = useTranslations();
  const root = useRef(null);
  useEffect(() => {
    let disposed = false,
      cleanup = () => {};
    Promise.all([import("gsap"), import("gsap/ScrollTrigger")])
      .then(([{ gsap }, { ScrollTrigger }]) => {
        if (disposed || !root.current) return;
        gsap.registerPlugin(ScrollTrigger);
        const media = gsap.matchMedia();
        media.add(
          "(min-width: 1024px) and (prefers-reduced-motion: no-preference)",
          () => {
            const title = root.current.querySelector(".couture-hero-title");
            const image = root.current.querySelectorAll(
              ".couture-hero-image,.couture-hero-film",
            );
            const tl = gsap.timeline({
              scrollTrigger: {
                trigger: root.current,
                start: "top top",
                end: "+=65%",
                scrub: 0.55,
                pin: true,
              },
            });
            tl.to(title, { scale: 1.7, opacity: 0, ease: "none" }, 0)
              .to(
                title.querySelectorAll(".couture-hero-letter"),
                {
                  x: (_, letter) => {
                    const box = letter.getBoundingClientRect();
                    return (
                      (box.left + box.width / 2 - window.innerWidth / 2) * 0.24
                    );
                  },
                  ease: "none",
                },
                0,
              )
              .fromTo(image, { scale: 1.12 }, { scale: 1, ease: "none" }, 0)
              .to(".couture-hero-veil", { opacity: 0.35 }, 0);
          },
          root,
        );
        cleanup = () => media.revert();
      })
      .catch(() => {});
    return () => {
      disposed = true;
      cleanup();
    };
  }, []);
  return (
    <section className="couture-hero" ref={root}>
      <div className="couture-hero-image">
        <Image
          src="/media/onyx/villa-marbella-poster.webp"
          alt={ui("Survol d’une villa et de sa piscine à Marbella")}
          fill
          priority
          sizes="(max-width: 760px) 1500px, 100vw"
        />
      </div>
      <CinematicFilm />
      <div className="couture-hero-veil" />
      <div className="couture-hero-top">
        <span>{ui("Architecture · Intérieurs · Images")}</span>
        <span>Real3DRender / Studio</span>
      </div>
      <div className="couture-hero-content">
        <p className="eyebrow">{ui("La liberté de donner forme")}</p>
        <h1
          className="couture-hero-title"
          aria-label={ui("DE VOS IDÉES À L’ESPACE RÉEL.")}
        >
          <span aria-hidden="true">
            <HeroWords text={ui("DE VOS IDÉES")} />
          </span>
          <br />
          <span aria-hidden="true">
            <HeroWords text={ui("À L’ESPACE")} />
          </span>{" "}
          <em aria-hidden="true">
            <HeroWords text={ui("RÉEL.")} />
          </em>
        </h1>
        <div className="couture-hero-intro">
          <p>
            {ui(
              "Du premier trait à l’émotion d’un lieu. Un studio pour concevoir, aménager et révéler vos projets.",
            )}
          </p>
          <Link href="/projets/nouveau" className="couture-cta">
            {ui("Entrer dans le studio")} <span aria-hidden="true">↗</span>
          </Link>
        </div>
      </div>
      <div className="couture-hero-bottom">
        <a href="#atelier-3d">
          {ui("Défiler pour explorer")} <span aria-hidden="true">↓</span>
        </a>
        <span>{ui("Film d’architecture · David Pickup / Pexels")}</span>
        <span>01 / 05</span>
      </div>
    </section>
  );
}
