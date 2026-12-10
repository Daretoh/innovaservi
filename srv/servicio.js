(function(){
const $=id=>document.getElementById(id),Q=(s,r=document)=>[...r.querySelectorAll(s)];
const quieto=matchMedia('(prefers-reduced-motion: reduce)').matches, movil=()=>innerWidth<=900;
const lim=(x,a=0,b=1)=>Math.max(a,Math.min(b,x)), tramo=(p,a,b)=>lim((p-a)/(b-a)), suave=t=>t*t*(3-2*t);
/* Barra y menú */
const barra=$('barra'),menu=$('menu'),oscuras=Q('[data-oscura]');
$('menu-btn').onclick=()=>{const a=menu.classList.toggle('abierto');$('menu-btn').setAttribute('aria-expanded',a);pintarBarra()};
Q('a',menu).forEach(a=>a.addEventListener('click',()=>{menu.classList.remove('abierto');$('menu-btn').setAttribute('aria-expanded',false)}));
function pintarBarra(){const os=oscuras.some(o=>{const r=o.getBoundingClientRect();return r.top<=38&&r.bottom>38});barra.classList.toggle('bajo',scrollY>innerHeight*.6);barra.classList.toggle('solida',!os||menu.classList.contains('abierto'))}
/* Videos: solo corren cuando se ven */
/* Se cargan y arrancan con una pantalla y media de anticipación y se pausan solo cuando quedan lejos:
   así el arranque (y cualquier salto del decodificador) pasa fuera de la vista. En el teléfono, versión más liviana. */
const movilV=matchMedia('(max-width:700px)').matches;
// Pantallas grandes con buena conexión: versión en alta (data-hd)
const cx=navigator.connection||{};const hdV=matchMedia('(min-width:1600px), (min-width:1200px) and (min-resolution:1.25dppx)').matches&&!cx.saveData&&!/(^|-)(2g|3g)$/.test(cx.effectiveType||'');
const vo=new IntersectionObserver(es=>es.forEach(e=>{const v=e.target;if(e.isIntersecting){if(v.dataset.src){v.src=(movilV&&v.dataset.m)||(hdV&&v.dataset.hd)||v.dataset.src;delete v.dataset.src}if(!quieto)v.play().catch(()=>{})}else v.pause()}),{rootMargin:'150% 0px'});
Q('video').forEach(v=>{vo.observe(v)});
/* El título entra cuando su letra ya cargó */
const letra=()=>document.documentElement.classList.add('letra');Promise.race([document.fonts.load('800 40px "Plus Jakarta Sans"'),new Promise(k=>setTimeout(k,1200))]).then(letra,letra);
/* Motor: cada escena recibe su avance 0..1, suavizado para que el scroll con rueda no vaya a saltos */
const escenas=[];
function escena(el,fn,vivo){if(el)escenas.push({el,fn,vivo,p:null})}   /* vivo: se redibuja aunque no se mueva la página */
let t0=0;
function cuadro(t){
  const dt=Math.min(64,t-t0);t0=t;
  for(const e of escenas){const r=e.el.getBoundingClientRect();if(r.bottom<-200||r.top>innerHeight+200)continue;
    const meta=lim(-r.top/Math.max(1,r.height-innerHeight));
    e.p=e.p===null||quieto?meta:e.p+(meta-e.p)*(1-Math.exp(-dt/95));if(Math.abs(e.p-meta)<.0004)e.p=meta;
    const firma=e.p+'|'+r.top+'|'+r.height+'|'+innerWidth;if(!e.vivo&&firma===e.firma)continue;e.firma=firma;
    e.fn(e.p,t,r)}
  requestAnimationFrame(cuadro)}
/* Avance y botón fijo */
const av=$('avance'),cf=$('cot-fija');
function alBajar(){av.style.transform=`scaleX(${scrollY/Math.max(1,document.documentElement.scrollHeight-innerHeight)})`;pintarBarra();
  cf.classList.toggle('fuera',scrollY<innerHeight*.7||$('contacto').getBoundingClientRect().top<innerHeight*.75)}
addEventListener('scroll',alBajar,{passive:true});addEventListener('resize',alBajar);alBajar();
/* Portada: sigue un poco al mouse y se aleja al bajar */
const hero=document.querySelector('.hero');
if(!quieto&&hero.querySelector('.linterna')&&matchMedia('(hover:hover)').matches){const li=hero.querySelector('.linterna');hero.addEventListener('pointermove',e=>{li.style.setProperty('--lx',e.clientX+'px');li.style.setProperty('--ly',e.clientY+'px')})}
const hm=hero.querySelector('.hero-media'),ht=hero.querySelector('.hero-txt'),hb=hero.querySelector('.baja'),den=hero.querySelector('.dentro'),fra=hero.querySelector('.frase');
escena(hero,p=>{
  const s=den?tramo(p,0,.34):p;ht.style.opacity=1-s*1.25;ht.style.transform=`translateY(${-s*70}px)`;hb.style.opacity=1-s*4;
  if(!den){hm.style.transform=`scale(${1+p*.14})`;return}
  const k=suave(tramo(p,.12,.72));hm.style.transform=`scale(${1+k*1.6})`;hm.style.transformOrigin='62% 58%';
  den.style.clipPath=`circle(${(k*98).toFixed(2)}vmax at 62% 58%)`;
  const f=tramo(p,.7,.85);fra.style.opacity=f;fra.style.transform=`translateY(${(1-f)*40}px)`});
/* Estanque que se vacía */
const dr=document.querySelector('.drena');
if(dr){const lodo=dr.querySelector('.lodo'),cv=$('olas'),cx=cv.getContext('2d'),mi=dr.querySelector('.medidor i'),mb=dr.querySelector('.medidor b'),pies=Q('.pie-e',dr);
  let W=0,H=0;const tam=()=>{const r=lodo.getBoundingClientRect();W=cv.width=r.width;H=cv.height=r.height};addEventListener('resize',tam);tam();
  escena(dr,(p,t)=>{
    const n=1-suave(tramo(p,.16,.8)),y0=H*(1.04-n*1.12),amp=Math.min(16,W*.012)*(n>.01?1:0),s=quieto?0:t/1000;
    const ola=x=>y0+Math.sin(x/W*9+s*1.4)*amp+Math.sin(x/W*19-s*2.1)*amp*.45;
    let pol='';const N=26;for(let i=0;i<=N;i++){const x=W*i/N;pol+=`${x.toFixed(0)}px ${ola(x).toFixed(1)}px,`}
    lodo.style.clipPath=`polygon(${pol}${W}px ${H+40}px,0 ${H+40}px)`;
    cx.clearRect(0,0,W,H);if(n>.002){const g=cx.createLinearGradient(0,y0-20,0,y0+150);g.addColorStop(0,'rgba(64,44,28,.0)');g.addColorStop(.14,'rgba(64,44,28,.85)');g.addColorStop(1,'rgba(64,44,28,0)');
      cx.beginPath();cx.moveTo(0,ola(0));for(let i=1;i<=60;i++)cx.lineTo(W*i/60,ola(W*i/60));cx.lineTo(W,y0+160);cx.lineTo(0,y0+160);cx.fillStyle=g;cx.fill();
      cx.beginPath();cx.moveTo(0,ola(0));for(let i=1;i<=60;i++)cx.lineTo(W*i/60,ola(W*i/60));cx.strokeStyle='rgba(214,190,160,.75)';cx.lineWidth=2.5;cx.stroke()}
    mi.style.height=mb.style.bottom=(n*100).toFixed(1)+'%';mb.textContent=n<.005?'Estanque limpio':'Lodo '+Math.round(n*100)+'%';
    const k=p<.16?0:p<.48?1:p<.82?2:3;pies.forEach((x,i)=>x.classList.toggle('on',i===k))},true)}
/* Plano, 3D y obra */
const ob=document.querySelector('.obra');
if(ob){const lam=ob.querySelector('.lam'),r3=ob.querySelector('.l-3d'),fo=ob.querySelector('.l-foto'),co=ob.querySelector('.corte'),fs=Q('.fases span',ob),pies=Q('.pie-e',ob);
  escena(ob,p=>{const a=suave(tramo(p,0,.18)),b=suave(tramo(p,.26,.5)),c=suave(tramo(p,.6,.84));
    lam.style.transform=`rotateX(${(1-a)*58}deg) rotateZ(${(1-a)*-14}deg) scale(${.62+a*.38+c*.03})`;lam.style.borderRadius=(1-a)*30+'px';
    r3.style.clipPath=`inset(0 ${(1-b)*100}% 0 0)`;fo.style.clipPath=`inset(0 ${(1-c)*100}% 0 0)`;
    const x=c>0?c:b;co.style.left=x*100+'%';co.style.opacity=x>0&&x<1?1:0;
    const k=c>.5?2:b>.5?1:0;fs.forEach((e,i)=>e.classList.toggle('on',i===k));pies.forEach((e,i)=>e.classList.toggle('on',i===k&&a>.8))})}
/* Ambientes apilados: el que queda atrás se aleja */
const ambs=Q('.amb');
ambs.forEach((a,i)=>{const d=a.querySelector('.amb-d'),sig=ambs[i+1];if(!sig||quieto)return;
  escenas.push({el:sig,p:null,fn:(_,__,r)=>{const k=lim(1-r.top/innerHeight);d.style.transform=`scale(${1-k*.1})`;d.style.setProperty('--osc',(k*.55).toFixed(3))}})});
/* Trabajos hacia el lado */
const re=document.querySelector('.recorre');
if(re){const pi=re.querySelector('.pista'),n=$('rec-n'),figs=Q('figure',pi);const med=()=>re.style.setProperty('--largo',Math.max(0,pi.scrollWidth-innerWidth)+'px');
  med();addEventListener('resize',med);addEventListener('load',med);
  pi.addEventListener('scroll',()=>{const c=pi.scrollLeft+innerWidth/2;n.textContent=1+figs.reduce((m,f,i)=>Math.abs(f.offsetLeft+f.offsetWidth/2-c)<Math.abs(figs[m].offsetLeft+figs[m].offsetWidth/2-c)?i:m,0)},{passive:true});
  escena(re,p=>{if(movil())return;pi.style.transform=`translate3d(${-p*(pi.scrollWidth-innerWidth)}px,0,0)`;
    figs.forEach(f=>{const r=f.getBoundingClientRect();f.style.setProperty('--px',(lim((r.left+r.width/2-innerWidth/2)/innerWidth,-1,1)*-6).toFixed(2)+'%')});
    n.textContent=Math.min(figs.length,1+Math.round(p*(figs.length-1)))})}
/* Hidrolavado: el mouse (o el dedo hacia los lados) va sacando la mugre */
const mu=document.querySelector('.muro');
if(mu){const cv=$('mugre'),cx=cv.getContext('2d',{willReadFrequently:true}),ag=$('agua'),ax=ag.getContext('2d'),lz=mu.querySelector('.lanza'),pn=$('pct-n'),pb=$('pct-b');
  const sucia=new Image();let W=0,H=0,listo=false,pos=null,meta=null,gotas=[],toco=false,fin=false,visto=false,pct=0,cuenta=0;
  function ensuciar(){const r=mu.getBoundingClientRect();W=cv.width=ag.width=Math.round(r.width);H=cv.height=ag.height=Math.round(r.height);
    const e=Math.max(W/sucia.naturalWidth,H/sucia.naturalHeight),w=sucia.naturalWidth*e,h=sucia.naturalHeight*e;cx.globalCompositeOperation='source-over';cx.drawImage(sucia,(W-w)/2,(H-h)/2,w,h);
    fin=false;mu.classList.remove('limpio');pct=0;poner();pos=meta=null}
  sucia.onload=()=>{listo=true;ensuciar()};sucia.src=mu.dataset.sucia;
  const poner=()=>{pn.textContent=Math.round(pct);pb.style.width=pct+'%'};
  let anchoPrev=innerWidth;addEventListener('resize',()=>{if(listo&&innerWidth!==anchoPrev){anchoPrev=innerWidth;ensuciar()}});
  function lavar(x,y){const R=Math.max(54,W*.062);cx.globalCompositeOperation='destination-out';const d=pos?Math.hypot(x-pos.x,y-pos.y):0,n=Math.max(1,Math.ceil(d/(R*.3)));
    for(let i=1;i<=n;i++){const a=pos?pos.x+(x-pos.x)*i/n:x,b=pos?pos.y+(y-pos.y)*i/n:y,g=cx.createRadialGradient(a,b,R*.15,a,b,R);g.addColorStop(0,'rgba(0,0,0,.85)');g.addColorStop(.6,'rgba(0,0,0,.4)');g.addColorStop(1,'rgba(0,0,0,0)');cx.fillStyle=g;cx.beginPath();cx.arc(a,b,R,0,7);cx.fill()}
    for(let i=0;i<7&&gotas.length<320;i++){const an=Math.random()*6.28,v=1+Math.random()*5;gotas.push({x:x+(Math.random()-.5)*R*.6,y:y+(Math.random()-.5)*R*.6,vx:Math.cos(an)*v,vy:Math.sin(an)*v-1.5,r:1+Math.random()*3.4,l:1})}
    pos={x,y};if(++cuenta%12===0)medir()}
  const chica=document.createElement('canvas');chica.width=60;chica.height=32;const ch=chica.getContext('2d',{willReadFrequently:true});
  function medir(){ch.clearRect(0,0,60,32);ch.drawImage(cv,0,0,60,32);const d=ch.getImageData(0,0,60,32).data;let l=0;for(let i=3;i<d.length;i+=4)if(d[i]<110)l++;pct=l/(d.length/4)*100;poner();if(pct>78&&!fin)terminar()}
  function terminar(){fin=true;pct=100;poner();let k=0;(function f(){cx.globalCompositeOperation='destination-out';cx.fillStyle='rgba(0,0,0,.12)';cx.fillRect(0,0,W,H);if(k++<40)requestAnimationFrame(f);else cx.clearRect(0,0,W,H)})();mu.classList.add('limpio')}
  const punto=e=>{const r=mu.getBoundingClientRect();toco=true;meta={x:e.clientX-r.left,y:e.clientY-r.top}};
  mu.addEventListener('pointerenter',e=>{pos=null;punto(e)});mu.addEventListener('pointermove',punto);mu.addEventListener('pointerdown',e=>{pos=null;punto(e)});mu.addEventListener('pointerleave',()=>{meta=pos=null});
  $('muro-otra').onclick=()=>{toco=false;ensuciar();dem=0};$('muro-todo').onclick=()=>{if(!fin)terminar()};
  mu.addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target===mu&&!fin){e.preventDefault();terminar()}});
  new IntersectionObserver(es=>{visto=es[0].isIntersecting},{threshold:.35}).observe(mu);
  let dem=0;
  (function f(){requestAnimationFrame(f);if(!listo||!visto)return;
    if(!toco&&!fin&&!quieto&&pct<45){dem+=.011;meta={x:W*(.5+.42*Math.sin(dem*1.9)),y:H*(.5+.3*Math.sin(dem*2.9+.6))}}   /* muestra sola cómo funciona hasta que alguien la toma */
    if(meta&&!fin){lavar(meta.x,meta.y);const iz=meta.x<W*.5;lz.style.opacity=1;lz.style.transform=iz?`translate(${meta.x}px,${meta.y}px) translate(-6%,-62%) scaleX(-1)`:`translate(${meta.x}px,${meta.y}px) translate(-94%,-62%)`}else lz.style.opacity=0;
    ax.clearRect(0,0,W,H);ax.fillStyle='rgba(225,243,255,.8)';gotas=gotas.filter(g=>g.l>0);for(const g of gotas){g.x+=g.vx;g.y+=g.vy;g.vy+=.28;g.l-=.028;ax.globalAlpha=Math.max(0,g.l);ax.beginPath();ax.arc(g.x,g.y,g.r,0,7);ax.fill()}
    if(meta&&!fin){ax.globalAlpha=.5;const R=W*.07+20,g=ax.createRadialGradient(meta.x,meta.y,0,meta.x,meta.y,R);g.addColorStop(0,'rgba(255,255,255,.9)');g.addColorStop(1,'rgba(255,255,255,0)');ax.fillStyle=g;ax.beginPath();ax.arc(meta.x,meta.y,R,0,7);ax.fill()}ax.globalAlpha=1})()}
/* Camino pintado: el huillín pinta la línea a medida que se baja */
const ca=document.querySelector('.camino');
if(ca){const sv=$('ruta'),pt=ca.querySelector('.pintor'),par=Q('.parada',ca),NS='http://www.w3.org/2000/svg';let path=null,L=0,y0=0,an=0;
  function trazar(){const W=ca.clientWidth,H=ca.offsetHeight;if(an===W+'x'+H)return;an=W+'x'+H;sv.setAttribute('viewBox',`0 0 ${W} ${H}`);const pts=[];
    if(movil()){pts.push([46,par[0].offsetTop-40]);par.forEach((p,i)=>pts.push([i%2?58:34,p.offsetTop+p.offsetHeight/2]));pts.push([46,H-20])}
    else{pts.push([W/2,par[0].offsetTop-30]);par.forEach((p,i)=>pts.push([W/2+(i%2?-1:1)*Math.min(80,W*.05),p.offsetTop+p.offsetHeight/2]));pts.push([W/2,H-20])}
    let d=`M${pts[0]}`;for(let i=1;i<pts.length;i++){const [a,b]=pts[i-1],[x,y]=pts[i],m=(b+y)/2;d+=` C${a},${m} ${x},${m} ${x},${y}`}
    const g=movil()?24:54;sv.innerHTML=`<g><path id="rt" d="${d}" fill="none" stroke="#fff" stroke-width="${g+8}"/><path d="${d}" fill="none" stroke="#3d4252" stroke-width="${g}"/><path d="${d}" fill="none" stroke="#ffc400" stroke-width="${g}" stroke-dasharray="${g*.62} ${g*.4}"/></g>`;
    path=sv.querySelector('#rt');L=path.getTotalLength();y0=pts[0][1]}
  trazar();addEventListener('resize',trazar);addEventListener('load',trazar);if(window.ResizeObserver)new ResizeObserver(trazar).observe(ca);
  escenas.push({el:ca,p:null,fn:(_,t,r)=>{if(!path)return;const y=innerHeight*.56-r.top;let a=0,b=L;for(let i=0;i<14;i++){const m=(a+b)/2;if(path.getPointAtLength(m).y<y)a=m;else b=m}
    const q=path.getPointAtLength(a),z=path.getPointAtLength(Math.max(0,a-20));sv.style.clipPath=`inset(0 0 ${Math.max(0,r.height-q.y).toFixed(1)}px 0)`;
    const w=pt.offsetWidth;pt.style.transform=`translateX(${(q.x-w*.5).toFixed(1)}px) translateY(${(y<y0?y0-w*.74-Math.max(0,y-w*.74):0).toFixed(1)}px) rotate(${lim((q.x-z.x)*1.2,-9,9)+(quieto?0:Math.sin(a/26)*3)}deg)`;
    par.forEach(p=>p.classList.toggle('on',p.getBoundingClientRect().top<innerHeight*.72))}})}
requestAnimationFrame(cuadro);
})();
