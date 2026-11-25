"use client";
import Image from "next/image";
import { useId, useState } from "react";
import { useTranslations } from "@/components/i18n/LanguageProvider";
import styles from "./PhotoBeforeAfter.module.css";

export function PhotoBeforeAfter({ before, after, canSlide = true }: { before: string; after: string; canSlide?: boolean }) {
  const en = useTranslations().locale === "en", id = useId();
  const [position, setPosition] = useState(50);
  const [beforeRatio, setBeforeRatio] = useState(0), [afterRatio, setAfterRatio] = useState(0);
  const matching = canSlide && before !== after && beforeRatio > 0 && afterRatio > 0 && Math.abs(beforeRatio / afterRatio - 1) < .005;
  const labels = [en ? "Before" : "Avant", en ? "After" : "Après"];
  return <section className={styles.compare} aria-label={en ? "Before and after comparison" : "Comparaison avant et après"} data-before-after>
    <div className={matching ? styles.stage : styles.pair} style={matching ? { aspectRatio: beforeRatio } : undefined}>
      {[before, after].map((src, index) => <figure key={index} className={matching && index === 1 ? styles.after : undefined} style={matching && index === 1 ? { clipPath: `inset(0 0 0 ${position}%)` } : undefined}>
        <Image src={src} alt={index === 0 ? (en ? "Original photo before changes" : "Photo originale avant les changements") : (en ? "Saved result after changes" : "Résultat enregistré après les changements")} width={1200} height={900} unoptimized onLoad={event => { const img = event.currentTarget; (index === 0 ? setBeforeRatio : setAfterRatio)(img.naturalWidth / img.naturalHeight); }} />
        {!matching && <figcaption>{labels[index]}</figcaption>}
      </figure>)}
      {matching && <><span className={styles.beforeLabel}>{labels[0]}</span><span className={styles.afterLabel}>{labels[1]}</span><span className={styles.divider} style={{ left: `${position}%` }} aria-hidden="true"><b>↔</b></span></>}
    </div>
    {matching ? <div className={styles.control}><label htmlFor={id}>{en ? "Move the slider to see the difference" : "Déplacez le curseur pour voir la différence"}</label><div><span>{labels[0]}</span><input id={id} type="range" min={0} max={100} value={position} onChange={event => setPosition(Number(event.target.value))} aria-valuetext={en ? `${position}% original photo` : `${position} % de photo originale`} /><span>{labels[1]}</span></div></div> : before !== after && beforeRatio > 0 && afterRatio > 0 && <p className={styles.note}>{en ? "The framing differs: both images are shown in full." : "Le cadrage diffère : les deux images restent affichées en entier."}</p>}
  </section>;
}
