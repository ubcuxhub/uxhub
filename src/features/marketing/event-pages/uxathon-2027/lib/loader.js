/* UXathon 2027 loading animation: a port of the Framer XLoader (whip transition).
   Fires `loader:reveal` on document when the page underneath should start its entrance,
   and `loader:done` once the loader is removed.
   Ported into UX Hub: it was an IIFE that ran as the page was parsed; here components/Loader.tsx calls
   playLoader() from an effect, with the event's dates, and calls the function it returns on unmount. */
/* eslint-disable @typescript-eslint/no-unused-vars, @typescript-eslint/no-unused-expressions -- their script, kept as written */
/** @param {string} finalDate @returns {() => void} */
export function playLoader(finalDate){
const X_PATH="M123.659 0H4.93344C4.93344 0 -6.1668 82.6547 4.93344 121.277C19.3814 171.547 123.659 187.885 123.659 187.885L4.93344 255.122V372H123.659L184.592 255.122L251.808 372H373.046V255.122L251.808 187.885C251.808 187.885 367.433 175.019 373.046 121.277C377.443 79.1757 373.046 0 373.046 0H251.808C251.808 0 232.5 121.277 184.592 121.277C136.685 121.277 123.659 0 123.659 0Z";
const xmask=`url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 375 372'><path d='${X_PATH}' fill='black'/></svg>`)}")`;
const grain=`url("data:image/svg+xml,${encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/></filter><rect width='100%' height='100%' filter='url(#n)'/></svg>")}")`;
document.documentElement.style.setProperty('--xmask',xmask);
document.documentElement.style.setProperty('--grain',grain);
const clamp=(v,a=0,b=1)=>Math.min(b,Math.max(a,v));
const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
const $=s=>document.querySelector(s);

/* ---------- LOADER: port of the Framer XLoader (whip transition) ---------- */
const L={slides:[{src:'/events/uxathon-2027/loader/base.webp',stage:'Base',elev:180,time:'06:10 Sunrise',angle:0},{src:'/events/uxathon-2027/loader/trail.webp',stage:'Trail',elev:940,time:'08:45 Morning',angle:-50},{src:'/events/uxathon-2027/loader/ridge.webp',stage:'Ridge',elev:1860,time:'15:20 Afternoon',angle:-6},{src:'/events/uxathon-2027/loader/summit.webp',stage:'Summit',elev:2678,time:'20:41 Alpenglow',angle:22}],
 final:'/events/uxathon-2027/loader/final.webp',finalTitle:'UXathon 2027',finalDate,mistHold:.45,perImage:.38,finalHold:.5,loops:1};
const EASE='cubic-bezier(0.22,1,0.36,1)';
const total=L.slides.length*L.loops,topElev=Math.max(...L.slides.map(s=>s.elev));
const speed=Math.min(.32,L.perImage*.55);
const narrow=()=>innerWidth<560;
const shotsEl=$('#lShots'),box=$('#lBox'),labels=$('#lLabels'),dashes=[...document.querySelectorAll('#lDash span')];
L.slides.concat([{src:L.final}]).forEach(s=>{const i=new Image();i.src=s.src});
document.documentElement.style.overflow='hidden';
const mounted=new Map();
function makeShot(src,angle,{first=false,final=false}={}){
  const d=document.createElement('div');d.className='shot xmask';
  d.innerHTML=`<img src="${src}" alt="">`;
  if(final){d.insertAdjacentHTML('beforeend','<i class="gut" style="top:0;bottom:0;left:48.78%;width:0.89%"></i><i class="gut" style="left:0;right:0;top:50.06%;height:0.9%"></i>')}
  const copies=[];const whip=!final&&!reduce;
  if(whip){const n=narrow()?4:6,rad=angle*Math.PI/180,Lw=34,dx=Math.cos(rad)*Lw,dy=Math.sin(rad)*Lw;
    for(let j=0;j<n;j++){const p=n>1?j/(n-1)-.5:0;const im=document.createElement('img');im.src=src;im.alt='';im.style.opacity=1/(j+2);d.appendChild(im);copies.push({im,tx:p*dx,ty:p*dy})}}
  const setSpread=v=>copies.forEach(c=>c.im.style.transform=`translate(${c.tx*v}%,${c.ty*v}%)`);
  setSpread(whip&&!first?1:0);
  shotsEl.appendChild(d);
  if(first){d.animate([{opacity:0,filter:'blur(16px) brightness(1)'},{opacity:1,filter:'blur(0px) brightness(1)'}],{duration:600,easing:EASE,fill:'forwards'})}
  else if(final){d.animate([{opacity:0,filter:'blur(0px) brightness(1.9)'},{opacity:1,filter:'blur(0px) brightness(1)'}],{duration:450,easing:'ease-out',fill:'forwards'});d.animate([{opacity:0},{opacity:1}],{duration:450*.35,easing:'ease-out',fill:'forwards'})}
  else{d.animate([{opacity:.2},{opacity:1}],{duration:speed*350,easing:'ease-out',fill:'forwards'});d.animate([{filter:'brightness(1.2)'},{filter:'brightness(1)'}],{duration:speed*1000,easing:'ease-out',fill:'forwards'})}
  const tween=(from,to,dur,ease)=>copies.forEach(c=>c.im.animate([{transform:`translate(${c.tx*from}%,${c.ty*from}%)`},{transform:`translate(${c.tx*to}%,${c.ty*to}%)`}],{duration:dur,easing:ease,fill:'forwards'}));
  if(whip&&!first)tween(1,0,speed*1200,'cubic-bezier(0.16,1,0.3,1)');
  return {el:d,leave(){if(whip&&!this.left){this.left=true;tween(0,1,speed*900,'cubic-bezier(0.5,0,0.75,0)')}}};
}
function swapText(el,text){const old=el.firstElementChild;if(old&&old.textContent===text)return;const n=document.createElement('span');n.textContent=text;el.appendChild(n);
  n.style.position='absolute';n.style.top='0';if(el.dataset.align==='right'){n.style.right='0'}else{n.style.left='0'}
  n.animate([{transform:'translateY(100%)',opacity:0},{transform:'translateY(0%)',opacity:1}],{duration:250,easing:EASE,fill:'forwards'});
  if(old){const a=old.animate([{transform:'translateY(0%)',opacity:1},{transform:'translateY(-100%)',opacity:0}],{duration:250,easing:EASE,fill:'forwards'});a.onfinish=()=>{old.remove();n.style.position='relative'}}}
let elevV=0,elevAnim=0;function animElev(target,dur){const from=elevV,t0=performance.now();cancelAnimationFrame(elevAnim);(function f(t){const el=$('#lElev');if(!el)return;/* the loader is gone: stop */const k=clamp((t-t0)/(dur*1000));elevV=from+(target-from)*(1-Math.pow(1-k,2));el.textContent=Math.round(elevV).toLocaleString('en-US')+' m';if(k<1)elevAnim=requestAnimationFrame(f)})(t0)}
const shotOf=i=>L.slides[i%L.slides.length];
let index=-1;
function setIndex(k){
  index=k;const atFinal=k>=total;
  if(k===0){const m=$('#lMist');m.style.opacity=0}
  if(k>=1){$('#lMist')&&$('#lMist').remove()}
  if(!atFinal){const s=shotOf(k);const sh=makeShot(s.src,s.angle,{first:k===0});sh.el.style.zIndex=3;mounted.forEach((v,key)=>{v.el.style.zIndex=2;if(key<k-1){v.el.remove();mounted.delete(key)}});mounted.set(k,sh)}
  else{mounted.forEach((v,key)=>{if(key<k-1){v.el.remove();mounted.delete(key)}else{v.el.animate([{opacity:1},{opacity:0}],{duration:350,delay:200,easing:'ease-out',fill:'forwards'})}});const f=makeShot(L.final,0,{final:true});f.el.style.zIndex=4}
  const st=shotOf(Math.min(k,total-1));
  swapText($('#lTL'),atFinal?L.finalTitle:`${String((Math.min(k,total-1)%L.slides.length)+1).padStart(2,'0')} / ${st.stage}`);
  swapText($('#lBR'),atFinal?L.finalDate:st.time);
  dashes.forEach((d,i)=>d.style.opacity=i<=k?1:.22);
  animElev(atFinal?topElev:Math.round(topElev*(k+1)/(total+1)),L.perImage*.9);
}
let focusAnim=0;const timers=[],at=(s,fn)=>timers.push(setTimeout(fn,s*1000));
box.animate([{opacity:0,transform:'scale(.96)'},{opacity:1,transform:'scale(1)'}],{duration:600,easing:EASE,fill:'forwards'});
labels.style.opacity=1;
function exit(){
  // Quick but continuous: the X blurs out and the white clears in ~0.6s, and the hero card starts
  // rising (reveal) while that is still happening, so the hand-off reads as one motion.
  labels.style.transition='opacity .15s';labels.style.opacity=0;
  const xw=$('#lXwrap');
  xw.animate([{filter:'blur(0px) saturate(1.15)'},{filter:'blur(40px) saturate(1.15)',easing:'ease-out'},{filter:'blur(150px) saturate(1.15)'}],{duration:650,easing:'ease-in',fill:'forwards'});
  xw.animate([{opacity:1},{opacity:0}],{duration:300,delay:300,easing:'ease-in',fill:'forwards'});
  const g=$('#lGlow');g.animate([{opacity:0,offset:0},{opacity:.9,offset:.3},{opacity:.9,offset:.6},{opacity:0,offset:1}],{duration:850,easing:'ease-in-out',fill:'forwards'});
  g.animate([{transform:'scale(1)'},{transform:'scale(4.2)'}],{duration:700,easing:'cubic-bezier(0.2,0,0.2,1)',fill:'forwards'});
  $('#lBg').animate([{opacity:1},{opacity:0}],{duration:450,delay:300,easing:'ease-in-out',fill:'forwards'});
  const fo=$('#lFocus');let t0=null;fo.style.backdropFilter=fo.style.webkitBackdropFilter='blur(30px)';
  timers.push(setTimeout(()=>{(function f(t){if(t0===null)t0=t;const k=clamp((t-t0)/550),v=30*(1-(1-Math.pow(1-k,2.2)));fo.style.backdropFilter=fo.style.webkitBackdropFilter=`blur(${v.toFixed(2)}px)`;if(k<1)focusAnim=requestAnimationFrame(f)})(performance.now())},350));
  timers.push(setTimeout(reveal,380));
}
function done(){document.documentElement.dataset.loader='done';$('#loader').remove();document.documentElement.style.overflow='';document.dispatchEvent(new CustomEvent('loader:done'))}
function reveal(){document.documentElement.dataset.loader='revealed';document.dispatchEvent(new CustomEvent('loader:reveal'))}
if(reduce){setIndex(total);elevV=topElev;$('#lElev').textContent=topElev.toLocaleString('en-US')+' m';at(1.2,()=>{$('#loader').style.transition='opacity .8s';$('#loader').style.opacity=0;reveal()});at(2.0,done)}
else{
  at(L.mistHold,()=>setIndex(0));
  let t=L.mistHold+.6;const lead=Math.min(.2,L.perImage*.35);
  for(let i=1;i<=total;i++){const k=i;at(Math.max(0,t-lead),()=>{const m=mounted.get(k-1);m&&m.leave()});at(t,()=>setIndex(k));t+=L.perImage}
  const exitAt=t-L.perImage+L.finalHold;at(exitAt,exit);at(exitAt+1.1,done);
}

// Unmounted (a navigation, even mid-play, or React's dev double effect): stop the timers and frames
// and undo what it set on <html>.
return ()=>{timers.forEach(clearTimeout);cancelAnimationFrame(elevAnim);cancelAnimationFrame(focusAnim);const h=document.documentElement;h.style.overflow='';h.style.removeProperty('--xmask');h.style.removeProperty('--grain');delete h.dataset.loader};
}
