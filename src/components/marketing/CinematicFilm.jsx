"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "@/components/i18n/LanguageProvider";

const HD = "/media/onyx/villa-aerial-hd.mp4";
const UHD = "/media/onyx/villa-aerial-4k.mp4";

/** No video request until desktop motion/data preferences allow it, or the visitor presses
 * play. Offscreen/hidden videos pause. 4K is always an explicit choice, never an autoplay cost. */
export function CinematicFilm() {
  const ui = useTranslations();
  const video = useRef(null),
    manuallyPaused = useRef(false);
  const [playing, setPlaying] = useState(false);
  const [ready, setReady] = useState(false);
  const [ultra, setUltra] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const player = video.current;
    const motion = matchMedia(
      "(min-width: 1024px) and (prefers-reduced-motion: no-preference)",
    );
    const connection = navigator.connection;
    let visible = false;
    const sync = () => {
      const allowed =
        motion.matches &&
        !connection?.saveData &&
        !/2g/.test(connection?.effectiveType || "");
      if (!visible || document.hidden || !allowed || manuallyPaused.current) {
        player.pause();
        return;
      }
      if (!player.getAttribute("src")) player.src = HD;
      void player.play().catch(() => {}); // Browser autoplay refusal keeps the poster and play control.
    };
    const observer = new IntersectionObserver(
      (entries) => {
        visible = entries[0].isIntersecting;
        sync();
      },
      { threshold: 0.1 },
    );
    observer.observe(player);
    document.addEventListener("visibilitychange", sync);
    motion.addEventListener("change", sync);
    connection?.addEventListener?.("change", sync);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", sync);
      motion.removeEventListener("change", sync);
      connection?.removeEventListener?.("change", sync);
      player.pause();
      player.removeAttribute("src");
      player.load();
    };
  }, []);
  const play = (fourK = ultra) => {
    const player = video.current;
    manuallyPaused.current = false;
    setFailed(false);
    const source = fourK ? UHD : HD;
    if (player.getAttribute("src") !== source) {
      player.src = source;
      setReady(false);
    }
    setUltra(fourK);
    void player.play().catch(() => {
      setFailed(true);
    });
  };
  return (
    <>
      <video
        ref={video}
        className={`couture-hero-film${ready ? " is-ready" : ""}`}
        muted
        playsInline
        loop
        preload="none"
        aria-hidden="true"
        onLoadedData={() => setReady(true)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onError={() => {
          setReady(false);
          setFailed(true);
        }}
      />
      <div className="couture-film-controls">
        <button
          type="button"
          onClick={() => {
            if (playing) {
              manuallyPaused.current = true;
              video.current.pause();
            } else play();
          }}
          aria-label={ui(
            playing ? "Mettre le film en pause" : "Lire le film de la villa",
          )}
        >
          {playing ? "Ⅱ" : "▷"} {ui(playing ? "Pause" : "Voir le film")}
        </button>
        <button
          type="button"
          aria-pressed={ultra}
          onClick={() => play(!ultra)}
          title={ui("La lecture 4K télécharge une vidéo plus volumineuse")}
        >
          {ui(ultra ? "Revenir en HD" : "Voir en 4K")}{" "}
          <span aria-hidden="true">↗</span>
        </button>
        {failed && (
          <span role="status">
            {ui("Lecture indisponible. Le visuel reste affiché.")}
          </span>
        )}
      </div>
    </>
  );
}
