"use client";
import { useEffect, useRef } from "react";

// Vidéo de fond du hero (Passe Design Finale) : ne joue jamais sous prefers-reduced-motion — le
// hero doit être cinématique aussi sur mobile (demande explicite), l'image de repli (poster) ne
// sert que si l'autoplay est refusé par le navigateur (économie de données activée, etc.).
export function HeroVideo() {
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    video.play().catch(() => {});
  }, []);

  return (
    <video ref={ref} className="hero-video" autoPlay muted loop playsInline preload="auto" poster="/media/home/hero-poster.webp" aria-hidden="true">
      <source src="/media/home/hero-interior.mp4" type="video/mp4" />
    </video>
  );
}
