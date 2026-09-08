"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";

/** Zoom cinématique au scroll (étape "REFONTE VISUELLE OBLIGATOIRE", point 1 & 6) : un média
 *  (image/vidéo) part légèrement zoomé + flouté et se stabilise à l'échelle 1 net dès qu'il entre
 *  dans le viewport — même mécanique que Reveal (IntersectionObserver, une seule fois,
 *  prefers-reduced-motion respecté), appliquée spécifiquement aux GRANDS médias plutôt qu'au texte
 *  (Reveal reste utilisé pour le texte). Un wrapper, jamais une prop ajoutée à next/image : reste
 *  compatible avec `fill`. */
export function CinematicMedia({ children, className = "" }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(() => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

  useEffect(() => {
    const node = ref.current;
    if (!node || visible) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries[0]?.isIntersecting) { setVisible(true); observer.disconnect(); }
    }, { threshold: 0.1, rootMargin: "0px 0px -60px 0px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, [visible]);

  return <div ref={ref} className={`cinematic-media${visible ? " is-visible" : ""}${className ? ` ${className}` : ""}`}>{children}</div>;
}
