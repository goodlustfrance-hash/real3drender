import { BoxGeometry, Color, Box3, Vector3 } from 'three';
import { mkdirSync, writeFileSync } from 'node:fs';
import { modules, parts } from './modules.mjs';
const root=new URL('../../public/models/kitchen-generic/',import.meta.url);mkdirSync(root,{recursive:true});
const geometry=new BoxGeometry(1,1,1);
const arrays=[geometry.attributes.position.array,geometry.attributes.normal.array,geometry.index.array];
const binary=Buffer.concat(arrays.map(a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength)));
for(const m of modules) {
 const components=parts(m),materials=[],meshes=[],nodes=[],bounds=new Box3();
 for(const p of components){
   const color=new Color(p.color);const material=materials.length;materials.push({name:p.color,pbrMetallicRoughness:{baseColorFactor:[color.r,color.g,color.b,1],metallicFactor:p.metal,roughnessFactor:p.metal?.28:.65}});
   const mesh=meshes.length;meshes.push({name:p.name,primitives:[{attributes:{POSITION:0,NORMAL:1},indices:2,material}]});
   nodes.push({name:p.name,mesh,translation:p.position,scale:p.size});
   bounds.expandByPoint(new Vector3(...p.position).add(new Vector3(...p.size).multiplyScalar(.5)));bounds.expandByPoint(new Vector3(...p.position).sub(new Vector3(...p.size).multiplyScalar(.5)));
 }
 const gltf={asset:{version:'2.0',generator:'Real3DRender — modules génériques paramétriques originaux'},scene:0,scenes:[{nodes:nodes.map((_,i)=>i)}],nodes,meshes,materials,buffers:[{byteLength:binary.length}],bufferViews:[{buffer:0,byteOffset:0,byteLength:arrays[0].byteLength,target:34962},{buffer:0,byteOffset:arrays[0].byteLength,byteLength:arrays[1].byteLength,target:34962},{buffer:0,byteOffset:arrays[0].byteLength+arrays[1].byteLength,byteLength:arrays[2].byteLength,target:34963}],accessors:[{bufferView:0,componentType:5126,count:24,type:'VEC3',min:[-.5,-.5,-.5],max:[.5,.5,.5]},{bufferView:1,componentType:5126,count:24,type:'VEC3'},{bufferView:2,componentType:5123,count:36,type:'SCALAR'}]};
 const json=Buffer.from(JSON.stringify(gltf)),pad=Buffer.alloc((4-json.length%4)%4,32),j=Buffer.concat([json,pad]);const header=Buffer.alloc(12);header.writeUInt32LE(0x46546c67);header.writeUInt32LE(2,4);header.writeUInt32LE(12+8+j.length+8+binary.length,8);const jh=Buffer.alloc(8),bh=Buffer.alloc(8);jh.writeUInt32LE(j.length);jh.writeUInt32LE(0x4e4f534a,4);bh.writeUInt32LE(binary.length);bh.writeUInt32LE(0x004e4942,4);
 writeFileSync(new URL(m.key+'.glb',root),Buffer.concat([header,jh,j,bh,binary]));
 // Orthographic thumbnail drawn from these exact box vertices, not a photo of another asset.
 const project=([x,y,z])=>[(x-z)*.866,(x+z)*.40-y];
 const faces=[];for(const p of components){const [x,y,z]=p.position,[w,h,d]=p.size.map(n=>n/2);for(const vs of [ [[x-w,y+h,z-d],[x+w,y+h,z-d],[x+w,y+h,z+d],[x-w,y+h,z+d]], [[x+w,y-h,z-d],[x+w,y-h,z+d],[x+w,y+h,z+d],[x+w,y+h,z-d]], [[x-w,y-h,z+d],[x+w,y-h,z+d],[x+w,y+h,z+d],[x-w,y+h,z+d]] ])faces.push({vs,color:p.color,depth:vs.reduce((a,v)=>a+v[0]+v[1]+v[2],0)/4});}
 const projected=faces.flatMap(f=>f.vs.map(project)),xs=projected.map(v=>v[0]),ys=projected.map(v=>v[1]),minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys),scale=Math.min(200/(maxX-minX),190/(maxY-minY));
 const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256"><rect width="256" height="256" rx="16" fill="#f1f0ea"/>${faces.sort((a,b)=>a.depth-b.depth).map(f=>`<polygon points="${f.vs.map(project).map(([x,y])=>`${128+(x-(minX+maxX)/2)*scale},${119+(y-(minY+maxY)/2)*scale}`).join(' ')}" fill="${f.color}" stroke="#566266" stroke-width=".6"/>`).join('')}<text x="128" y="242" text-anchor="middle" font-family="sans-serif" font-size="10" fill="#394950">Module générique · ${m.w*100} cm</text></svg>`;
 writeFileSync(new URL(m.key+'.svg',root),svg);
 m.dimensions={width:bounds.max.x-bounds.min.x,depth:bounds.max.z-bounds.min.z,height:bounds.max.y-bounds.min.y};
}
writeFileSync(new URL('modules.json',root),JSON.stringify(modules,null,2));
writeFileSync(new URL('LICENSE.txt',root),'Modules génériques originaux Real3DRender. Géométrie et vignettes générées par scripts/kitchen/build-modules.mjs. Aucun modèle propriétaire ni acquisition externe. Unités : mètres. Évier et appareil : représentations simplifiées.\n');
console.log(`${modules.length} GLB et vignettes géométriques créés localement.`);
const refs=modules.map(m=>({id:`asset-kitchen-${m.key}`,name:`${m.name} — générique`,kind:'gltf',format:'glb',modelRef:`/models/kitchen-generic/${m.key}.glb`,thumbnailRef:`/models/kitchen-generic/${m.key}.svg`,category:'Cuisine',nominalDimensions:m.dimensions,...(m.kind==='upper'?{mount:'wall',mountHeight:1.45}:{}),manufacturer:'Real3DRender · module paramétrique générique',metadata:{unit:'m',origine:'generic-parametric-local',kitchenKind:m.kind,carcassWidth:m.w,carcassDepth:m.d,counterHeight:['base','corner','sink','oven'].includes(m.kind)?.9:0,fixedDimensions:!!m.fixed,defaultElevation:m.kind==='upper'?1.45:0},variants:['oven','worktop'].includes(m.kind)?[]:[{id:'sage',name:'Sauge et bois',baseColor:'#c8d0c5'},{id:'blue',name:'Bleu nuit et bois',baseColor:'#334b61'},{id:'cream',name:'Crème et bois',baseColor:'#eee5d4'}]}));
writeFileSync(new URL('../../src/lib/3d/kitchen-catalog.ts',import.meta.url),'// Generated by scripts/kitchen/build-modules.mjs from original parametric geometry.\nimport type { FurnitureAssetRef } from "./types";\nexport const kitchenCatalog: FurnitureAssetRef[] = '+JSON.stringify(refs,null,2)+';\n');
