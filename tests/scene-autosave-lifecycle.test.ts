import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

function harness() {
 const events=new Map<string,Function>();
 const timers=new Map<number,Function>();let serial=0,state='idle';
 const requests:Array<{resolve:(response:{ok:boolean})=>void;body:string}>=[];
 const cleanup:Function[]=[];
 const module={exports:{} as any};
 runInNewContext(ts.transpileModule(readFileSync(new URL('../src/components/projects/use-scene-edits-autosave.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{
  exports:module.exports,require:()=>({useState:()=>[state,(value:string)=>{state=value;}],useRef:(current:unknown)=>({current}),useCallback:(fn:Function)=>fn,useEffect:(fn:Function)=>{cleanup.push(fn());}}),
  setTimeout:(fn:Function)=>{timers.set(++serial,fn);return serial;},clearTimeout:(id:number)=>timers.delete(id),
  window:{addEventListener:(name:string,fn:Function)=>events.set(name,fn),removeEventListener:(name:string)=>events.delete(name)},
  document:{visibilityState:'hidden',addEventListener:(name:string,fn:Function)=>events.set(name,fn),removeEventListener:(name:string)=>events.delete(name)},
  fetch:(_url:string,options:{body:string})=>new Promise(resolve=>requests.push({resolve,body:options.body})),
 });
 const hook=module.exports.useSceneEditsAutosave('generic-project');
 return {hook,requests,events,cleanup,get state(){return state;},tick(){const batch=[...timers.values()];timers.clear();batch.forEach(fn=>fn());}};
}
const settle=()=>new Promise(resolve=>setImmediate(resolve));
test('failed save retries latest edits and removes reload warning only after acknowledgement',async()=>{
 const h=harness();h.hook.notify({version:1});h.tick();h.requests[0].resolve({ok:false});await settle();assert.equal(h.state,'failed');
 let protectedReload=false;h.events.get('beforeunload')!({preventDefault(){protectedReload=true;}});assert.equal(protectedReload,true);assert.equal(h.requests.length,2);
 h.requests[1].resolve({ok:true});await settle();assert.equal(h.state,'saved');protectedReload=false;
 h.events.get('beforeunload')!({preventDefault(){protectedReload=true;}});assert.equal(protectedReload,false);
});
test('edits arriving during save are serialized and navigation flushes pending debounce',async()=>{
 const h=harness();h.hook.notify({version:1});h.tick();h.hook.notify({version:2});h.tick();assert.equal(h.requests.length,1);
 h.requests[0].resolve({ok:true});await settle();assert.equal(h.requests.length,2);assert.equal(JSON.parse(h.requests[1].body).edits.version,2);
 h.requests[1].resolve({ok:true});await settle();h.hook.notify({version:3});h.cleanup.forEach(fn=>fn());assert.equal(h.requests.length,3);assert.equal(JSON.parse(h.requests[2].body).edits.version,3);
 h.requests[2].resolve({ok:true});await settle();assert.equal(h.state,'saved');
});
