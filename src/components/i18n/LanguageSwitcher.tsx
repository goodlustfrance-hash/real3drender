"use client";

import { useLanguage } from "./LanguageProvider";

/** Refresh server text while preserving client forms, uploaded files and the 3D editor state. */
export function LanguageSwitcher() {
  const { locale, pending, setLocale } = useLanguage();
  return <label className="language-switcher">
    <span aria-hidden="true">◎</span>
    <select aria-label={locale === "fr" ? "Langue" : "Language"} value={locale} disabled={pending} onChange={event => {
      const next = event.target.value;
      if (next !== "fr" && next !== "en") return;
      setLocale(next);
    }}>
      <option value="fr" lang="fr">Français</option>
      <option value="en" lang="en">English</option>
    </select>
  </label>;
}
