"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";
import Link from "next/link";

/** Retour EXPLICITE et DÉTERMINISTE (ticket « FINITION ADMIN & VITRINE », point 2).
 *
 *  Volontairement un `<Link href>` et jamais `window.history.back()` : l'historique d'un
 *  navigateur peut pointer vers un moteur de recherche, un email ou une autre application — un
 *  « Retour » qui fait sortir de Real3DRender n'est pas un retour, c'est une fuite. Ici la
 *  destination est écrite dans la page qui affiche le lien, donc toujours connue, toujours interne,
 *  et identique au clavier, à la souris et au doigt. */
export function BackLink({ href, label }: { href: string; label: string }) {
  const ui = useTranslations();

  return <Link href={href} className="back-link" data-back-link><span aria-hidden="true">←</span>{ui(label)}</Link>;
}
