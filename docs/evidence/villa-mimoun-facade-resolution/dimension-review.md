# Revue documentaire B-4 / B-5 et terrasse — PARTIEL

Revue du 8 septembre 2026. Aucune modification du modèle, aucun appel IA,
aucun déploiement. Les corrections candidates antérieures sont conservées.
Les références documentaires et SHA-256 sont dans le manifeste adjacent
`../villa-mimoun-facade-resolution.json`.

## B-5 : largeur documentaire déterminée, application non résolue

- Maçonnerie du 16 mars 2023, page 3 : repère B-5 à `(534.12, 667.68)`
  points PDF, cote **4.10** à `(533.88, 675)` ; les pointes de la cote
  sont à `x=482.64` et `x=598.80`, `y=672.48`.
- Nomenclature du même dossier, page 8 : B-5, aluminium, coulissant deux
  vantaux, **300/410 cm**, allège zéro, linteau 300 cm.
- Façade arrière du 30 décembre 2022, page 4 : deuxième baie depuis
  l'escalier extérieur, jambages extérieurs `x=342.96` et `459.12`,
  bas `y=522.56`, haut `y=437.48`. La hauteur cotée de 3 m donne
  `(459.12-342.96)/(522.56-437.48)*3 = 4.09591 m`.
  C'est une mesure du dessin, pas une cote de fabrication supplémentaire.
- Conclusion : **4.10 m** est justifié par deux cotes concordantes et la
  façade. **3.722 m n'est pas la largeur documentaire**.
- Le candidat garde cependant 3.722 m dans un hôte de 4.082 m, avec un
  centre de découpe proche de 18.870 m. Élargir autour de ce centre à
  4.10 m atteindrait x=20.920 alors que l'hôte finit à 20.732 : le problème
  comprend le raccord des jambages à l'hôte, pas seulement la largeur.
  La cause exacte dans l'extraction/raccord n'est pas démontrée ici.
  Aucun écrêtage, déplacement arbitraire ou allongement du mur n'est appliqué.

## B-4 : composition prouvée, raccord supérieur restant

- Nomenclature page 8 : largeur 8.10 m, hauteur totale **7.00 m** ;
  coulissant inférieur de **3.00 m**, quatre vantaux/quatre rails ;
  quatre châssis fixes supérieurs de **4.00 m**, allège **3.00 m**,
  linteau **7.00 m**. Ce n'est pas une baie monobloc de 7 m au RDC.
- Façade arrière page 4 : vitrage inférieur coté 3.00 m, brise-soleil
  au-dessus ; annotation 7.05 m dans la zone supérieure. La différence
  de 5 cm avec la nomenclature n'est pas assimilée silencieusement à une
  tolérance. Les documents ne sont pas de la même date.
- Plan étage page 4 : repère **B-3** dans cette zone, largeur cotée
  **8.07 m**. Le lien avec les châssis fixes de B-4 doit être réconcilié,
  sans qualifier arbitrairement l'ouverture B-3 existante.
- L'hôte RDC mesure 4.20 m de haut ; le niveau étage commence à 4.45 m.
  Le fixe de B-4 commence à Z=3.00 et finit à Z=7.00 relativement au RDC :
  il traverse les limites de ces hôtes. Le composant bas actuellement
  découpé ne prouve pas la représentation de l'ensemble.
- Le fixe supérieur reste non reconstruit. La présence du parement/brise-soleil
  ne constitue pas une preuve de vitrage derrière celui-ci.

## Terrasse, jacuzzi et plantations

- Plans étage page 4 et terrasse page 5 : jacuzzi explicitement nommé,
  contour à angles coupés, zone surélevée accessible par marches ;
  plantations dessinées en L au nord-est de cette terrasse.
- Il s'agit de la terrasse du niveau étage, pas d'une justification pour
  placer un bassin sur la toiture principale à Z=7.90.
- Page 5, enveloppe extérieure du symbole jacuzzi : x=970.68..1024.44,
  y=368.84..422.48 points PDF. Cette enveloppe de symbole ne suffit pas
  à attribuer une profondeur ou des dimensions constructeur au bassin.
- Coupe B-B page 7 : zone plantée surélevée annotée +5.65 m, palier
  supérieur à la dalle d'étage, cote 0.90 m sous la plateforme ; cette
  coupe ne cote pas la profondeur du jacuzzi.
- Toiture principale : façades +8.10 m pour la dalle et +8.50 m pour
  l'acrotère, soit Z=7.90/8.30 par rapport au RDC +0.20 m. Ces surfaces
  sont déjà candidates. Les vides sur terrasse ne sont pas des dalles
  pleines à ajouter au niveau de toiture.
- Le jacuzzi et les plantations surélevées restent absents du candidat.
  Leur reconstruction et leur contrôle visuel restent nécessaires ;
  **READY_LOCAL est interdit**. Aucune profondeur, espèce botanique ou
  protection supplémentaire n'a été inventée.

## Validation limitée

Trois tests existants ciblés exécutés, trois réussis : découpes et provenance
B-4/B-5, escalier extérieur/intérieur, garde-corps et finitions. Le candidat
reste à 31 découpes, 204 murs source, 186 murs canoniques, 39 ouvertures.
Ces tests prouvent la conservation de l'état candidat, pas la résolution
des écarts décrits ci-dessus. Aucun nouveau contrôle navigateur n'a été
effectué dans cette revue. Verdict : **REWORK / PARTIEL**, aucun commit.
