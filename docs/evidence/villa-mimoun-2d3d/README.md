# Villa Mimoun — contrôle documentaire 2D → Studio

## État de livraison

Validation locale, sans IA et sans déploiement. Les données candidates sont conservées dans
[`../villa-mimoun-2d3d.json`](../villa-mimoun-2d3d.json), indépendamment des murs canoniques.
Le projet persistant de production n'a pas été modifié. Le manifeste doit encore être appliqué
au champ `plan.documentedSurfaces` du projet lors d'une mise en service autorisée : déployer
le code seul ne fera pas apparaître la toiture de Villa Mimoun.

Le navigateur de validation utilise une copie du projet avec ce champ ajouté. Aucun autre
champ architectural n'est changé. Les images montrent ce candidat, pas la production.

## Sources consultées et absences constatées

Les SHA-256 des deux PDF sont dans le manifeste, vérifiés contre les fichiers originaux.

| Source | Pages consultées | Constat / utilisation |
| --- | --- | --- |
| Maçonnerie, 16/03/2023 | 3 RDC, 4 étage | Recalage existant conservé ; terrasses inférieures et vides distingués |
| Maçonnerie | 5 Terrasse | Toiture absente du ProjectPlan ; contour vectoriel de la toiture centrale et acrotère repris |
| Maçonnerie | 6 aménagement jardin | Sol extérieur uniforme ; terrain végétalisé, parking, terrasses, plage et massifs distingués |
| Maçonnerie | 7–9 nomenclature | Remplissages simples remplacés par cadres et panneaux sur les ouvertures qualifiées |
| Façades, 30/12/2022 | 1–4 façades, 5 A-A, 7 B-B | Altitudes toiture +8,10 / acrotère +8,50, RDC documentaire +0,20 |
| Façades | 6 nomenclature portes | Vérification croisée ; aucune dimension ou composition incertaine ajoutée |

## Toiture et terrasses

Le contour provient des segments PDF p.5, avec la cote globale de 33,06 m. Le manifeste
conserve les sommets PDF, l'échelle et la translation dans le repère déjà recalé. L'arrondi
des sommets Studio est de 0,001 m, pas une estimation de précision du document.

La dalle haute est à Z Studio 7,90 m, le sommet d'acrotère à 8,30 m ; les trois portions
documentées de terrasses inférieures sont à 4,45 m. L'acrotère haut suit deux contours PDF
formant un anneau, haut de 0,40 m. Les zones « Vide sur Terrasse » restent hors dalle haute.
La dalle est épaisse de 0,25 m, comme les façades et niveaux existants ; A-A dessine
localement 0,20 m : cette divergence documentaire reste explicitée, sans modifier les niveaux.

La pergola, le jacuzzi, leurs marches et les plantations hautes sont visibles au dossier,
mais leur géométrie 3D complète et leurs altitudes ne sont pas qualifiées ici. Ils ne sont
pas ajoutés. Aucun accès ni trémie nouvelle n'est supposé. La terrasse orientale n'est
complétée que sous les marches : cette partie de la maquette reste donc partielle.

## Menuiseries

29 des 30 découpes acceptées possèdent une nomenclature documentaire avec confiance ≥ 0,8.
Elles reçoivent cadres, panneaux et subdivisions suivant le nombre de vantaux connu.
Position, largeur, hauteur et allège restent celles de la découpe acceptée ; le linteau
résulte de la même hauteur, sans changer les murs. Les profils de 4 cm maximum et leur
teinte sont des conventions de présentation, pas des cotes de fabrication. Aucun sens
d'ouverture, poignée ou largeur de partie fixe n'est inventé.

B-5 RDC reste un remplissage simple : confiance 0,6 et divergence largeur mesurée 3,72 m /
nomenclature 4,10 m. B-3 étage sans hauteur reste non découpée ; son FacadeSpan RDC reste
inchangé. B-4 conserve 7 m de hauteur et son refus de découpe dans l'hôte de 4,20 m.

## Sols

44 rectangles disjoints de présentation complètent les espaces végétalisés du plan de masse
hors plateforme, piscine, terrasses, parking et massifs existants. La qualification est
« zone végétalisée » ; le matériau gazon ne prétend pas prouver une espèce ou un revêtement.
La plateforme existante reste une approximation rectangulaire : ses retraits et les petits
cheminements ne sont pas redessinés ici. Aucun arbre n'est déplacé.

## Vérification

Quatre tests ciblés passent dans `tests/documented-studio-fidelity.test.ts` : provenance et
invariants ; sommets/altitudes/vides de toiture ; menuiseries admissibles ; exclusions des
zones végétalisées. TypeScript `--noEmit --incremental false` et `git diff --check` passent.
Les invariants vérifiés sont 204 murs bruts, 186 CanonicalWall, 39 CanonicalOpening,
30 découpes, 3 FacadeSpan, 1 escalier et l'égalité des données de site/recalage.

Le cinquième contrôle est le navigateur Chromium sur une instance Next isolée : sélection
réelle Dessus puis Axo, sans appel IA. Les requêtes d'écriture sont interceptées, ce qui
explique « Échec de l'enregistrement » sur les captures. Aucune erreur JavaScript n'a été
rapportée pendant cette capture. Une tentative complémentaire de capture sans les surfaces
a échoué à la fermeture du navigateur ; aucune preuve avant/après n'est revendiquée.

Comparaison visuelle avec p.5 et p.6 : toiture centrale à décrochements et terrasses latérales
dégagées visibles, piscine longitudinale et clôture préservées, sols végétalisés distincts
des terrasses et du parking. Ce contrôle ne constitue pas une mesure de conformité
centimétrique de toute la maquette ; les limites décrites ci-dessus restent ouvertes.

![Dessus Studio local](studio-top.png)
![Axonométrie Studio locale](studio-axo.png)
