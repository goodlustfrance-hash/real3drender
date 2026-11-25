"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import Script from "next/script";
import { useCallback, useEffect, useRef, useState } from "react";
import styles from "./auth-fields.module.css";

type Turnstile = { render: (element: HTMLElement, options: Record<string, unknown>) => string; remove: (id: string) => void };
declare global { interface Window { turnstile?: Turnstile } }
export function AuthProtection({ token, siteKey = "", purpose }: { token: string; siteKey?: string; purpose: "signup" | "login" | "reset" | "google" }) {
  const ui = useTranslations();
  const element = useRef<HTMLDivElement>(null), widget = useRef<string | null>(null);
  const [error, setError] = useState(false);
  const render = useCallback(() => {
    if (!element.current || !window.turnstile || widget.current !== null || !siteKey) return;
    widget.current = window.turnstile.render(element.current, { sitekey: siteKey, action: purpose, language: ui.locale, theme: "light", size: "flexible", "error-callback": () => setError(true), callback: () => setError(false) });
  }, [siteKey, purpose, ui.locale]);
  useEffect(() => { render(); return () => { if (widget.current !== null) window.turnstile?.remove(widget.current); widget.current = null; }; }, [render]);
  return <>
    <input type="hidden" name="authToken" value={token} />
    <div className={styles.trap} aria-hidden="true"><label>{ui("Ne pas remplir")}<input type="text" name="website" tabIndex={-1} autoComplete="off" /></label></div>
    {siteKey && <><Script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" onReady={render} onError={() => setError(true)} /><div ref={element} />{error && <p role="alert">{ui("Le contrôle anti-robot n’a pas pu se charger. Rechargez cette page ou vérifiez votre connexion.")}</p>}</>}
  </>;
}
