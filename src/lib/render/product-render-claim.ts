import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/** Durable, exclusive claim: retries (including personal keys) cannot silently pay twice. */
export function productRenderClaim(directory:string){return async(userId:string,requestId:string)=>{
  const scope=join(directory,createHash('sha256').update(userId).digest('hex'));
  await mkdir(scope,{recursive:true});
  const id=createHash('sha256').update(requestId).digest('hex');
  try{await writeFile(join(scope,`${id}.json`),JSON.stringify({acceptedAt:new Date().toISOString()}),{flag:'wx',mode:0o600});return true;}
  catch(error){if((error as NodeJS.ErrnoException).code==='EEXIST')return false;throw error;}
};}
