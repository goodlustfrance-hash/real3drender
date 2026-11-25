import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { buildPhotoEditsInstruction, effectiveDraftEdits, parsePhotoEdits, serializePhotoEdits, photoEditsTask, type PhotoEdit } from '../src/lib/photo-redesign/photo-edits.ts';
import { OpenRouterPhotoRedesignProvider } from '../src/lib/photo-redesign/photo-redesign-provider.ts';
import { createPhotoRedesignHandler } from '../src/lib/photo-redesign/photo-redesign-handler.ts';
import { createRateLimiter } from '../src/lib/ai-guard/rate-limiter.ts';
import { isValidPhotoRedesignInput } from '../src/lib/photo-redesign/photo-redesign-service.ts';
import type { PhotoRedesignProposal } from '../src/lib/projects/project-types.ts';
const zone = { x: .1, y: .2, width: .25, height: .3 };
const edits: PhotoEdit[] = [
  { id: 'sofa', action: 'change', zone, instruction: '', referenceIndex: 0 },
  { id: 'lamp', action: 'remove', zone: { x: .5, y: .15, width: .2, height: .2 }, instruction: 'La lampe uniquement' },
  { id: 'table', action: 'add', zone: { x: .55, y: .6, width: .25, height: .2 }, instruction: '', referenceIndex: 1 },
  { id: 'rug', action: 'material', zone: { x: .05, y: .75, width: .3, height: .15 }, instruction: 'Tapis bleu clair' },
];
const uri = async (color: string) => `data:image/png;base64,${(await sharp({ create: {width:160,height:120,channels:3,background:color} }).png().toBuffer()).toString('base64')}`;
test('actions mixtes : validation complète, sans produit manquant ni référence réaffectée silencieusement', () => {
  assert.deepEqual(parsePhotoEdits(edits,2), edits);
  assert.equal(photoEditsTask(edits,2),'photo-replace');
  assert.equal(isValidPhotoRedesignInput({ photo:'data:image/png;base64,AAAA',prompt:'',edits:[edits[1]] }),true);
  for(const invalid of [[],[...edits,...edits],edits.map((e,i)=>i===0?{...e,zone:null}:e),edits.map((e,i)=>i===0?{...e,referenceIndex:12}:e),edits.map((e,i)=>i===1?{...e,referenceIndex:0}:e),edits.map((e,i)=>i===3?{...e,instruction:''}:e),edits.map((e,i)=>i===0?{...e,action:'unknown'}:e),Array.from({length:13},(_,i)=>({...edits[1],id:String(i)}))]) assert.throws(()=>parsePhotoEdits(invalid,2));
  assert.throws(()=>parsePhotoEdits(edits.filter(e=>e.id!=='table'),2),/Affectez chaque produit/);
  assert.equal(isValidPhotoRedesignInput({photo:'data:image/png;base64,AAAA',prompt:'',edits:[edits[1]],zone}),false);
});
test('ajout de produits des deux bibliothèques, réaffectation et retrait sans zone perdue', () => {
  const references=[{key:'common:sofa'},{key:'user:table'}];
  const initial=effectiveDraftEdits([{...edits[1]}],references);
  assert.equal(initial.length,3);assert.equal(initial[1].referenceKey,'common:sofa');assert.equal(initial[2].referenceKey,'user:table');
  const changed=initial.map((e,i)=>({...e,zone:i===0?e.zone:zone}));
  assert.deepEqual(serializePhotoEdits(changed,references).map(e=>e.referenceIndex),[undefined,0,1]);
  const removed=effectiveDraftEdits(changed,references.slice(1));
  assert.equal(removed.length,2);assert.deepEqual(removed[0].zone,edits[1].zone);assert.equal(serializePhotoEdits(removed,references.slice(1))[1].referenceIndex,0);
});
test('la numérotation suit les vraies images produit, y compris silhouette et vue supplémentaire', () => {
  const products=[{ image:'sofa',glb:{ modelUrl:'/sofa.glb',rgb:'RGB',silhouette:'MASK',dimensions:{width:2,depth:1,height:1},camera:{azimuth:0,elevation:0,fov:40},renderMs:1 },name:'Canapé'}, {image:'table',views:['side'],name:'Table'}];
  const prompt=buildPhotoEditsInstruction(edits,products,'Lumière conservée',true);
  assert.match(prompt,/image 3 : Canapé/);assert.match(prompt,/image 5 : Table/);
  for(const token of ['RETOUCHE 1 — Remplacer','RETOUCHE 2 — Supprimer','RETOUCHE 3 — Ajouter','RETOUCHE 4 — Changer','UNE SEULE image finale'])assert.ok(prompt.includes(token));
});
test('trois meubles et leur masque sont transmis ensemble sans être tronqués à quatre images', async () => {
  const photo = await uri('blue'), generated = await uri('red');
  let calls = 0, imageCount = 0;
  const provider = new OpenRouterPhotoRedesignProvider('openrouter', async (_url, init) => {
    calls++;
    const body = JSON.parse(String(init?.body));
    imageCount = body.messages[0].content.filter((part: {type:string}) => part.type === 'image_url').length;
    return Response.json({choices:[{message:{images:[{image_url:{url:generated}}]}}]});
  }, {provider:'openrouter',model:'google/gemini-3.1-flash-image',apiKey:'fake-test-key',source:'platform'});
  const result = await provider.redesign({photo,prompt:'',products:[{image:photo},{image:photo},{image:photo}],edits:[edits[0],edits[2],{id:'chair',action:'add',zone:{x:.7,y:.2,width:.2,height:.2},instruction:'',referenceIndex:2}]});
  assert.equal(calls,1); assert.equal(imageCount,5); assert.equal(result.validationFailure,undefined);
});
test('remplacer + supprimer + ajouter + matière : un seul appel réel du client, un résultat et une facturation', async () => {
  const photo=await uri('blue'),generated=await uri('red'),product=await uri('green');
  let calls=0,reservations=0,commits=0,releases=0;let sent:Record<string,unknown>|undefined;const saved:PhotoRedesignProposal[]=[];
  const provider=new OpenRouterPhotoRedesignProvider('openrouter',(async(_url,init)=>{calls++;sent=JSON.parse(init!.body as string);return Response.json({choices:[{message:{images:[{image_url:{url:generated}}]}}]});}) as typeof fetch,{provider:'openrouter',model:'google/gemini-3.1-flash-image',apiKey:'fake-test-key',source:'platform'});
  const handler=createPhotoRedesignHandler({requireUser:async()=>({userId:'owner',email:'owner@example.test'}),rateLimit:createRateLimiter().rateLimit,consumeQuota:async()=>({allowed:true,used:1,limit:100,remaining:99,period:'2026-10'}),getStorageBytes:async()=>0,log:()=>{},providerFactory:()=>provider,
    resolveProducts:async(selections,user)=>{assert.equal(user,'owner');return selections.filter(s=>s.id!=='private-foreign').map(s=>({image:product,name:s.id,source:s.source,productId:s.id}));},
    projects:{getForUser:async()=>({sourceType:'photo'}),appendPhotoProposal:async(_id,_user,{proposal})=>{saved.push(proposal);return {photo,photoProposals:saved};}},
    credits:{reserve:async()=>{reservations++;return {status:'reserved',reservationId:'hold-test',credits:1,balance:99};},commit:async()=>{commits++;},release:async()=>{releases++;}},
  });
  const body={photo,prompt:'',edits,references:[{origin:'common',id:'sofa'},{origin:'user',id:'table'}],source:'credits',provider:'openrouter',model:provider.model};
  const request=(input:unknown)=>handler(new Request('http://test/api',{method:'POST',body:JSON.stringify(input)}),{params:Promise.resolve({id:'project'})});
  const result=await request(body);assert.equal(result.status,200,JSON.stringify(await result.clone().json()));
  assert.equal(calls,1);assert.equal(reservations,1);assert.equal(commits,1);assert.equal(releases,0);assert.equal(saved.length,1);assert.deepEqual(saved[0].edits,edits);
  assert.deepEqual(saved[0].products?.map(p=>p.source),['common','user']);
  const content=(sent!.messages as Array<{content:Array<{type:string;text?:string;image_url?:{url:string}}>}>)[0].content;
  const images=content.filter(c=>c.type==='image_url').map(c=>c.image_url!.url);assert.equal(images.length,4);assert.equal(images[0],photo);
  const mask=await sharp(Buffer.from(images[1].split(',')[1],'base64')).removeAlpha().raw().toBuffer();
  const at=(data:Buffer,x:number,y:number)=>[...data.subarray((y*160+x)*3,(y*160+x)*3+3)];
  assert.deepEqual(at(mask,32,40),[255,0,255]);assert.deepEqual(at(mask,95,28),[255,0,255]);
  assert.deepEqual(at(mask,110,85),[0,0,255],'Ajouter must never be in the erasure mask');
  assert.deepEqual(at(mask,30,100),[0,0,255],'changing a material must never erase the object');
  const pixels=await sharp(Buffer.from(saved[0].image.split(',')[1],'base64')).removeAlpha().raw().toBuffer();
  assert.deepEqual(at(pixels,0,0),[0,0,255]);for(const [x,y] of [[32,40],[95,28],[110,85],[30,100]])assert.deepEqual(at(pixels,x,y),[255,0,0]);
  const invalid=await request({...body,edits:edits.map((e,i)=>i===0?{...e,zone:null}:e)});assert.equal(invalid.status,400);
  const foreign=await request({...body,references:[{origin:'common',id:'sofa'},{origin:'user',id:'private-foreign'}]});assert.equal(foreign.status,400);
  assert.equal(calls,1);assert.equal(reservations,1,'invalid drafts never reserve credits');
});
