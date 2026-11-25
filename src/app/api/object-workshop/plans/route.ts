import { requireUser } from '@/lib/auth/session';
import { AuthError } from '@/lib/auth/errors';
import { importObjectPlans } from '@/lib/object-workshop/plan-import';
export const runtime='nodejs';
export const maxDuration=60;
const LIMIT=31*1024*1024;
export async function POST(request:Request){
  try{
    await requireUser();
    if(Number(request.headers.get('content-length'))>LIMIT)return Response.json({error:'Dossier limité à 30 Mo.'},{status:413});
    const reader=request.body?.getReader();if(!reader)return Response.json({error:'Ajoutez vos plans.'},{status:400});
    const chunks:Uint8Array[]=[];let size=0;
    try{while(true){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>LIMIT){await reader.cancel();return Response.json({error:'Dossier limité à 30 Mo.'},{status:413});}chunks.push(value);}}finally{reader.releaseLock();}
    const form=await new Response(Buffer.concat(chunks),{headers:{'Content-Type':request.headers.get('content-type')??''}}).formData();
    const files=form.getAll('files');if(files.some(f=>!(f instanceof File)))throw Error('Ajoutez des fichiers de plans.');
    const references=await importObjectPlans(files as File[]);
    return Response.json({references},{headers:{'Cache-Control':'private, no-store'}});
  }catch(e){return Response.json({error:e instanceof AuthError?'Connectez-vous pour importer vos plans.':e instanceof Error?e.message:'Import impossible.'},{status:e instanceof AuthError?401:400});}
}
