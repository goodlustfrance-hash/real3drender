import Image from "next/image";
import Link from "next/link";
import { getTranslations } from "@/lib/i18n/server";
import styles from "./WorkshopShowcase.module.css";

/** Always-visible workshop entry: server-rendered, independent of the animated tabs. */
export async function WorkshopShowcase() {
  const ui = await getTranslations();
  return (
    <section id="atelier-3d" aria-labelledby="atelier-3d-title" className={styles.section}>
      <div className={`container ${styles.layout}`}>
        <div className={styles.copy}>
          <p className="eyebrow">{ui("Meubles · Luminaires · Objets")}</p>
          <h2 id="atelier-3d-title" className={styles.title}>{ui("Atelier 3D")}</h2>
          <p className={styles.tagline}>{ui("Donnez forme à vos propres créations.")}</p>
          <p className={styles.description}>
            {ui("Créez un canapé, une table, un fauteuil, une lampe ou un objet décoratif. Partez d’un modèle ou dessinez une forme libre, puis ajustez chaque élément : dimensions, couleurs, matières et motifs.")}
          </p>
          <ul className={styles.categories} aria-label={ui("Exemples de créations 3D")}>
            <li>{ui("Canapés & fauteuils")}</li>
            <li>{ui("Tables & meubles")}</li>
            <li>{ui("Lampes & lustres")}</li>
            <li>{ui("Objets & formes libres")}</li>
          </ul>
          <Link href="/bibliotheque/atelier" className="couture-cta">
            {ui("Ouvrir l’Atelier 3D")} <span aria-hidden="true">↗</span>
          </Link>
        </div>
        <figure className={styles.visual}>
          {/* Already compressed WebP, served directly to avoid a cold image-optimizer request. */}
          <Image
            src="/media/home/premium/portfolio-mobilier.webp"
            alt={ui("Canapé, fauteuil, tables et suspension dans un intérieur contemporain")}
            width={1672}
            height={941}
            unoptimized
            className={styles.image}
          />
          <figcaption>{ui("Mobilier & matières · Illustration d’ambiance")}</figcaption>
        </figure>
      </div>
    </section>
  );
}
