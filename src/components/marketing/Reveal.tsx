"use client";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

// Reveal au scroll (Passe Design Finale) : CSS pur pour la transition, IntersectionObserver pour
// déclencher — pas de dépendance d'animation. `prefers-reduced-motion` rend le contenu visible
// immédiatement, sans jamais observer le défilement.
export function Reveal({ children, className = "", delay = 0, style }: { children: ReactNode; className?: string; delay?: number; style?: CSSProperties }) {
  const ref = useRef<HTMLDivElement>(null);
  // Calculé à l'état initial (pas dans un effet) : prefers-reduced-motion ne change jamais en
  // cours de session, ce n'est pas un système externe à "observer" — seulement une valeur à lire
  // une fois. `typeof window` protège le rendu serveur (Next.js), où matchMedia n'existe pas.
  const [visible, setVisible] = useState(() => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

  useEffect(() => {
    const node = ref.current;
    if (!node || visible) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries[0]?.isIntersecting) { setVisible(true); observer.disconnect(); }
    }, { threshold: 0.15, rootMargin: "0px 0px -40px 0px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, [visible]);

  return <div ref={ref} className={`reveal${visible ? " is-visible" : ""}${className ? ` ${className}` : ""}`} style={delay ? { ...style, transitionDelay: `${delay}ms` } : style}>{children}</div>;
}
