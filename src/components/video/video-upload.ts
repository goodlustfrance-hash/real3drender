/** Local preparation only. Revokes temporary URLs on success, decode errors and cancellation. */
export async function readVideoImage(file:File):Promise<{name:string;image:string}>{
  if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>8*1024*1024)throw Error('Choisissez une image PNG, JPEG ou WebP de 8 Mo maximum.');
  const url=URL.createObjectURL(file);
  try{
    const image=new Image();image.src=url;await image.decode();
    if(!image.naturalWidth||!image.naturalHeight||image.naturalWidth*image.naturalHeight>32_000_000)throw Error('Cette image est trop grande. Limite : 32 millions de pixels.');
    const scale=Math.min(1,2048/Math.max(image.naturalWidth,image.naturalHeight));
    const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
    const context=canvas.getContext('2d');if(!context)throw Error('La préparation de l’image a échoué.');
    context.fillStyle='#e7e4dd';context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(image,0,0,canvas.width,canvas.height);
    return {name:file.name,image:canvas.toDataURL('image/jpeg',.94)};
  }finally{URL.revokeObjectURL(url);}
}
