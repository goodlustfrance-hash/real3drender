// LE TEXTE D'UN DESSIN CAD, DÉBARRASSÉ DE SA MISE EN FORME. Module minuscule et sans dépendance : il
// est lu par la lecture des vues, du site, des toitures, et par la reconstruction des pièces.

/** Un texte CAD sans son formatage MTEXT (« {\\C30;\\LRDC} » est « RDC »).
 *
 *  UN CODE DE MISE EN FORME NE COUPE PAS UN MOT. Un export ArchiCAD répète sa police au milieu des
 *  mots et des nombres (« C\\fTrebuchet MS|b1;UISINE », « H 3\\f…;,\\f…;20 ») : remplacés par une
 *  espace, ces codes donnaient « C UISINE », « H 3 , 20 », « Alg 1 1 0 » — une cuisine sans nom et
 *  des cotes illisibles. Seuls le saut de paragraphe et l'espace insécable séparent deux mots. */
export function plainCadText(value: string): string {
  return value
    // Bascules de soulignement, surlignement et barré : des codes SANS point-virgule, collés au mot
    // qu'ils décorent (« \\LRDC » est « RDC » souligné). Retirés d'abord — laissés, ils collaient un
    // « L » au titre et « RDC » n'était plus reconnu comme un niveau.
    .replace(/\\[LlOoKk]/g, "")
    // Saut de paragraphe, espace insécable, saut de ligne d'un texte simple : de vraies séparations.
    .replace(/\\P|\\~|\^J/g, " ")
    // Empilement (fraction « \\S1#2; ») : son contenu est du texte.
    .replace(/\\S([^;\\]*);/g, (_match, stacked: string) => stacked.replace(/[#^]/g, "/"))
    .replace(/\\[A-Za-z][^;\\]*;/g, "")
    .replace(/[{}]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
