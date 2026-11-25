"use client";
import Image from 'next/image';

import Link from "next/link";
import { useTranslations } from "@/components/i18n/LanguageProvider";
import { Icon } from "@/components/ui/Icon";
import styles from "./WorkshopInvitation.module.css";

/** A direct entrance to the existing workshop, with no project or paid generation created. */
export function WorkshopInvitation({ compact = false }: { compact?: boolean }) {
  const ui = useTranslations();
  return <section className={`${styles.invitation} ${compact ? styles.compact : ""}`} aria-label={ui("Atelier d’objets 3D")}>
    <div className={styles.copy}>
      <span className={styles.kicker}><Icon name="product" size={18} /> {ui("Atelier d’objets 3D")}</span>
      <h2>{ui("Imaginez la pièce.")}<br /><em>{ui("Créez le meuble.")}</em></h2>
      <p>{ui("Lampes, lustres, tapis, miroirs… Personnalisez un modèle, importez votre objet 3D ou recréez ses éléments depuis plusieurs plans cotés. Dimensions, matières et courbes : chaque détail vous appartient.")}</p>
      <ol className={styles.steps}>
        <li><span>01</span> {ui("Mesurez")}</li><li><span>02</span> {ui("Personnalisez")}</li><li><span>03</span> {ui("Placez en 3D")}</li>
      </ol>
      <Link href="/bibliotheque/atelier" className={styles.cta}>{ui("Créer mon objet 3D")} <span aria-hidden="true">↗</span></Link>
      <div style={{display:'flex',gap:20,flexWrap:'wrap',marginTop:18}}><Link href="/bibliotheque/atelier?atelier=import3d" style={{color:'#f3ddb3'}}>{ui("Importer mon objet 3D ↗")}</Link><Link href="/bibliotheque/atelier?atelier=plans" style={{color:'#f3ddb3'}}>{ui("Créer depuis mes plans ↗")}</Link></div>
      <small>{ui("Pour tous les profils · Création manuelle sans crédit IA")}</small>
    </div>
    <div className={styles.visual} aria-hidden="true">
      <span className={styles.caption}>{ui("De vos mesures à votre objet")}</span>
      <Image width={1320} height={800} src="/images/workshop/collection.webp" alt="" loading="lazy" style={{width:'100%',borderRadius:12,margin:'16px 0'}}/>
      <div className={styles.swatches}><i style={{background:"#ddc7a6"}} /><i style={{background:"#67806b"}} /><i style={{background:"#bb6e52"}} /><span>{ui("Vos couleurs. Vos matières.")}</span></div>
    </div>
  </section>;
}
