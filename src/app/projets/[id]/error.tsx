"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useEffect } from "react";

// Filet UX uniquement (diagnostic production, incident DYNAMIC_SERVER_USAGE) — ne corrige aucune
// cause racine : sans ce fichier, une exception de rendu sur /projets/[id] remontait en 500 brut,
// corps vide, jamais un message lisible. `error.digest` n'est jamais affiché (même principe que le
// reste de l'application : aucun détail technique/fournisseur visible au particulier) ; il est
// seulement journalisé côté navigateur pour un futur diagnostic, jamais renvoyé au serveur ici.
export default function ProjectDetailError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const ui = useTranslations();

  useEffect(() => { console.error(error); }, [error]);
  return (
    <div className="section" style={{ maxWidth: 480, margin: "0 auto", textAlign: "center" }}>
      <p className="analysis-error" role="alert">{ui("Nous n'avons pas réussi à afficher ce projet. Réessayez dans quelques instants.")}</p>
      <button type="button" className="button button-secondary" style={{ marginTop: 16 }} onClick={reset}>{ui("Réessayer")}</button>
    </div>
  );
}
