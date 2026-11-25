import { getTranslations } from "@/lib/i18n/server";
// Finalisation "états loading/error/empty cohérents" : filet de secours au niveau racine — une
// route asynchrone sans loading.tsx propre (ex. /projets, Server Component qui lit le disque) ne
// montrait auparavant rien pendant le chargement. Volontairement minimal (aucun spinner/librairie),
// même sobriété que le reste du produit.
export default async function Loading() {
  const ui = await getTranslations();

  return (
    <div className="section" style={{ maxWidth: 480, margin: "0 auto", textAlign: "center", padding: "80px 16px" }}>
      <p className="page-description">{ui("Chargement…")}</p>
    </div>
  );
}
