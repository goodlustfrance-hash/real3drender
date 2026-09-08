"use client";
import { useEffect, useRef, type ReactNode } from "react";

// Parallax léger (Passe Design Finale) : translation verticale capée, CSS custom property mise à
// jour au défilement (rAF-throttled), jamais de bibliothèque. Désactivé sous prefers-reduced-motion
// et sur petit écran (coût de performance mobile non justifié pour un effet aussi discret).
export function Parallax({ children, strength = 16, className = "" }: { children: ReactNode; strength?: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (window.matchMedia("(max-width: 700px)").matches) return;
    let frame = 0;
    const update = () => {
      const rect = node.getBoundingClientRect();
      const center = rect.top + rect.height / 2 - window.innerHeight / 2;
      const offset = Math.max(-1, Math.min(1, -center / window.innerHeight));
      node.style.setProperty("--parallax-y", `${(offset * strength).toFixed(2)}px`);
      frame = 0;
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update); };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => { window.removeEventListener("scroll", onScroll); window.removeEventListener("resize", onScroll); if (frame) cancelAnimationFrame(frame); };
  }, [strength]);

  return <div ref={ref} className={`parallax${className ? ` ${className}` : ""}`}>{children}</div>;
}
