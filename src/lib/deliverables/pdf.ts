import { PdfDocument, fitImage, wrapText, measureText, truncateToWidth, type PdfPage, type RGB, type EmbeddedImage } from '../dat/pdf-writer.ts';
import { TEMPLATES, issues, totals, money, type Brand, type Deliverable } from './model.ts';
const rgb = (hex: string): RGB => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255) as RGB;
const ink: RGB = [0.13, 0.17, 0.18], muted: RGB = [0.36, 0.39, 0.39], paper: RGB = [0.97, 0.96, 0.94], white: RGB = [1, 1, 1];
const contrastInk = (color: RGB): RGB => color.reduce((s, c, i) => s + c * [0.299, 0.587, 0.114][i], 0) > 0.58 ? ink : white;
export function professionalPdf(d: Deliverable, b: Brand, assets: { logo?: Buffer | null; before?: Buffer | null; after?: Buffer | null } = {}) {
  const pdf = new PdfDocument({ title: `${d.title} — ${d.subtitle}`, author: b.name || 'Real3DRender' });
  const primary = rgb(b.primary), accent = rgb(b.accent), onPrimary = contrastInk(primary);
  const primaryText = contrastInk(primary) === ink ? ink : primary;
  const logo = assets.logo ? pdf.embedJpeg(assets.logo) : null, before = assets.before ? pdf.embedJpeg(assets.before) : null, after = assets.after ? pdf.embedJpeg(assets.after) : null;
  const incomplete = issues(d, b).length > 0;
  const pages: PdfPage[] = [];
  const add = () => { const p = pdf.addPage('A4', 'portrait'); pages.push(p); p.rect(0, 0, p.width, p.height, { fill: white }); p.rect(0, 0, p.width, 5, { fill: accent }); return p; };
  const img = (p: PdfPage, image: EmbeddedImage, x: number, y: number, width: number, height: number) => { const frame = fitImage(image, { x, y, width, height }); p.image(image, frame.x, frame.y, frame.width, frame.height); };
  const heading = (p: PdfPage, text: string) => { p.text(42, 43, truncateToWidth(b.name || 'Votre présentation', 390, 10, 'bold'), { size: 10, weight: 'bold', color: primaryText }); p.text(42, 84, text, { size: 22, color: ink }); p.line(42, 104, 553, 104, { color: accent, width: 2 }); };
  let p = add();
  const titleSize = d.title.length > 60 ? 23 : 29;
  const titleHeight = wrapText(d.title, 505, titleSize, 'bold').length * (titleSize + 5);
  const slogan = b.slogan ?? TEMPLATES[d.mode].subtitle;
  const titleY = Math.max(168, 124 + Math.max(0, wrapText(slogan, 505, 10).length - 1) * 14 + 36);
  const subtitleY = titleY + titleHeight + 12;
  const headerBottom = Math.max(290, subtitleY + wrapText(d.subtitle, 505, 12).length * 16 + 20);
  const imageTop = headerBottom + 20, imageHeight = 590 - imageTop;
  p.rect(0, 5, p.width, headerBottom - 5, { fill: primary });
  if (logo) { p.rect(42, 32, 112, 58, { fill: white }); img(p, logo, 48, 38, 100, 46); }
  p.text(logo ? 174 : 42, 58, truncateToWidth(b.name || 'Votre identité', logo ? 370 : 500, 13, 'bold'), { size: 13, weight: 'bold', color: onPrimary });
  if (slogan) p.paragraph(42, 124, slogan, { maxWidth: 505, size: 10, lineHeight: 14, color: onPrimary });
  p.paragraph(42, titleY, d.title, { maxWidth: 505, size: titleSize, lineHeight: titleSize + 5, weight: 'bold', color: onPrimary });
  p.paragraph(42, subtitleY, d.subtitle, { maxWidth: 505, size: 12, lineHeight: 16, color: onPrimary });
  if (after || before) { p.rect(42, imageTop, 511, imageHeight, { fill: paper }); img(p, (after || before)!, 42, imageTop, 511, imageHeight); }
  else { p.rect(42, imageTop, 511, imageHeight, { fill: paper }); p.rect(70, imageTop + 35, 5, Math.min(130, imageHeight - 70), { fill: accent }); p.paragraph(96, imageTop + 80, slogan || d.title, { maxWidth: 410, size: 28, lineHeight: 36, color: primaryText }); }
  p.text(42, 625, 'PRÉPARÉ POUR', { size: 8, weight: 'bold', color: muted, letterSpacing: 1 });
  p.paragraph(42, 649, d.client || 'Destinataire à compléter', { maxWidth: 325, size: 18, lineHeight: 23, color: ink });
  p.text(553, 625, d.date ? d.date.split('-').reverse().join('/') : '', { size: 10, color: muted, align: 'right' });
  p.text(553, 646, truncateToWidth(d.reference, 150, 10), { size: 10, color: muted, align: 'right' });
  if (incomplete) p.text(42, 742, 'BROUILLON — informations à compléter avant envoi', { size: 10, weight: 'bold', color: ink });
  if (before || after) {
    p = add(); heading(p, before && after ? 'Avant / Après' : 'Votre projet en images');
    let y = 135;
    for (const [image, label] of [[before, 'AVANT · L’ESPACE EXISTANT'], [after, 'APRÈS · LA PROPOSITION']] as const) {
      if (!image) continue;
      p.text(42, y, label, { size: 9, weight: 'bold', color: primaryText, letterSpacing: 0.6 });
      p.rect(42, y + 14, 511, before && after ? 253 : 540, { fill: paper });
      img(p, image, 42, y + 14, 511, before && after ? 253 : 540);
      y += 301;
    }
    p.paragraph(42, 759, 'Mise en situation visuelle. Les dimensions, finitions et disponibilités des produits sont à confirmer avec votre interlocuteur.', { maxWidth: 500, size: 8, color: muted });
  }
  let y = 0;
  const next = (title: string) => { p = add(); heading(p, title); y = 137; };
  const flow = (text: string, size = 10, weight: 'regular' | 'bold' = 'regular') => {
    for (const line of wrapText(text, 505, size, weight)) { if (y > 749) next('Votre proposition · suite'); p.text(42, y, line, { size, weight, color: ink }); y += size * 1.55; } y += 14;
  };
  if (d.overview || d.clientAddress || d.clientEmail || d.clientPhone) next(TEMPLATES[d.mode].section);
  if (d.overview) flow(d.overview, 11);
  if (d.clientAddress || d.clientEmail || d.clientPhone) { flow('Destinataire', 10, 'bold'); flow([d.client, d.clientAddress, d.clientEmail, d.clientPhone].filter(Boolean).join('\n')); }
  if (d.lines.length) {
    next(d.mode === 'seller' ? 'Votre sélection de mobilier' : 'Prestations & sélection');
    const tableHead = () => { p.rect(42, y - 13, 511, 28, { fill: primary }); p.text(53, y + 4, 'DÉSIGNATION', { size: 8, weight: 'bold', color: onPrimary }); p.text(365, y + 4, 'QTÉ', { size: 8, color: onPrimary, align: 'right' }); p.text(451, y + 4, `P.U. ${d.priceBasis === 'unspecified' ? '' : d.priceBasis}`, { size: 8, color: onPrimary, align: 'right' }); p.text(542, y + 4, 'TOTAL', { size: 8, color: onPrimary, align: 'right' }); y += 40; };
    tableHead();
    for (const line of d.lines) {
      const names = wrapText(line.name || 'Désignation à compléter', 260, 10, 'bold'), details = wrapText(line.detail, 260, 9);
      const height = Math.max(48, names.length * 14 + details.length * 13 + 22);
      if (y + height > 750) { next('Votre sélection · suite'); tableHead(); }
      let ly = y;
      for (const n of names) { p.text(53, ly, n, { size: 10, weight: 'bold', color: ink }); ly += 14; }
      for (const detail of details) { p.text(53, ly, detail, { size: 9, color: muted }); ly += 13; }
      p.text(365, y, String(line.quantity), { size: 9, align: 'right', color: ink });
      const unitText = line.unitPrice === null ? 'À compléter' : money(Math.round(line.unitPrice * 100), d.currency);
      p.text(451, y, unitText, { size: Math.min(8, 8 * 78 / Math.max(1, measureText(unitText, 8))), align: 'right', color: ink });
      const lineText = line.unitPrice === null ? '—' : money(Math.round(Math.round(line.unitPrice * 100) * line.quantity), d.currency);
      p.text(542, y, lineText, { size: Math.min(8, 8 * 82 / Math.max(1, measureText(lineText, 8, 'bold'))), weight: 'bold', align: 'right', color: ink });
      y += height; p.line(42, y - 15, 553, y - 15, { color: [0.86, 0.86, 0.84] });
    }
    const t = totals(d);
    if (y > 575) next('Récapitulatif');
    if (t.complete) {
      const priceLabel = d.priceBasis === 'unspecified' ? '(base à préciser)' : d.priceBasis;
      const summary = (label: string, cents: number) => { p.text(285, y, label, { size: 10, color: ink }); p.text(542, y, money(cents, d.currency), { size: 11, align: 'right', color: ink }); y += 26; };
      summary(`Sous-total ${priceLabel}`, t.subtotal);
      if (d.discount) summary(`Remise (${d.discount} %)`, -t.discount);
      if (t.tax !== null) summary(`TVA (${d.taxRate} %)`, t.tax);
      p.rect(275, y - 8, 278, 48, { fill: primary }); p.text(290, y + 20, `TOTAL ${t.tax !== null || d.priceBasis === 'TTC' ? 'TTC' : priceLabel}`, { size: 11, weight: 'bold', color: onPrimary }); p.text(540, y + 20, money(t.total, d.currency), { size: 17, weight: 'bold', align: 'right', color: onPrimary }); y += 72;
      if (d.priceBasis === 'TTC' && d.taxRate !== null) { const included = t.net - Math.round(t.net / (1 + d.taxRate / 100)); summary(`Dont TVA (${d.taxRate} %)`, included); }
    } else flow('Montant final à compléter : des prix manquent dans la sélection.', 11, 'bold');
    if (d.validUntil) flow(`Offre valable jusqu’au ${d.validUntil.split('-').reverse().join('/')}.`);
  }
  const bankDetails = b.showBankDetails ? [['Titulaire du compte', b.bankHolder], ['Banque', b.bankName], ['IBAN', b.bankIban], ['N° de compte / RIB', b.bankAccount], ['BIC / SWIFT', b.bankBic]].filter(([, value]) => value) : [];
  if (d.terms || b.legalInfo || b.address || b.email || b.phone || b.website || bankDetails.length) {
    next('Modalités & coordonnées');
    if (d.terms) flow(d.terms);
    flow(b.name || 'Votre identité', 13, 'bold');
    flow([b.address, b.email, b.phone, b.website].filter(Boolean).join('\n'));
    if (bankDetails.length) {
      if (y > 580) next('Coordonnées bancaires');
      p.line(42, y, 553, y, { color: accent, width: 2 }); y += 28;
      flow('Coordonnées bancaires', 13, 'bold');
      for (const [label, value] of bankDetails) flow(`${label} : ${value}`, 10);
    }
    if (b.legalInfo) flow(b.legalInfo, 9);
  }
  pages.forEach((page, i) => { page.line(42, 794, 553, 794, { color: accent }); page.text(42, 813, truncateToWidth(`${b.name || 'Real3DRender'}${incomplete ? ' · BROUILLON' : ''}`, 405, 8), { size: 8, color: muted }); page.text(553, 813, `${String(i + 1).padStart(2, '0')} / ${String(pages.length).padStart(2, '0')}`, { size: 8, color: muted, align: 'right' }); });
  return { bytes: pdf.toBuffer(), pages: pages.length, incomplete };
}
