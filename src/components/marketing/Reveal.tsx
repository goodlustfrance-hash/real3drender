"use client";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

// Reveal au scroll (Passe Design Finale) : CSS pur pour la transition, IntersectionObserver pour
// déclencher — pas de dépendance d'animation. `prefers-reduced-motion` rend le contenu visible
// immédiatement, sans jamais observer le défilement.
export function Reveal({ children, className = "", delay = 0, style }: { children: ReactNode; className?: string; delay?: number; style?: CSSProperties }) {
  const ref = useRef<HTMLDivElement>(null);
  // Same initial markup on server and client. CSS exposes content immediately when motion is reduced.
  const [visible, setVisible] = useState(false);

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
