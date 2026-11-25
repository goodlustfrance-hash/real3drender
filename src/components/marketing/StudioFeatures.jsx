"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "@/components/i18n/LanguageProvider";

const MODULES = [
  {
    title: "Plan & scène 3D",
    copy: "Importez vos plans, vérifiez vos dimensions et explorez votre projet sous tous ses angles.",
    image: "/media/home/premium/scene-3d.webp",
    href: "/projets/nouveau",
    number: "01",
  },
  {
    title: "Atelier 3D",
    copy: "Créez vos meubles et objets en 3D : canapés, fauteuils, tables, rangements, lampes ou lustres. Partez d’un modèle ou dessinez une forme libre, puis personnalisez les dimensions, les matières et les détails de chaque élément.",
    image: "/media/home/premium/portfolio-mobilier.webp",
    href: "/bibliotheque/atelier",
    cta: "Créer mon objet 3D",
    number: "02",
  },
  {
    title: "Photo Studio",
    copy: "Partez d’une photographie pour explorer une nouvelle ambiance et préparer vos propositions.",
    image: "/media/home/premium/render-interior.webp",
    href: "/projets/nouveau?type=photo",
    number: "03",
  },
  {
    title: "Imagine & rendu IA",
    copy: "Choisissez votre modèle, votre lumière et votre saison. Préparez une image à présenter.",
    image: "/media/home/premium/render-exterior.webp",
    href: "/outils",
    number: "04",
  },
  {
    title: "Video Studio",
    copy: "Donnez du mouvement à vos images. Choisissez une caméra et les modèles compatibles avec votre fournisseur.",
    image: "/media/home/premium/render-interior-dark.webp",
    href: "/videos",
    number: "05",
  },
];

/** Native buttons are the primary interaction. ScrollTrigger enhances desktop by selecting
 * the visible module; reduced-motion/mobile always retain the same complete content. */
export function StudioFeatures() {
  const ui = useTranslations();
  const root = useRef(null),
    scrollTrigger = useRef(null);
  const [active, setActive] = useState(0);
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
            scrollTrigger.current = ScrollTrigger.create({
              trigger: root.current,
              start: "top top",
              end: "+=160%",
              pin: true,
              onUpdate: (self) =>
                setActive(
                  Math.min(
                    MODULES.length - 1,
                    Math.floor(self.progress * MODULES.length),
                  ),
                ),
            });
            return () => {
              scrollTrigger.current = null;
            };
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
  const select = (index) => {
    setActive(index);
    const trigger = scrollTrigger.current;
    if (trigger)
      window.scrollTo({
        top:
          trigger.start +
          (trigger.end - trigger.start) * ((index + 0.15) / MODULES.length),
        behavior: "instant",
      });
  };
  return (
    <section id="pipeline" ref={root} className="couture-features">
      <div className="couture-section-head">
        <div>
          <p className="eyebrow">{ui("Le studio · cinq façons de créer")}</p>
          <h2>
            {ui("Tout commence")} <em>{ui("avec vous.")}</em>
          </h2>
        </div>
        <Link href="/fonctionnalites" className="couture-text-link">
          {ui("Explorer les fonctionnalités")} ↗
        </Link>
      </div>
      <div className="couture-features-layout">
        <div
          className="couture-feature-tabs"
          role="tablist"
          aria-label={ui("Les ateliers du studio")}
          aria-orientation="vertical"
        >
          {MODULES.map((item, index) => (
            <button
              key={item.title}
              id={`studio-tab-${index}`}
              type="button"
              role="tab"
              aria-selected={active === index}
              aria-controls={`studio-feature-${index}`}
              tabIndex={active === index ? 0 : -1}
              onClick={() => select(index)}
              onKeyDown={(event) => {
                const delta =
                  event.key === "ArrowDown"
                    ? 1
                    : event.key === "ArrowUp"
                      ? -1
                      : 0;
                const next =
                  event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? MODULES.length - 1
                      : (index + delta + MODULES.length) % MODULES.length;
                if (delta || event.key === "Home" || event.key === "End") {
                  event.preventDefault();
                  select(next);
                  document.getElementById(`studio-tab-${next}`)?.focus();
                }
              }}
            >
              <span>{item.number}</span>
              <strong>{ui(item.title)}</strong>
              <span aria-hidden="true">↗</span>
            </button>
          ))}
        </div>
        <div className="couture-feature-views">
          {MODULES.map((item, index) => (
            <div
              key={item.title}
              id={`studio-feature-${index}`}
              role="tabpanel"
              aria-labelledby={`studio-tab-${index}`}
              aria-hidden={active !== index}
              inert={active !== index}
              className={`couture-feature-view${active === index ? " is-active" : ""}`}
            >
              <Image
                src={item.image}
                alt={ui(item.title) + " · " + ui("Illustration d’ambiance")}
                fill
                sizes="(max-width: 1023px) 90vw, 60vw"
              />
              <div>
                <p>{ui(item.copy)}</p>
                <Link className="couture-cta" href={item.href}>
                  {ui(item.cta ?? "Ouvrir cet atelier")} ↗
                </Link>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
