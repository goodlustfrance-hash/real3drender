import Image from "next/image";
import { BRAND_LOGO_SRC } from "@/components/ui/Brand";

// ÉCRAN D'INTRO (tickets « LOGO PREMIUM + ÉCRAN D'INTRO » puis « FINITION PRODUIT »).
//
// Un seul écran, une seule fois : à l'arrivée sur la page d'accueil, l'emblème apparaît en grand
// sur le noir, une lumière cuivrée le traverse, deux phrases se succèdent, puis tout s'efface sur
// la homepage.
//
// LE LOGO EST LA VERSION TRANSPARENTE (correction du ticket « FINITION PRODUIT »). La version à
// fond noir laissait voir un CARRÉ autour de l'emblème : son noir (#000 du fichier) n'est pas
// exactement celui du fond de l'écran (un dégradé graphite → noir), et la différence se lit
// nettement à cette taille. Avec le fichier détouré, il n'y a plus aucune arête : le fond de
// l'intro est le seul fond visible.
//
// Le reflet ne peut donc plus être une bande posée sur toute la surface (elle deviendrait, elle
// aussi, un rectangle traversant l'écran) : il est MASQUÉ PAR L'EMBLÈME lui-même
// (mask-image sur le fichier PNG), et ne se voit donc que sur les pleins du monogramme et du
// mot-symbole. Là où le navigateur ne sait pas masquer, le reflet est simplement absent — jamais
// une bande visible sur le fond.
//
// L'animation est ENTIÈREMENT en CSS (voir .brand-intro dans globals.css) : rien n'attend le
// JavaScript, rien ne bloque le rendu de la page qui est déjà là, dessous, complète. La durée
// TOTALE est bornée par le CSS (4,50 s : 3,95 s d'affichage + 0,55 s de fondu de sortie) quelle
// que soit la vitesse du réseau — jamais une pause artificielle ajoutée à une page lente.
//
// La séquence, telle qu'elle se déroule (ticket « SPLASH / LOGO + PHRASES PLUS LONGUES ») :
//   0,00 → 0,60 s  l'emblème apparaît, léger zoom d'approche ;
//   0,60 → 2,35 s  « Bienvenue sur Real3DRender », pleinement lisible de 1,06 à 1,95 s ;
//   2,30 → 3,00 s  la seconde phrase prend sa place, sans jamais chevaucher la première ;
//   3,00 → 3,95 s  « De vos idées à l'espace réel. » reste affichée, immobile ;
//   3,95 → 4,50 s  fondu de l'écran entier vers la homepage.
// La version précédente tenait en 2,34 s — trop court pour regarder le logo et finir la seconde
// phrase.
//
// Le script en ligne marque <html data-intro="seen">, ce que le CSS traduit par « ne pas
// l'afficher ». La marque est posée sur la racine du document, HORS de l'arbre React : elle survit
// donc à l'hydratation et aux navigations internes — retirer le nœud, lui, ne suffisait pas
// (React le recréait depuis sa charge utile, et l'intro revenait sur l'accueil).
//
// DEUX moments la posent, et il faut bien les deux :
//   — au chargement d'un document où l'intro a DÉJÀ été vue dans cet onglet : avant la première
//     peinture, donc sans le moindre clignotement ;
//   — à la fin de la toute première lecture : sans cela, revenir à l'accueil par un lien interne
//     (navigation côté client, même document) remontait le composant et REJOUAIT l'intro — le
//     défaut a été constaté en production, la marque n'existant alors qu'au chargement suivant.
// Ce minuteur ne pilote jamais l'animation, qui reste entièrement CSS et se retire toute seule :
// s'il ne s'exécutait pas, l'intro se déroulerait et disparaîtrait exactement pareil.
// `prefers-reduced-motion` est géré en CSS : un fondu simple, sans zoom ni balayage lumineux.
export const INTRO_SESSION_KEY = "r3d-intro-seen";

/** Durée TOTALE de la séquence, en millisecondes — la même que celle déclarée dans globals.css
 *  (3,95 s d'affichage + 0,55 s de fondu). Elle ne pilote PAS l'animation, qui reste entièrement
 *  CSS : elle sert uniquement à savoir quand l'intro a fini d'être jouée. Un test vérifie que les
 *  deux valeurs ne divergent pas. */
export const INTRO_TOTAL_MS = 4500;

/** Les deux phrases de l'intro, dans l'ordre — exportées pour que le test les vérifie sur la
 *  source elle-même plutôt que sur une copie. */
export const INTRO_LINES = ["Bienvenue sur Real3DRender", "De vos idées à l'espace réel."] as const;

export function BrandIntro() {
  return <>
    <div className="brand-intro" id="brand-intro" role="presentation" aria-hidden="true">
      <div className="brand-intro-stage">
        <div className="brand-intro-logo">
          <Image src={BRAND_LOGO_SRC} alt="" width={520} height={520} priority quality={92} sizes="(max-width: 700px) 74vw, 520px" />
          <span className="brand-intro-sheen" aria-hidden="true" />
        </div>
        <p className="brand-intro-line brand-intro-line-first">{INTRO_LINES[0]}</p>
        <p className="brand-intro-line brand-intro-line-second">{INTRO_LINES[1]}</p>
      </div>
    </div>
    <script
      // Une ligne, exécutée avant la première peinture : c'est la seule façon de ne PAS montrer
      // l'intro à quelqu'un qui revient sur l'accueil depuis une autre page.
      dangerouslySetInnerHTML={{ __html: `(function(){try{var d=document.documentElement;if(sessionStorage.getItem("${INTRO_SESSION_KEY}")){d.setAttribute("data-intro","seen");return}sessionStorage.setItem("${INTRO_SESSION_KEY}","1");setTimeout(function(){d.setAttribute("data-intro","seen")},${INTRO_TOTAL_MS + 200})}catch(_){}})();` }}
    />
  </>;
}
