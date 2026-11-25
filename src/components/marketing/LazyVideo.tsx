"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useEffect, useRef, type CSSProperties } from "react";

// VIDÉO D'AMBIANCE PARESSEUSE. Une boucle `autoPlay` placée sous la ligne de flottaison se
// télécharge dès l'ouverture de la page (plusieurs mégaoctets) et dispute la bande passante à
// l'image du hero. Ici le fichier n'est demandé qu'à l'approche de l'écran (300 px), la lecture
// s'arrête hors champ, et `prefers-reduced-motion` ne lance rien : l'affiche — ou le fond — reste.
export function LazyVideo({ src, poster, className, style, label }: { src: string; poster?: string; className?: string; style?: CSSProperties; label?: string }) {
  const ui = useTranslations();

  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = ref.current;
    if (!video || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const observer = new IntersectionObserver((entries) => {
      const visible = entries[0]?.isIntersecting ?? false;
      if (visible) {
        if (!video.getAttribute("src")) video.setAttribute("src", src);
        video.play().catch(() => {});
      } else if (!video.paused) video.pause();
    }, { rootMargin: "300px 0px" });
    observer.observe(video);
    return () => observer.disconnect();
  }, [src]);

  return <video ref={ref} className={className} style={style} poster={poster} preload="none" muted loop playsInline aria-label={ui(label)} aria-hidden={label ? undefined : true} />;
}
