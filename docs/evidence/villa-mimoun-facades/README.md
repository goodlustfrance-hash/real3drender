# Contrôle des façades — REWORK / PARTIEL

Le modèle n'est pas aligné sur toutes les façades. Aucun rendu IA, changement de crédits,
appel au provider, reconstruction automatique ou déploiement n'a été effectué.
Les données persistantes de production n'ont pas changé. Le candidat local reprend les
surfaces de toiture préparées au ticket précédent et ajoute le registre
[`../villa-mimoun-facade-review.json`](../villa-mimoun-facade-review.json).

## Confrontation des sources

Façades PDF `b065a1a156674b449f3524b57d00bae2`, 30/12/2022, pages 1, 3 et 4 ;
plans maçonnerie `1848e66c06ff466ab4aba7725b7b75b5`, 16/03/2023, RDC p.3,
étage p.4, terrasse p.5, nomenclature p.7–9 ; niveaux des coupes A-A / B-B et
du ProjectPlan existant. Les empreintes des PDF sont archivées au ticket précédent.
L'antériorité des façades ne suffit pas à arbitrer les différences de dimensions.

| Façade | Dessin 2D | Constat Studio |
| --- | --- | --- |
| Principale p.1 | Porte principale, six fenêtres RDC, baie étage | Menuiseries principalement présentes ; hauteurs/allèges et correspondance individuelle encore à contrôler |
| Principale p.1 | Lamelles bois sur volume haut gauche ; bandeau bois haut ; Rouge Marrakech sur panneaux indiqués ; pierre sur rive gauche ; plantes au RDC et sur toiture | Finitions non appliquées ; surfaces d'application non réconciliées au plan ; bacs hauts absents |
| Arrière p.4 | Cinq ensembles vitrés RDC, dont ensemble central de 3 m en partie basse ; baie étage | B-1 et B-6 découpées avec cadres ; B-2 en travée vitrée ; B-5 découpée mais sa visibilité orthographique reste à résoudre ; B-4 centrale refusée et mur plein |
| Arrière p.4 | Bandeau bois, brise-soleil vertical central, garde-corps verre à +4,65/+5,65 ; rive pierre, Rouge Marrakech, plantations hautes | Absents ; aucune texture ou vitre plaquée sur un mur ne prétend les reconstruire |
| Latérale gauche p.3 | Grand panneau central plein encadré de pierre, deux ouvertures verticales à droite, bandeau bois, Rouge Marrakech, jardinières | Grand panneau plein cohérent ; ouverture RDC non visible dans la vue locale, correspondance à résoudre ; pierre et finitions absentes |
| Toutes | Toiture +8,10 / acrotère +8,50 ; saillies et retraits | Toiture centrale candidate présente à Z Studio 7,90 / 8,30 ; détails de saillies, parements et garde-corps encore incomplets |

### Baies : ce qui est mesuré

Le contrôle analytique utilise les découpes effectivement acceptées par
`segmentWallWithOpenings`, pas la seule présence d'une CanonicalOpening.
B-4 n'est pas découpée : hauteur composée de 7 m contre hôte de 4,20 m.
La façade montre une partie inférieure de 3 m. Il reste à qualifier les composants et
leur relation avec B-3 étage, sans simplement ramener la hauteur totale à celle du mur.

B-1 RDC et B-6 ont une découpe de 3 m de hauteur, donc écart de hauteur nul par rapport
à la cote de façade. Leurs trois bandes de murs respectives ont déjà les hostBindings
nécessaires : aucune nouvelle propagation ni modification canonique n'a été introduite.
Une découpe valide ne prouve toutefois pas à elle seule la visibilité depuis l'extérieur.
La vue arrière conserve un panneau opaque à la position attendue de B-5 : cette occultation
reste à rechercher, même si le compteur indique une découpe acceptée.

**Limite :** `compareFacadeOpenings` vérifie présence et dimensions de découpes liées par
un rapprochement documentaire explicite. Ce n'est pas un comparateur d'images de façades.
La silhouette, les occultations, les retraits, les matériaux et garde-corps ne sont pas
encore validés automatiquement contre les pixels 2D. Aucun score global n'est annoncé.

### Escalier extérieur

Il est distinct de l'escalier intérieur existant. Position générale à l'ouest du plan,
flèche de montée vers le nord, largeur cotée 1,27 m sur l'étage ; départ/arrivée documentaire
+0,20 / +4,65 m. L'étage comporte 26 traits de marches avec une coupure graphique centrale.
La façade arrière comporte 27 horizontales, départ et arrivée inclus. Les intervalles du
plan près de la coupure ne sont pas des girons physiques qualifiés. Leur correspondance
avec l'élévation reste à résoudre ; ni marches intermédiaires ni garde-corps ne sont inventés.
L'escalier extérieur reste **unresolved et non reconstruit**, explicitement dans le registre.

## Changements locaux et séparation des données

- Géométrie : aucun mur, ouverture canonique, escalier ou site modifié ; 186 murs et
  30 découpes maintenus. Les trois FacadeSpan qualifiées ont désormais des cadres/panneaux
  via le même composant que les ouvertures qualifiées, sans maçonnerie ajoutée derrière.
- Finitions documentées : bois, pierre et couleur sont conservés avec leur texte/page,
  encore non appliqués. Le brise-soleil et le verre sont des éléments à réconcilier.
- Présentation : teinte et épaisseur des profils de menuiserie sont conventionnelles ;
  le gazon du candidat précédent reste un matériau de présentation des zones végétalisées.

Le registre générique voyage dans `ProjectPlan.architecturalCompleteness` et s'affiche dans
le Studio. Le lecteur local de marques conserve les mentions textuelles et le rebuild les
regroupe entre les pages de plans, façades/coupes et nomenclature déjà lues. Une ouverture
non découpable ne peut être déclarée reconstruite par son seul identifiant. Une finition
sans liaison vérifiable reste non résolue. Une omission volontaire ne certifie pas la fidélité.

**Ce qui manque encore au moteur générique :** reconnaissance des éléments uniquement
dessinés, réconciliation géométrique automatique multi-sources, lecture exhaustive du site
et de la toiture pour ces catégories, liaisons de finitions, et comparaison automatique
des vues orthographiques. Les 26 catégories de couverture restent à examiner ; l'absence
de mot-clé n'est jamais interprétée comme une absence d'ouvrage. Le registre est donc une
première protection contre les omissions, pas une promesse d'extraction exhaustive.

## Contrôle local

Quatre tests ciblés de `tests/facade-completeness.test.ts` passent. TypeScript sans émission
passe. Le cinquième contrôle ouvre réellement Chromium sur Next isolé, intercepte toutes
les écritures et tous les domaines externes, puis capture Perspective, Axo et trois vues
orthographiques. L'erreur d'enregistrement visible est due à cette interception volontaire.

Un crochet de capture présent uniquement dans la copie de validation utilise la scène Three
réelle. Ses caméras orthographiques sont cadrées depuis les boîtes géométriques des murs,
sans coordonnées de projet dans le moteur. Le site est temporairement masqué pour ces trois
captures d'inspection, puis restauré : la clôture cachait sinon le bas des façades. Les images
perspective/axo conservent tout le site. Les deux boutons conservent ici un angle similaire
avec la vue enregistrée du projet ; aucune mesure de projection isométrique n'est revendiquée.

![Perspective locale](facade-perspective.png)
![Axonométrie locale](facade-axo.png)
![Arrière, inspection orthographique sans site](ortho-rear.png)
![Principale, inspection orthographique sans site](ortho-front.png)
![Latérale gauche du dossier, inspection sans site](ortho-left.png)

Le critère de réussite échoue visiblement : B-4 pleine, B-5 occultée, escalier extérieur,
parements et garde-corps manquants. **REWORK**, sans déploiement.
