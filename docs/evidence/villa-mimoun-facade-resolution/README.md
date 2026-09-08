# Façades : éléments désormais représentés, limites encore ouvertes

**REWORK / PARTIEL, sans commit ni déploiement.** Le candidat local est dans
`/tmp/r3d-2d3d/completed-candidate.json` ; le manifeste reproductible des ajouts est
[`../villa-mimoun-facade-resolution.json`](../villa-mimoun-facade-resolution.json).
Il complète le manifeste de toiture du ticket précédent. Le projet persistant de production
reste inchangé. Aucune IA, génération d'image ou modification de crédits n'a été utilisée.

## B-4 / B-5

B-4 est effectivement ouverte au RDC : composant bas **3 m**, allège **0**, linteau **3 m**,
quatre vantaux documentés. La largeur de découpe reste celle du plan canonique, **8,249 m**.
La nomenclature p.8 porte une composition superposée 400/810 + 300/810 ; la façade arrière
p.4 confirme les 3 m de la partie basse. La fiche source de **7 m** n'est pas réécrite.

**Le composant supérieur de 4 m n'est pas reconstruit.** Son association avec le B-3 étage,
sa largeur et son passage entre niveaux restent à résoudre. Le panneau bois au-dessus de la
baie est une représentation du brise-soleil légendé ; il ne prouve pas une ouverture derrière.
Ce point interdit de prétendre que tout l'ensemble B-4 est terminé.

B-5 avait déjà un vide réel. L'ancien vitrage à 20 % d'opacité et sans cadre laissait voir
le mur intérieur, donnant l'impression d'un mur extérieur plein. Les deux vantaux documentés
sont maintenant représentés dans ce vide, à **3,722 × 3 m**, allège 0. Aucun mur de fond n'a
été supprimé. La différence avec les **4,10 m** de la nomenclature reste explicitement ouverte.

Le compteur passe de **30 à 31 découpes**, par acceptation du seul composant bas documenté
de B-4. Les 39 ouvertures canoniques restent identiques. La couche de représentation ne peut
ni déplacer les jambages, ni élargir arbitrairement un vide ; ses cotes doivent être positives,
compatibles avec l'hôte et accompagnées d'au moins deux références documentaires distinctes.

## Escalier extérieur

Un véritable `Stair` extérieur s'ajoute à l'escalier intérieur intact : emmarchement **1,270 m**,
niveaux Studio **0 / 4,45 m**, **26 contremarches et 25 surfaces de marche**. Les 26 nez du
plan Terrasse p.5 sont mis en correspondance avec les 27 horizontales de la façade arrière,
départ et arrivée inclus. Le plan étage p.4 confirme la largeur imprimée 1,27 m et la montée.

Le précédent rapport avait laissé le dessin central en attente comme « coupure graphique ».
Le nouveau recoupement conserve chaque intervalle dessiné, y compris celui d'environ 1 m,
sans interpoler de marches. Cette surface élargie n'est pas rebaptisée palier : aucun libellé
ne le prouve. Les hauteurs sont dérivées du repère d'altitude de la façade ; le matériau neutre
et les contours visibles des marches sont des conventions Studio. Aucun garde-corps d'escalier
ou matériau documentaire n'est inventé.

## Garde-corps et finitions

- Trois tronçons de garde-corps verre suivent les rives de terrasses reliées au plan étage :
  deux à l'ouest, un devant la baie étage. Base **4,45 m**, sommet **5,45 m**, selon les cotes
  de façade +4,65/+5,65 et la hauteur écrite de 1 m. Les extensions et retours non réconciliés
  restent non représentés. L'épaisseur de vitrage de 12 mm est une convention de présentation.
- Le bois est appliqué aux bandeaux hauts avant/arrière et aux surfaces légendées lamelles /
  brise-soleil. Le détail des lamelles reste schématique. Le panneau arrière s'ancre sur la face
  extérieure réelle du mur, avec son épaisseur, plutôt qu'à une coordonnée approximative dans
  la maçonnerie. Cet ancrage est générique et ne contient aucun identifiant de projet.
- La pierre est appliquée aux deux rives et au couronnement du cadre oriental, en suivant la
  façade latérale gauche et les rives du plan. La cote +6,65 de cette façade est retenue ici ;
  les façades avant/arrière portent +6,85, divergence de 20 cm encore à réconcilier.
- Rouge Marrakech est relié aux panneaux repérés sur les trois façades. Les 38 `SurfaceFinish`
  désignent explicitement leur mur ou élément de façade, les pages et libellés source.
  Le nuancier Studio est une approximation de présentation, **pas une référence RAL/fabricant**.

Les coordonnées de cette villa sont des données de preuve dans un manifeste ; elles ne sont
pas dans le moteur. `OpeningRepresentation`, `FacadeElement`, `SurfaceFinish` et la construction
par correspondance de nez d'escalier sont génériques. Les catégories géométrie, finitions
documentaires et présentation restent séparées. Il n'y a pas d'extraction universelle automatique
des surfaces de finition dans ce ticket : les associations de cette preuve sont revues localement.

## Contrôles et limites

Quatre tests ciblés de `tests/facade-resolution.test.ts` passent : trous et invariants,
correspondance de l'escalier, rives des garde-corps / cibles des finitions, complétude et visibilité.
TypeScript sans émission et `git diff --check` passent. Les contrôles préservent les **204 murs
bruts, 186 CanonicalWall, 39 CanonicalOpening**, le recalage, l'escalier intérieur, les trois
FacadeSpan et toutes les données de terrain/piscine/clôture/végétation.

Le cinquième contrôle ouvre réellement le candidat dans Chromium / Next isolé. Les images
ci-dessous proviennent de cette scène. Un premier contrôle a détecté le bois arrière enfoui dans
l'épaisseur du mur ; l'ancrage sur face a été corrigé. Le fichier
[`visibility.json`](visibility.json) rapporte ensuite **14/14 intersections visibles** : B-4 basse,
B-5, escalier, trois garde-corps, quatre éléments bois et trois éléments pierre plus le panneau
Rouge Marrakech. Ce sont des rayons vers le centre des éléments depuis leurs façades, pas une
mesure exhaustive de leurs silhouettes ou un score de conformité de tout le dossier.

Les trois vues de façade isolent le bâtiment en masquant temporairement le site qui occultait
les parties basses. Axonométrie et dessus conservent le site. Aucune géométrie n'est changée
pour la capture. L'erreur d'enregistrement dans l'UI locale vient de l'interception volontaire
des requêtes d'écriture ; les appels externes sont aussi bloqués.

Le registre distingue maintenant `missing` d'une mention encore `unresolved`. Un élément
documenté sans objet, ou une baie sans découpe admissible, n'est plus réputé reconstruit par
son seul identifiant. Une finition doit référencer une liaison réellement appliquée. Le contrôle
de visibilité peut dégrader un élément existant mais non observé en `partially_reconstructed`.
La complétude reste séparée des 99 % de confiance des seuls murs/ouvertures ; elle n'est pas
certifiée. La comparaison automatique complète aux pixels des façades 2D reste non réalisée.

La vue locale est plus fidèle, mais **READY_LOCAL n'est pas prouvé pour toute la mission** :
haut B-4, largeur B-5, prolongements de garde-corps et divergence de couronnement restent ouverts.

![Façade principale locale](ortho-front.png)
![Façade arrière locale](ortho-rear.png)
![Façade latérale gauche locale](ortho-left.png)
![Axonométrie locale](facade-axo.png)
![Dessus local](ortho-top.png)
