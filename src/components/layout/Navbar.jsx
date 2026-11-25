"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { BrandLockup } from "@/components/ui/Brand";
import { LanguageSwitcher } from "@/components/i18n/LanguageSwitcher";
import { useTranslations } from "@/components/i18n/LanguageProvider";
import { SmoothScroll } from "@/components/marketing/SmoothScroll";
import styles from "./Navbar.module.css";

const subscribe = () => () => {};
const LINKS = [
  { href: "/", label: "Accueil" },
  { href: "/fonctionnalites", label: "Le studio" },
  { href: "/fonctionnalites#atelier-3d", label: "Atelier 3D" },
  { href: "/portfolio", label: "Portfolio" },
  { href: "/catalogue", label: "Catalogue privé" },
  { href: "/contact", label: "Contact" },
];

/** Session flags are resolved by Header on the server. Scroll updates an attribute once per
 * frame, not React state. Focus always reveals the header. Mobile dialog traps/restores focus. */
export function Navbar({ isAuthenticated, isAdmin = false }) {
  const ui = useTranslations(),
    pathname = usePathname();
  const [open, setOpen] = useState(false);
  const header = useRef(null),
    dialog = useRef(null),
    trigger = useRef(null);
  const mounted = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  const [previousPathname, setPreviousPathname] = useState(pathname);
  if (previousPathname !== pathname) {
    setPreviousPathname(pathname);
    setOpen(false);
  }
  useEffect(() => {
    let previous = window.scrollY,
      frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const next = window.scrollY;
        if (Math.abs(next - previous) < 5) return;
        if (header.current)
          header.current.dataset.hidden = String(
            !open && next > 140 && next > previous,
          );
        previous = next;
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
    };
  }, [open, pathname]);
  useEffect(() => {
    if (!open || !dialog.current) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const panel = dialog.current,
      opener = trigger.current;
    const focusable = () => [
      ...panel.querySelectorAll(
        "a[href],button:not([disabled]),select:not([disabled])",
      ),
    ];
    focusable()[0]?.focus();
    const keydown = (event) => {
      if (event.key === "Escape") {
        setOpen(false);
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusable(),
        first = items[0],
        last = items.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener("keydown", keydown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", keydown);
      opener?.focus();
    };
  }, [open]);
  const active = (href) =>
    href === "/" ? pathname === "/" : pathname.startsWith(href);
  return (
    <>
      <SmoothScroll />
      <header ref={header} className={`site-header couture-navbar ${styles.header}`}>
        <div className="container site-header-row">
          <Link
            href="/"
            className="brand brand-header"
            aria-label={ui("Real3DRender — accueil")}
          >
            <BrandLockup width={56} priority />
          </Link>
          <nav
            className="site-nav-desktop"
            aria-label={ui("Navigation principale")}
          >
            {LINKS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={active(item.href) ? "is-active" : ""}
                aria-current={active(item.href) ? "page" : undefined}
              >
                {ui(item.label)}
              </Link>
            ))}
          </nav>
          <div className="site-header-actions">
            <LanguageSwitcher />
            {isAdmin && (
              <Link href="/admin" className="site-header-account">
                {ui("Administration")}
              </Link>
            )}
            <Link
              href={isAuthenticated ? "/dashboard" : "/connexion"}
              className="site-header-account"
            >
              {ui(isAuthenticated ? "Mon espace" : "Connexion")}
            </Link>
            <Link href="/projets/nouveau" className="button button-primary">
              {ui("Créer un projet")} ↗
            </Link>
          </div>
          <button
            ref={trigger}
            type="button"
            className="site-burger"
            aria-label={ui("Ouvrir le menu")}
            aria-expanded={open}
            aria-controls="couture-mobile-menu"
            onClick={() => setOpen(true)}
          >
            <span />
            <span />
            <span />
          </button>
        </div>
      </header>
      {mounted &&
        createPortal(
          <div
            ref={dialog}
            id="couture-mobile-menu"
            className={`site-mobile-panel couture-mobile-menu${open ? " is-open" : ""}`}
            aria-hidden={!open}
            inert={!open}
            role="dialog"
            aria-modal="true"
            aria-label={ui("Navigation mobile")}
            data-lenis-prevent
          >
            <div className="site-mobile-panel-top">
              <Link
                href="/"
                onClick={() => setOpen(false)}
                aria-label={ui("Real3DRender — accueil")}
              >
                <BrandLockup width={70} />
              </Link>
              <LanguageSwitcher />
              <button
                className="site-mobile-close"
                type="button"
                aria-label={ui("Fermer le menu")}
                onClick={() => setOpen(false)}
              >
                <span />
                <span />
              </button>
            </div>
            <nav aria-label={ui("Liens de navigation")}>
              {LINKS.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active(item.href) ? "page" : undefined}
                  onClick={() => setOpen(false)}
                >
                  {ui(item.label)}
                </Link>
              ))}
              <Link href="/aide" onClick={() => setOpen(false)}>
                {ui("Aide")}
              </Link>
            </nav>
            <div className="site-mobile-actions">
              {isAdmin && (
                <Link
                  href="/admin"
                  className="button button-secondary"
                  onClick={() => setOpen(false)}
                >
                  {ui("Administration")}
                </Link>
              )}
              <Link
                href={isAuthenticated ? "/dashboard" : "/connexion"}
                className="button button-secondary"
                onClick={() => setOpen(false)}
              >
                {ui(isAuthenticated ? "Mon espace" : "Connexion")}
              </Link>
              <Link
                href="/projets/nouveau"
                className="button button-primary"
                onClick={() => setOpen(false)}
              >
                {ui("Créer un projet")}
              </Link>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
