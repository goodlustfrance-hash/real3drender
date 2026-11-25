/** A consistent public filename, also safe to use in Content-Disposition headers. */
export function downloadFilename(name: string): string {
  const safe = name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 180) || 'export';
  if (/real3drender/i.test(safe)) return safe;
  const dot = safe.lastIndexOf('.');
  const stem = dot > 0 ? safe.slice(0, dot) : safe;
  const extension = dot > 0 ? safe.slice(dot) : '';
  const [kind, ...rest] = stem.split('-');
  return [kind, 'real3drender', ...rest].filter(Boolean).join('-') + extension;
}
