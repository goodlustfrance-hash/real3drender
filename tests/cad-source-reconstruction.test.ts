import assert from 'node:assert/strict';
import test from 'node:test';
import { createCanonicalDocument, type CADLine, type CanonicalCADDocument } from '../src/lib/cad/canonical-cad.ts';
import { extractCadWalls } from '../src/lib/cad/cad-walls.ts';
import { layerFilterOf } from '../src/lib/cad/cad-layers.ts';
import { cadDoorSymbols } from '../src/lib/cad/cad-opening-symbols.ts';
import { cadPerimeter } from '../src/lib/cad/cad-perimeter.ts';
import { readDxfDocument } from '../src/lib/cad/adapters/dxf-native.ts';
import type { Wall } from '../src/types/index.ts';
import { normalizeProjectPlan } from '../src/lib/plan-analysis.ts';
import { reconstructBuilding } from '../src/lib/building/reconstruct.ts';
import { withReliability } from '../src/lib/projects/plan-plausibility.ts';
const line = (id: string, ax: number, ay: number, bx: number, by: number, layer = '0'): CADLine => ({ id, layer, start: { x: ax, y: ay }, end: { x: bx, y: by } });
const band = (id: string, a: number, b: number) => [line(id+'a', a, -.1, b, -.1), line(id+'b', a, .1, b, .1)];
const read = (doc: CanonicalCADDocument) => extractCadWalls(doc, layerFilterOf(doc));
const docOf = (lines: CADLine[]) => createCanonicalDocument({ units: 'm', sourceFormat: 'dxf', producedBy: 'test', lines });
const wall = (id: string, ax: number, ay: number, bx: number, by: number): Wall => ({ id, start: { x: ax, y: ay }, end: { x: bx, y: by }, thickness: .2, thicknessStatus: 'known', height: 2.5, baseElevationZ: 0, confidence: 1 });
const rectangle = () => [wall('a',0,0,8,0),wall('b',8,0,8,6),wall('c',8,6,0,6),wall('d',0,6,0,0)];
for (const angle of [0, .37, 1.1]) test(`périmètre fermé fragmenté, orientation ${angle}`, () => {
 const walls = rectangle().flatMap(w => {const mid={x:(w.start.x+w.end.x)/2,y:(w.start.y+w.end.y)/2};return [{...w,id:w.id+'1',end:mid},{...w,id:w.id+'2',start:mid}]}).map(w => {const turn=(p:{x:number;y:number})=>({x:p.x*Math.cos(angle)-p.y*Math.sin(angle),y:p.x*Math.sin(angle)+p.y*Math.cos(angle)});return {...w,start:turn(w.start),end:turn(w.end)}});
 assert.equal(cadPerimeter(walls).status,'resolved');
});
test('périmètre réellement ouvert et petite pièce adossée : réserve maintenue', () => {
 assert.equal(cadPerimeter(rectangle().slice(1)).status,'needs_confirmation');
 const open=rectangle().slice(1);open.push(wall('e',0,2,2,2),wall('f',2,2,2,4),wall('g',2,4,0,4));
 assert.equal(cadPerimeter(open).status,'needs_confirmation');
});
test('deux faces forment un seul support, avec rupture conservée', () => {
 const result=read(docOf([...band('a',0,2),...band('b',3,6)]));
 assert.equal(result.walls.length,1);assert.equal(result.walls[0].thickness,.2);
 assert.equal(result.openings.length,1);assert.equal(result.openings[0].kind,'opening');assert.equal(result.openings[0].width,1);
});
test('battant et arc sur un calque neutre : porte et support', () => {
 const doc=docOf([...band('a',0,2),...band('b',3,6),line('leaf',2,0,2,1)]);
 doc.arcs=[{id:'arc',layer:'0',center:{x:2,y:0},radius:1,startAngle:0,endAngle:90}];
 assert.equal(cadDoorSymbols(doc,1).length,1);
 const result=read(doc);assert.equal(result.walls.length,1);assert.equal(result.openings[0].kind,'door');assert.equal(result.openings[0].width,1);
});
test('vitrage dans une rupture sans nom de bloc ou calque', () => {
 const doc=docOf([...band('a',0,2),...band('b',4,6),line('g1',2,-.03,4,-.03),line('g2',2,.03,4,.03)]);
 const result=read(doc);assert.ok(result.openings.some(o=>o.kind==='window'&&Math.abs(o.width-2)<.01));
});
test('échelle inférée transmise à l’appariement', () => {
 const d=docOf([...band('a',0,6),line('c',0,0,0,5),line('d',6,0,6,5)]);
 d.units='unknown'; d.lines=d.lines.map(l=>({...l,start:{x:l.start.x*1000,y:l.start.y*1000},end:{x:l.end.x*1000,y:l.end.y*1000}}));
 d.texts=[0,1,2].map(i=>({id:'t'+i,layer:'TEXT',position:{x:i,y:0},value:'note',height:300}));
 const result=extractCadWalls(d,layerFilterOf(d),.001);assert.equal(result.walls[0].thickness,200);
});
const entity=(type:string,...pairs:Array<string|number>)=>[0,type,...pairs];
const block=(name:string,contents:Array<string|number>)=>[...entity('BLOCK',8,'0',2,name,70,0,10,0,20,0,30,0,3,name,1,''),...contents,...entity('ENDBLK',8,'0')];
test('porte dans bloc imbriqué tourné, miroir et instances : aucune définition dupliquée', () => {
 const leaf=[...entity('LINE',8,'0',10,0,20,0,11,0,21,1),...entity('ARC',8,'0',10,0,20,0,40,1,50,0,51,90)];
 const child=entity('INSERT',8,'0',2,'A',10,0,20,0);
 const text=[0,'SECTION',2,'HEADER',9,'$INSUNITS',70,6,0,'ENDSEC',0,'SECTION',2,'BLOCKS',...block('A',leaf),...block('B',child),0,'ENDSEC',0,'SECTION',2,'ENTITIES',...entity('INSERT',8,'0',2,'B',10,10,20,5,50,90,41,-1,42,1),...entity('INSERT',8,'0',2,'B',10,20,20,5,50,30),0,'ENDSEC',0,'EOF'].join('\n');
 const doc=readDxfDocument(text,'blocks.dxf');assert.equal(doc.lines.length,2);assert.equal(doc.polylines.length,2);
 const symbols=cadDoorSymbols(doc,1);assert.equal(symbols.length,2);assert.ok(Math.abs(symbols[0].hinge.x-10)<1e-8);assert.ok(Math.abs(symbols[0].closed.y-4)<1e-8);
});
test('un SOLID de bloc est conservé séparément des traits de régions', () => {
 const solid=entity('SOLID',8,'0',10,0,20,0,11,1,21,0,12,0,22,1,13,1,23,1);
 const text=[0,'SECTION',2,'BLOCKS',...block('X',solid),0,'ENDSEC',0,'SECTION',2,'ENTITIES',...entity('INSERT',8,'0',2,'X',10,10,20,5,41,.4,42,.3,50,90),0,'ENDSEC',0,'EOF'].join('\n');
 const d=readDxfDocument(text,'fill.dxf');assert.equal(d.polylines.length,0);assert.equal(d.fills?.length,1);assert.ok(Math.abs(d.fills![0].points[2].x-9.7)<1e-8);assert.ok(Math.abs(d.fills![0].points[2].y-5.4)<1e-8);
});
test('cote, mobilier, annotation et hatch ne deviennent pas des ouvertures', () => {
 const d=docOf([...band('a',0,6)]);
 for(const layer of ['DIMENSION','FURNITURE','HATCH','TEXT'])d.lines.push(line(layer,2,-1,2,1,layer));
 assert.equal(read(d).openings.length,0);
});

test('une grande interruption reste un candidat sans type inventé', () => {
 const result=read(docOf([...band('a',0,2),...band('b',7,10)]));
 assert.equal(result.walls.length,1);assert.equal(result.openings.length,1);assert.equal(result.openings[0].kind,'opening');assert.equal(result.openings[0].width,5);
});
test('double porte : une ouverture mesurée pour deux battants opposés', () => {
 const d=docOf([...band('a',0,2),...band('b',4,7),line('l1',2,0,2,1),line('l2',4,0,4,1)]);
 d.arcs=[{id:'a1',layer:'0',center:{x:2,y:0},radius:1,startAngle:0,endAngle:90},{id:'a2',layer:'0',center:{x:4,y:0},radius:1,startAngle:90,endAngle:180}];
 const r=read(d);assert.equal(r.openings.length,1);assert.equal(r.openings[0].kind,'door');assert.equal(r.openings[0].width,2);
});
test('porte et vitrage voisins : la porte ne prend pas la largeur totale du vide', () => {
 const d=docOf([...band('a',0,2),...band('b',4,7),line('leaf',2,0,2,.8),line('glass1',2.8,-.03,4,-.03),line('glass2',2.8,.03,4,.03)]);
 d.arcs=[{id:'swing',layer:'0',center:{x:2,y:0},radius:.8,startAngle:0,endAngle:90}];
 const r=read(d);const door=r.openings.find(o=>o.kind==='door');const window=r.openings.find(o=>o.kind==='window');assert.ok(door&&window);assert.ok(Math.abs(door.width-.8)<1e-8);assert.ok(Math.abs(window.width-1.2)<1e-8);assert.equal(r.walls.length,1);
});
test('fenêtre sur mur oblique et doublon de trait : même support, même largeur', () => {
 const d=docOf([...band('a',0,2),...band('b',4,7),line('g1',2,-.03,4,-.03),line('g2',2,.03,4,.03),line('copy',2,.03,4,.03)]);
 const angle=.63,turn=(p:{x:number;y:number})=>({x:10+p.x*Math.cos(angle)-p.y*Math.sin(angle),y:10+p.x*Math.sin(angle)+p.y*Math.cos(angle)});
 d.lines=d.lines.map(l=>({...l,start:turn(l.start),end:turn(l.end)}));
 const r=read(d);assert.equal(r.walls.length,1);assert.equal(r.openings.filter(o=>o.kind==='window').length,1);assert.ok(Math.abs(r.openings[0].width-2)<1e-8);
});
test('HATCH non pris en charge : preuve conservée, aucune extrusion', () => {
 const d=readDxfDocument([0,'SECTION',2,'ENTITIES',...entity('HATCH',5,'AB',8,'0',10,0,20,0,70,1,91,0),0,'ENDSEC',0,'EOF'].join('\n'),'unsupported.dxf');
 assert.equal(d.lines.length+d.polylines.length,0);assert.ok(d.warnings.some(w=>w.includes('needs_confirmation')&&w.includes('HATCH=1')));
});

test('fenêtres répétées en bloc avec échelle non uniforme : deux instances, deux baies', () => {
 const strokes=[-.1,-.03,.03,.1].flatMap(y=>entity('LINE',8,'0',10,0,20,y,11,1,21,y));
 const text=[0,'SECTION',2,'HEADER',9,'$INSUNITS',70,6,0,'ENDSEC',0,'SECTION',2,'BLOCKS',...block('PROFILE',strokes),0,'ENDSEC',0,'SECTION',2,'ENTITIES',...entity('INSERT',8,'0',2,'PROFILE',10,2,20,0,41,2,42,1),...entity('INSERT',8,'0',2,'PROFILE',10,8,20,0,41,2,42,1),0,'ENDSEC',0,'EOF'].join('\n');
 const d=readDxfDocument(text,'instances.dxf');assert.equal(d.lines.length,8);
 d.lines.push(...band('a',0,2),...band('b',4,8),...band('c',10,12));
 const r=read(d);assert.equal(r.walls.length,1);assert.equal(r.openings.length,2);assert.ok(r.openings.every(o=>o.kind==='window'&&Math.abs(o.width-2)<1e-8));
});
test('bloc avec point de base non nul : la charnière reste au point d’insertion', () => {
 const contents=[...entity('LINE',8,'0',10,5,20,7,11,5,21,8),...entity('ARC',8,'0',10,5,20,7,40,1,50,0,51,90)];
 const definition=[...entity('BLOCK',8,'0',2,'OFFSET',70,0,10,5,20,7,30,0,3,'OFFSET',1,''),...contents,...entity('ENDBLK',8,'0')];
 const text=[0,'SECTION',2,'BLOCKS',...definition,0,'ENDSEC',0,'SECTION',2,'ENTITIES',...entity('INSERT',8,'0',2,'OFFSET',10,20,20,30,50,90),0,'ENDSEC',0,'EOF'].join('\n');
 const d=readDxfDocument(text,'offset.dxf'),symbols=cadDoorSymbols(d,1);assert.equal(symbols.length,1);assert.ok(Math.abs(symbols[0].hinge.x-20)<1e-8);assert.ok(Math.abs(symbols[0].hinge.y-30)<1e-8);
});

test('fragments jointifs sous le seuil individuel : face complète conservée', () => {
 const d=docOf([line('a',0,-.1,.4,-.1),...Array.from({length:8},(_,i)=>line('b'+i,i*.05,.1,(i+1)*.05,.1))]);
 const r=read(d);assert.equal(r.walls.length,1);assert.ok(Math.abs(r.walls[0].thickness-.2)<1e-8);assert.ok(Math.abs(r.walls[0].end.x-r.walls[0].start.x-.4)<1e-8);
});
test('deux retours courts ne créent pas un mur épais à travers la pièce', () => {
 const d=docOf([line('a',0,-.3,.2,-.3),line('b',0,.3,.2,.3),line('c',5,-.3,5.2,-.3),line('d',5,.3,5.2,.3)]);
 const r=read(d);assert.equal(r.openings.length,0);assert.ok(r.walls.every(w=>Math.hypot(w.end.x-w.start.x,w.end.y-w.start.y)<1));assert.ok(r.unresolvedGeometry.some(g=>g.reason.includes('retours courts')));
 d.lines=d.lines.map(l=>({...l,layer:'WALL'}));d.lines.push(line('detail',.2,0,5,0,'DETAIL'));
 assert.equal(read(d).openings.length,0,'un seul trait de détail ne prouve pas un vitrage');
});
test('quatre profils parallèles forment une seule fenêtre adjacente au mur', () => {
 const d=docOf([...band('a',0,2).map(l=>({...l,layer:'WALL'})),...[-.1,-.033,.033,.1].map((y,i)=>line('g'+i,2,y,4,y,'WINDOW'))]);
 const r=read(d);assert.equal(r.walls.length,1);assert.equal(r.openings.length,1);assert.equal(r.openings[0].kind,'window');assert.ok(Math.abs(r.walls[0].thickness-.2)<1e-8);assert.ok(Math.abs(r.openings[0].width-2)<1e-8);assert.equal(new Set(r.openings.map(o=>o.id)).size,r.openings.length);
});

test('réserve CAD périmètre recalculée après raccordement, niveau par niveau', () => {
 const walls=rectangle().map(w=>({...w,provenance:{source:'imported',provider:'cad-walls'}}));
 const p=normalizeProjectPlan({unit:'m',walls,rooms:[],doors:[],windows:[],openings:[],stairs:[],detectedElements:[],confidence:.8});assert.ok(p);
 p.reliability=withReliability(p,[{code:'NO_PERIMETER_WALL',severity:'blocking',levelId:p.levels[0].id,message:'ancien diagnostic',measured:'supports avant raccordement'}]).reliability;
 const closed=reconstructBuilding(p);
 assert.equal(closed.reliability?.findings.some(f=>f.code==='NO_PERIMETER_WALL'),false);
 assert.ok(closed.reliability?.findings.some(f=>f.code==='NO_OPENING'));
 const opened=reconstructBuilding({...p,walls:p.walls.slice(1)});
 assert.ok(opened.reliability?.findings.some(f=>f.code==='NO_PERIMETER_WALL'));
});
