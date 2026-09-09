import { redirect } from 'next/navigation';

/** Existing shared project URLs use both spellings; ownership stays on the canonical route. */
export default async function ProjectAlias({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<{outil?:string}>}) {
 const {id}=await params;
 const {outil}=await searchParams;
 redirect(`/projets/${encodeURIComponent(id)}${outil?`?outil=${encodeURIComponent(outil)}`:''}`);
}
