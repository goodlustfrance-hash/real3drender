"use client";

import Image from "next/image";
import { useEffect, useRef } from "react";
import { useTranslations } from "@/components/i18n/LanguageProvider";

const STAGES = ["Le trait", "Le volume", "La matière", "L’émotion"];
/** A small SVG architectural study, extruded with transforms. No WebGL context, model
 * download or continuous render loop on the marketing page. All stages remain in the DOM. */
export function MutationStage() {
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
            const panel = root.current.querySelector(".mutation-panel"),
              layers = root.current.querySelectorAll(".mutation-layer"),
              labels = root.current.querySelectorAll(".mutation-step");
            panel.dataset.animated = "true";
            gsap.set(layers, { opacity: 0 });
            gsap.set(layers[0], { opacity: 1 });
            const tl = gsap.timeline({
              scrollTrigger: {
                trigger: root.current,
                start: "top top",
                end: "+=190%",
                scrub: 0.7,
                pin: true,
                onUpdate: (self) => {
                  const active = Math.min(3, Math.floor(self.progress * 4));
                  labels.forEach(
                    (el, i) => (el.dataset.active = String(i === active)),
                  );
                },
              },
            });
            tl.fromTo(
              ".mutation-wall",
              { scaleY: 0 },
              {
                scaleY: 1,
                stagger: 0.05,
                duration: 0.7,
                transformOrigin: "bottom center",
              },
            );
            for (let i = 1; i < layers.length; i++)
              tl.to(layers[i - 1], { opacity: 0, duration: 0.45 }, i).to(
                layers[i],
                { opacity: 1, duration: 0.65 },
                i,
              );
            tl.to({}, { duration: 0.7 });
            return () => {
              delete panel.dataset.animated;
              labels.forEach((el) => delete el.dataset.active);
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
  return (
    <section id="transformation" className="couture-mutation" ref={root}>
      <div className="couture-section-head">
        <div>
          <p className="eyebrow">{ui("Du plan à la présence")}</p>
          <h2>
            {ui("L’idée prend")} <em>{ui("vie.")}</em>
          </h2>
        </div>
        <p>
          {ui(
            "Un même fil créatif. Du plan 2D à la scène, des matières à votre présentation.",
          )}
        </p>
      </div>
      <div className="mutation-panel">
        <div className="mutation-layer mutation-blueprint">
          <svg
            viewBox="0 0 900 500"
            role="img"
            aria-label={ui(
              "Illustration d’un plan dont les murs prennent du volume",
            )}
          >
            <defs>
              <pattern
                id="mutation-grid"
                width="35"
                height="35"
                patternUnits="userSpaceOnUse"
              >
                <path
                  d="M35 0H0V35"
                  fill="none"
                  stroke="#FDFBF7"
                  strokeOpacity=".08"
                />
              </pattern>
            </defs>
            <rect width="900" height="500" fill="url(#mutation-grid)" />
            <g transform="translate(210 50) skewY(-12)">
              <path
                d="M0 0H450V300H0Z M160 0V300 M160 150H450 M300 150V300"
                fill="#fdfbf709"
                stroke="#FDFBF7"
                strokeWidth="3"
              />
              <path
                d="M-28 0V300M-36 0H-20M-36 300H-20M0 330H450M0 322V338M450 322V338"
                fill="none"
                stroke="#D4AF37"
              />
              <path
                className="mutation-wall"
                d="M0 0V-70H450V0Z"
                fill="#d4af3744"
                stroke="#D4AF37"
              />
              <path
                className="mutation-wall"
                d="M450 0V-70L500 -35V265L450 300Z"
                fill="#fdfbf71c"
                stroke="#FDFBF7"
              />
              <path
                className="mutation-wall"
                d="M160 150V85H450V150Z"
                fill="#d4af3722"
                stroke="#D4AF37"
              />
              <text x="200" y="360" fill="#D4AF37" fontSize="14">
                12.00 m
              </text>
            </g>
          </svg>
          <span>{ui("01 · Le plan — illustration du processus")}</span>
        </div>
        <div className="mutation-layer">
          <Image
            src="/media/home/premium/scene-3d.webp"
            alt={ui("Étude de volumes en trois dimensions")}
            fill
            sizes="(max-width: 1023px) 90vw, 85vw"
          />
          <span>{ui("02 · La scène 3D")}</span>
        </div>
        <div className="mutation-layer">
          <Image
            src="/media/home/premium/render-interior.webp"
            alt={ui("Composition de mobilier et de matières naturelles")}
            fill
            sizes="(max-width: 1023px) 90vw, 85vw"
          />
          <span>{ui("03 · L’aménagement et les matières")}</span>
        </div>
        <div className="mutation-layer">
          <Image
            src="/media/home/premium/render-exterior.webp"
            alt={ui("Ambiance de villa à la lumière dorée")}
            fill
            sizes="(max-width: 1023px) 90vw, 85vw"
          />
          <span>{ui("04 · Le rendu — étude d’ambiance")}</span>
        </div>
      </div>
      <ol className="mutation-steps">
        {STAGES.map((stage, i) => (
          <li key={stage} className="mutation-step">
            <span>0{i + 1}</span>
            {ui(stage)}
          </li>
        ))}
      </ol>
    </section>
  );
}
