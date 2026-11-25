/** Keep every visible pixel; transparent upload margins should not limit a logo's visible size. */
export function alphaBounds(pixels: Uint8ClampedArray, width: number, height: number) {
  let left=width,top=height,right=-1,bottom=-1;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)if(pixels[(y*width+x)*4+3]>0){left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x);bottom=Math.max(bottom,y);}
  if(right<0)throw Error('Cette image est entièrement transparente. Choisissez un visuel visible.');
  return {x:left,y:top,width:right-left+1,height:bottom-top+1};
}
export function cropGraphicCanvas(source:HTMLCanvasElement):HTMLCanvasElement {
  const context=source.getContext('2d');if(!context)throw Error('Lecture du visuel impossible.');
  const box=alphaBounds(context.getImageData(0,0,source.width,source.height).data,source.width,source.height);
  if(box.width===source.width&&box.height===source.height)return source;
  const canvas=document.createElement('canvas');canvas.width=box.width;canvas.height=box.height;
  const output=canvas.getContext('2d');if(!output)throw Error('Recadrage indisponible.');
  output.drawImage(source,box.x,box.y,box.width,box.height,0,0,box.width,box.height);return canvas;
}
