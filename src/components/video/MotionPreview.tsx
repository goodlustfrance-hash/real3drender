"use client";

import styles from "./VideoWorkspace.module.css";

/** A gesture illustration, not a simulated preview of the project's generated video. */
export function MotionPreview({ motion }: { motion: string }) {
  const path = motion === "orbit-slow" ? "M32 61C8 32 145 30 140 56C137 70 80 80 41 65"
    : motion === "dolly-in" ? "M84 78L84 53"
    : motion === "dolly-side" ? "M28 66H141"
    : motion === "interior-walk" ? "M43 76C60 66 86 72 87 48"
    : motion === "exterior-cinematic" ? "M36 75C28 55 111 33 139 15"
    : "M44 66L65 53M126 26L107 38";
  return <svg viewBox="0 0 172 90" className={styles.preview} aria-hidden="true">
    <path d="M11 64L87 35l73 23-75 27z" fill="#e4eadc" />
    <path d="M49 34l47-11 28 17-47 14z" fill="#9fac96" stroke="#7e9078" strokeLinejoin="round" />
    <path d="M49 34v25l28 14V54z" fill="#d1d9c8" stroke="#7e9078" strokeLinejoin="round" />
    <path d="M77 54l47-14v26L77 79z" fill="#c4d2ba" stroke="#7e9078" strokeLinejoin="round" />
    <path d="M88 55l10-3v17l-10 3zM108 49l10-3v10l-10 3z" fill="#76908a" />
    <path className={styles.route} d={path} fill="none" stroke="#956542" strokeWidth="2.5" strokeDasharray="4 3" strokeLinecap="round" />
    <circle cx={motion === "exterior-cinematic" ? 139 : motion === "dolly-side" ? 141 : 43} cy={motion === "exterior-cinematic" ? 15 : motion === "dolly-side" ? 66 : 76} r="4" fill="#956542" stroke="#fff" strokeWidth="1.5" />
  </svg>;
}
