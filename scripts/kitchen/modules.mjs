// Original generic modules, authored for this project. Metres; front faces +Z.
export const modules = [
 {key:'base-60',name:'Meuble bas 60',w:.6,d:.6,h:.9,kind:'base'},
 {key:'upper-60',name:'Meuble haut 60',w:.6,d:.35,h:.72,kind:'upper'},
 {key:'tall-60',name:'Colonne 60',w:.6,d:.6,h:2.1,kind:'tall'},
 {key:'corner-90',name:'Angle en L 90',w:.9,d:.9,h:.9,kind:'corner'},
 {key:'sink-60',name:'Meuble évier 60',w:.6,d:.6,h:.9,kind:'sink'},
 {key:'oven-60',name:'Four et plaque 60',w:.6,d:.6,h:.9,kind:'oven',fixed:true},
 {key:'worktop-60',name:'Plan de travail 60',w:.6,d:.6,h:.04,kind:'worktop'},
];
export function parts(m) {
 const p=[];const box=(name,x,y,z,w,h,d,color='#e2dfd5',metal=0)=>p.push({name,position:[x,y,z],size:[w,h,d],color,metal});
 const top=(x,z,w,d,y=m.h-.02)=>box('Plan de travail',x,y,z,w,.04,d,'#af8b5e');
 if(m.kind==='worktop'){top(0,0,m.w,m.d,.02);return p;}
 if(m.kind==='corner') {
   box('Caisson angle horizontal',0,.49,-.15,.9,.78,.6);box('Retour angle',-.15,.49,.30,.6,.78,.3);
   top(0,-.15,.9,.6);top(-.15,.30,.6,.3);
   box('Façade angle A',.3,.5,.158,.29,.7,.018,'#c8d0c5');box('Façade angle B',.158,.5,.3,.018,.7,.29,'#c8d0c5');
   box('Poignée A',.3,.7,.18,.16,.018,.025,'#40494b',.8);box('Poignée B',.18,.7,.3,.025,.018,.16,'#40494b',.8);
   return p;
 }
 const plinth=m.kind==='upper'?0:.12, topHeight=['base','sink','oven'].includes(m.kind)? .04:0;
 const bodyHeight=m.h-plinth-topHeight;
 if(m.kind==='sink') {
   box('Côté gauche du caisson',-m.w/2+.009,plinth+bodyHeight/2,0,.018,bodyHeight,m.d-.025);
   box('Côté droit du caisson',m.w/2-.009,plinth+bodyHeight/2,0,.018,bodyHeight,m.d-.025);
   box('Dos du caisson',0,plinth+bodyHeight/2,-m.d/2+.02,m.w,bodyHeight,.018);
   box('Fond du caisson',0,plinth+.009,0,m.w,.018,m.d-.025);
 } else box('Caisson',0,plinth+bodyHeight/2,0,m.w,bodyHeight,m.d-.025);
 if(plinth)box('Socle en retrait',0,.06,-.025,m.w-.06,.12,m.d-.10,'#535858');
 if(m.kind==='oven') {
   box('Façade four inox',0,.48,m.d/2,.56,.59,.022,'#68767a',.75);
   box('Vitre du four',0,.43,m.d/2+.014,.43,.34,.012,'#152129',.2);
   box('Poignée du four',0,.66,m.d/2+.04,.40,.025,.03,'#adb5b7',.8);
   top(0,0,m.w,m.d);box('Plaque vitrocéramique',0,m.h+.004,0,.51,.008,.48,'#17242b',.3);
   for(const x of [-.13,.13])for(const z of [-.12,.12])box('Foyer',x,m.h+.010,z,.15,.003,.15,'#58646b',.5);
 } else {
   const rows=m.kind==='tall'?3:1;
   for(let i=0;i<rows;i++) {
     const h=bodyHeight/rows-.012,y=plinth+(i+.5)*bodyHeight/rows;
     box('Porte de meuble',0,y,m.d/2,m.w-.018,h,.018,'#c8d0c5');
     box('Poignée',m.w*.26,y+h*.3,m.d/2+.023,.14,.018,.028,'#40494b',.8);
   }
   if(topHeight) {
     if(m.kind==='sink') {
       // Four strips leave a real hole for the recessed bowl.
       top(-.25,0,.10,.6);top(.25,0,.10,.6);top(0,-.235,.4,.13);top(0,.235,.4,.13);
       box('Fond de cuve',0,.77,0,.39,.018,.33,'#82969d',.75);
       box('Bord cuve gauche',-.19,.825,0,.015,.10,.34,'#95a6ac',.75);box('Bord cuve droit',.19,.825,0,.015,.10,.34,'#95a6ac',.75);
       box('Bord cuve arrière',0,.825,-.16,.39,.10,.015,'#95a6ac',.75);box('Bord cuve avant',0,.825,.16,.39,.10,.015,'#95a6ac',.75);
       box('Mitigeur',0,1.01,-.23,.025,.22,.025,'#b3c0c5',.8);box('Bec mitigeur',0,1.11,-.17,.025,.025,.14,'#b3c0c5',.8);
     } else top(0,0,m.w,m.d);
   }
 }
 return p;
}
