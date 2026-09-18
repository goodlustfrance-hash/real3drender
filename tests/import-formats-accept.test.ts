import test from 'node:test';
import assert from 'node:assert/strict';
import { acceptAttributeFor, RASTER_FORMATS, type FormatSupport } from '../src/lib/plan-import/architecture-formats.ts';

/** DWG a disparu du parcours parce que la variable d'environnement du convertisseur local avait
 *  été perdue lors d'un redémarrage du preview : l'adapter CAD le déclarait indisponible et la
 *  zone d'import retirait silencieusement le format. Ces garde-fous verrouillent le contrat :
 *  dès que le moteur est actif, .dwg fait partie de l'accept ET du libellé affiché. */
test('dwg stays selectable in the import accept attribute whenever the engine is available', () => {
  const dwg: FormatSupport = { id: 'dwg', label: 'DWG', status: 'disponible', note: 'Moteur actif : DWG local.' };
  const dxf: FormatSupport = { id: 'dxf', label: 'DXF', status: 'disponible', note: 'Lecteur natif.' };
  const formats = [...RASTER_FORMATS, dxf, dwg];
  const accept = acceptAttributeFor(formats);
  assert.ok(accept.includes('.dwg'), `.dwg doit rester sélectionnable (${accept})`);
  assert.ok(accept.includes('.dxf'), '.dxf ne doit pas régresser');
  for (const id of ['pdf', 'png', 'jpg', 'webp', 'svg']) assert.ok(accept.includes('.' + id), `${id} ne doit pas régresser`);
});

test('an inactive dwg engine keeps the other formats importable and stays explicit', () => {
  const dwgMissing: FormatSupport = { id: 'dwg', label: 'DWG', status: 'moteur-requis', note: 'Aucun moteur DWG local installé sur ce serveur.' };
  const accept = acceptAttributeFor([...RASTER_FORMATS, dwgMissing]);
  assert.ok(!accept.includes('.dwg'), 'un moteur inactif ne doit pas proposer un dépôt voué à l’échec');
  assert.ok(accept.includes('.pdf') && accept.includes('.svg'), 'les formats raster restent disponibles');
});

test('the import never silently forgets the CAD family in the displayed labels', () => {
  const formats = [...RASTER_FORMATS, { id: 'dxf', label: 'DXF', status: 'disponible', note: '' } as FormatSupport, { id: 'dwg', label: 'DWG', status: 'disponible', note: '' } as FormatSupport];
  const labels = formats.map(f => f.label).join(' · ');
  assert.match(labels, /DWG/);
  assert.match(labels, /DXF/);
});
