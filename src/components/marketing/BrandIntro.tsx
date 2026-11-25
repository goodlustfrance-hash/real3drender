import Image from "next/image";
import { getTranslations } from "@/lib/i18n/server";
import { BRAND_LOGO_SRC } from "@/components/ui/Brand";

// ÉCRAN D'INTRO (tickets « LOGO PREMIUM + ÉCRAN D'INTRO » puis « FINITION PRODUIT »).
//
// Un seul écran, une seule fois : à l'arrivée sur la page d'accueil, l'emblème apparaît en grand
// sur le noir, une lumière cuivrée le traverse, la signature s'écrit dessous, puis tout s'efface
// sur la homepage.
//
// LE LOGO EST LA VERSION TRANSPARENTE (correction du ticket « FINITION PRODUIT »). La version à
// fond noir laissait voir un CARRÉ autour de l'emblème : son noir (#000 du fichier) n'est pas
// exactement celui du fond de l'écran (un dégradé graphite → noir), et la différence se lit
// nettement à cette taille. Avec le fichier détouré, il n'y a plus aucune arête : le fond de
// l'intro est le seul fond visible.
//
// Le reflet ne peut donc plus être une bande posée sur toute la surface (elle deviendrait, elle
// aussi, un rectangle traversant l'écran) : il est MASQUÉ PAR L'EMBLÈME lui-même
// (mask-image sur son canal alpha), et ne se voit donc que sur les pleins du monogramme et du
// mot-symbole. Là où le navigateur ne sait pas masquer, le reflet est simplement absent — jamais
// une bande visible sur le fond.
//
// L'animation est ENTIÈREMENT en CSS (voir .brand-intro dans globals.css) : rien n'attend le
// JavaScript, rien ne bloque le rendu de la page qui est déjà là, dessous, complète.
//
// ELLE EST COURTE (ticket « PERFORMANCE MOBILE DE LA HOMEPAGE ») : 1,00 s en tout, contre 4,50 s
// auparavant. L'intro masquait le hero pendant quatre secondes et demie à chaque première visite —
// sur un téléphone, c'est le temps qu'il faut pour repartir. Elle est redevenue une SIGNATURE :
//   0,00 → 0,25 s  l'emblème apparaît, léger zoom d'approche, la signature écrite le suit ;
//   0,15 → 0,75 s  une passe de lumière cuivrée traverse l'emblème ;
//   0,68 → 1,00 s  fondu de l'écran entier vers la homepage.
// Une seule phrase reste — la signature : personne ne lit deux phrases en une seconde, et
// « Bienvenue sur Real3DRender » répétait le nom que l'emblème porte déjà.
//
// LE MASQUE DU REFLET EST UN FICHIER DÉDIÉ (real3drender-logo-v3-mask.webp, 64 Ko) : un masque ne
// lit que le canal alpha. Pointer `mask-image` sur le PNG maître faisait télécharger 2,1 Mo BRUTS à
// chaque visiteur — c'était le plus gros fichier de la page, et il retardait l'image du hero sur
// une connexion mobile. L'emblème affiché, lui, passe par next/image (AVIF, ~50 Ko) et n'est
// volontairement PAS `priority` : la seule image préchargée de la page reste celle du hero.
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
// La fin de lecture est celle de l'ANIMATION (`animationend` du fondu de sortie), pas une durée
// comptée depuis l'exécution du script : l'animation CSS ne démarre qu'à la première peinture, qui
// arrive parfois une seconde plus tard sur un téléphone. Avec une intro d'une seconde, un minuteur seul
// coupait le fondu net (`display: none` en plein milieu) — constaté au navigateur. Le minuteur
// reste comme simple filet (onglet ouvert en arrière-plan, animations désactivées) : il ne pilote
// jamais l'animation, qui reste entièrement CSS et se retire toute seule.
// `prefers-reduced-motion` est géré en CSS : un fondu simple, sans zoom ni balayage lumineux.
export const INTRO_SESSION_KEY = "r3d-intro-seen";

/** Durée TOTALE de la séquence, en millisecondes — la même que celle déclarée dans globals.css
 *  (0,68 s d'affichage + 0,32 s de fondu). Elle ne pilote PAS l'animation, qui reste entièrement
 *  CSS : elle sert uniquement à savoir quand l'intro a fini d'être jouée. Un test vérifie que les
 *  deux valeurs ne divergent pas. */
export const INTRO_TOTAL_MS = 1000;

/** La signature de l'intro — exportée pour que le test la vérifie sur la source elle-même plutôt
 *  que sur une copie. */
export const INTRO_LINE = "De vos idées à l'espace réel.";

export async function BrandIntro() {
  const ui = await getTranslations();
  return <>
    <div className="brand-intro" id="brand-intro" role="presentation" aria-hidden="true">
      <div className="brand-intro-stage">
        <div className="brand-intro-logo">
          <Image src={BRAND_LOGO_SRC} alt="" width={520} height={520} loading="eager" sizes="(max-width: 700px) 74vw, 520px" />
          <span className="brand-intro-sheen" aria-hidden="true" />
        </div>
        <p className="brand-intro-line">{ui(INTRO_LINE)}</p>
      </div>
    </div>
    <script
      // Une ligne, exécutée avant la première peinture : c'est la seule façon de ne PAS montrer
      // l'intro à quelqu'un qui revient sur l'accueil depuis une autre page.
      dangerouslySetInnerHTML={{ __html: `(function(){try{var d=document.documentElement,seen=function(){d.setAttribute("data-intro","seen")};if(sessionStorage.getItem("${INTRO_SESSION_KEY}")){seen();return}sessionStorage.setItem("${INTRO_SESSION_KEY}","1");var n=document.getElementById("brand-intro");if(n)n.addEventListener("animationend",function(e){if(e.animationName==="brand-intro-out")seen()});setTimeout(seen,${INTRO_TOTAL_MS + 4000})}catch(_){}})();` }}
    />
  </>;
}
