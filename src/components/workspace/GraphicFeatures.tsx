"use client";

import Link from 'next/link';
import Image from 'next/image';
import { Icon } from '@/components/ui/Icon';
import { useTranslations } from '@/components/i18n/LanguageProvider';
import { GRAPHIC_TOOLS } from '@/lib/workspace/graphic-tools';
import styles from './GraphicFeatures.module.css';

export function GraphicFeatures({ compact = false }: { compact?: boolean }) {
  const ui = useTranslations();
  const [workshop, ...features] = GRAPHIC_TOOLS;
  return <section id="nouveautes" className={styles.section} aria-labelledby="graphic-features-title">
    <div className={styles.intro}>
      <div>
        <p className={styles.eyebrow}>{ui('Nouveautés · Création & design')}</p>
        <h2 id="graphic-features-title">{ui('Votre idée. Votre meuble. Votre présentation.')}</h2>
        <p className={styles.lead}>{ui('Vendeurs de meubles, designers ou particuliers : créez votre objet, personnalisez-le à votre image et préparez les visuels à partager.')}</p>
      </div>
      <Link href={compact ? '#catalogue-outils' : '/outils'} className={styles.allTools}>{ui(compact ? 'Rechercher parmi tous les outils' : 'Explorer tous les outils')} <Icon name="arrow-right" size={18} /></Link>
    </div>

    <article className={styles.workshop}>
      <div className={styles.workshopCopy}>
        <span className={styles.lightBadge}>{ui('Atelier 3D · Sans crédit IA')}</span>
        <h3>{ui('Un meuble à vos mesures, jusque dans les détails.')}</h3>
        <p>{ui('Canapés, lampes, lustres, tapis, miroirs : partez d’un modèle, importez votre fichier 3D ou recréez votre objet depuis plusieurs plans cotés. Un parcours guidé, des dimensions précises et votre signature.')}</p>
        <div className={styles.actions}>
          <Link href={workshop.href} className={styles.primary}>{ui(workshop.cta)} <Icon name="arrow-right" size={18} /></Link>
          <Link href="/bibliotheque/atelier?atelier=formes#atelier-formes" className={styles.onDarkLink}>{ui('Dessiner une forme courbe')} ↗</Link>
          <Link href="/bibliotheque/atelier?atelier=import3d" className={styles.onDarkLink}>{ui('Importer mon objet 3D')} ↗</Link>
          <Link href="/bibliotheque/atelier?atelier=plans" className={styles.onDarkLink}>{ui('Créer depuis mes plans')} ↗</Link>
        </div>
      </div>
      <div><div className={styles.heroImage}><Image src={workshop.preview!} alt={ui("Collection de modèles 3D personnalisables de l’atelier")} fill sizes="(max-width: 700px) 90vw, 420px" style={{objectFit:'cover'}}/></div><ol className={styles.journey}>
        <li><span>01</span><div><strong>{ui('Créez')}</strong><p>{ui('Un objet à vos dimensions, modifiable en 3D.')}</p></div></li>
        <li><span>02</span><div><strong>{ui('Personnalisez')}</strong><p>{ui('Votre palette, vos motifs, votre logo.')}</p></div></li>
        <li><span>03</span><div><strong>{ui('Présentez')}</strong><p>{ui('Un visuel produit ou un dossier coté pour votre client.')}</p></div></li>
      </ol></div>
    </article>

    <div className={styles.collectionIntro}><span>{ui("LA COLLECTION SIGNATURE")}</span><h3>{ui("Un point de départ. Mille possibilités.")}</h3><p>{ui("Choisissez une silhouette : chaque pièce, chaque teinte et chaque mesure reste à vous.")}</p></div>
    <div className={styles.collection}>{([['chesterfield','Chesterfield','Capitonnage & cuir cognac'],['stitched','Ligne contemporaine','Tissu sauge & surpiqûres'],['chandelier','Lumière sculpturale','Globes & laiton'],['mirror','Reflets','Cadre & matières']] as const).map(([id,label,detail])=><Link key={id} href={`/bibliotheque/atelier?modele=${id}`}><div><Image src={`/images/workshop/${id}.webp`} width={700} height={500} alt={ui(label)}/></div><span>{ui(detail)}</span><strong>{ui(label)} <b aria-hidden="true">↗</b></strong></Link>)}</div>
    <div className={styles.grid}>
      {features.map(tool => <article key={tool.id} className={styles.card} data-graphic-tool={tool.id}>
        <div className={styles.cardImage}><Image src={tool.preview!} alt={ui(tool.label)} fill sizes="(max-width: 700px) 90vw, (max-width: 1100px) 45vw, 400px" style={{objectFit:'cover'}}/><span className={styles.imageLabel}>{ui('Inspiration')}</span></div><div className={styles.cardTop}><span className={styles.badge}>{ui(tool.guide.cost)}</span></div>
        <h3>{ui(tool.label)}</h3>
        <p>{ui(tool.description)}</p>
        <p className={styles.benefit}><strong>{ui('Pour vous :')}</strong> {ui(tool.guide.benefit)}</p>
        <div className={styles.cardActions}>
          <Link className={styles.cardLink} href={tool.action ? `/outils/${tool.id}` : tool.href}>{ui(tool.cta)} <Icon name="arrow-right" size={16} /></Link>
          <Link className={styles.helpLink} href={`/outils/${tool.id}`} aria-label={`${ui('Comment utiliser')} : ${ui(tool.label)}`}>{ui('Comment ça marche ?')}</Link>
        </div>
      </article>)}
    </div>
    <p className={styles.note}>{ui('La création manuelle, les motifs, les couleurs et les exports de l’atelier ne consomment aucun crédit IA. Les retouches IA sont lancées uniquement après votre confirmation.')}</p>
  </section>;
}
