// Separate process: Next can respond and restart while a bounded render completes.
import {spawn} from 'node:child_process';
import {readFile,writeFile,rename,rm,stat} from 'node:fs/promises';
import {join,dirname} from 'node:path';
import {homedir} from 'node:os';
import {fileURLToPath} from 'node:url';
const [job,lock,token]=process.argv.slice(2),runtime=join(homedir(),'.local/opt');
let state=JSON.parse(await readFile(join(job,'status.json'),'utf8'));
const update=async patch=>{state={...state,...patch,updatedAt:new Date().toISOString()};await writeFile(join(job,'status.tmp.json'),JSON.stringify(state));await rename(join(job,'status.tmp.json'),join(job,'status.json'));};
let child,timer,interval,buffer='',sample=0,cancelled=false,timedOut=false;
try {
 await update({status:'running',phase:'Préparation de la scène sur le serveur',workerPid:process.pid});
 // OIDN maps ~4.7 GiB of virtual address space for a 2048px image, while its
 // measured resident peak is ~2.8 GiB. Cap virtual space without breaking denoising.
 child=spawn('/usr/bin/nice',['-n','15','/usr/bin/timeout','--signal=TERM','--kill-after=2s','600s','/usr/bin/prlimit','--as=5368709120','--cpu=600','--nofile=256','--',join(runtime,'blender-4.5.15-linux-x64/blender'),'-b','-t','1','--disable-autoexec','--python-exit-code','1','--python',join(dirname(fileURLToPath(import.meta.url)),'physical-render.py'),'--',job],{
   cwd:job,env:{PATH:'/usr/bin:/bin',HOME:homedir(),LANG:'C.UTF-8',LD_LIBRARY_PATH:join(runtime,'blender-runtime/usr/lib/x86_64-linux-gnu'),OMP_NUM_THREADS:'1',OPENBLAS_NUM_THREADS:'1',MALLOC_ARENA_MAX:'2'},stdio:['ignore','pipe','pipe']});
 const stop=()=>{child.kill('SIGTERM');setTimeout(()=>child.kill('SIGKILL'),2000).unref();};
 const output=chunk=>{buffer=(buffer+chunk.toString()).slice(-12000);const matches=[...buffer.matchAll(/Sample (\d+)\/96/g)];if(matches.length)sample=Math.min(99,Math.round(Number(matches.at(-1)[1])/96*100));};
 child.stdout.on('data',output);child.stderr.on('data',output);
 let updating=false;
 interval=setInterval(async()=>{if(updating)return;updating=true;try{if(await stat(join(job,'cancel')).then(()=>true,()=>false)){cancelled=true;stop();}else await update({progress:sample,phase:sample>0?'Lumière, reflets et ombres en cours de calcul':'Préparation des matériaux et de la lumière'});}finally{updating=false;}},2000);
 timer=setTimeout(()=>{timedOut=true;stop();},600000);
 const code=await new Promise((resolve,reject)=>{child.on('error',reject);child.on('exit',resolve);});
 clearInterval(interval);clearTimeout(timer);while(updating)await new Promise(r=>setTimeout(r,10));
 if(cancelled)await update({status:'cancelled',phase:'Calcul annulé. Aucun crédit IA débité.'});
 else if(code!==0)throw Error(timedOut?'Le calcul a atteint la limite de 10 minutes. Essayez la définition 1 600 px.':'Le serveur n’a pas pu terminer cette scène dans son budget de calcul.');
 else {const proof=JSON.parse(await readFile(join(job,'proof.json'),'utf8'));await update({status:'done',phase:'Votre image est prête',progress:100,...proof});}
} catch(error) {
 await writeFile(join(job,'diagnostic.log'),buffer.slice(-12000));
 await update({status:'failed',phase:error.message || 'Le calcul a échoué. Aucun crédit IA débité.'});
} finally {
 clearInterval(interval);clearTimeout(timer);
 // Only release our own lock, including across application deployments.
 try{if(JSON.parse(await readFile(join(lock,'owner.json'),'utf8')).token===token)await rm(lock,{recursive:true,force:true});}catch{}
 // Keep the image and proof; source uploads are transient, never a new project model.
 await Promise.all(['scene.glb','sky.hdr','result.tmp.png'].map(file=>rm(join(job,file),{force:true})));
}
