(function(){
const $=id=>document.getElementById(id),Q=(s,r=document)=>[...r.querySelectorAll(s)];
const lim=x=>Math.max(0,Math.min(1,x)),suave=t=>t*t*(3-2*t);
/* Mosaico de la portada y escenas de antes y después: avanzan con la página */
const hero=document.querySelector('.hero-t'),cols=Q('.mosaico .col'),pasas=Q('.pasa').map(s=>({s,a:s.querySelector('.pasa-a'),c:s.querySelector('.corte'),i:s.querySelector('.pa-et.izq'),d:s.querySelector('.pa-et.der'),p:-1}));
const quieto=matchMedia('(prefers-reduced-motion: reduce)').matches;
(function f(t){
  if(scrollY<hero.offsetHeight)cols.forEach((c,i)=>{const v=(i%2?-1:1),o=quieto?0:Math.sin(t/7000+i)*14;c.style.transform=`translate3d(0,${((i%2?-12:-22)+v*-scrollY/innerHeight*16).toFixed(2)}%,0) translateY(${o.toFixed(1)}px)`});
  for(const e of pasas){const r=e.s.getBoundingClientRect();if(r.bottom<0||r.top>innerHeight)continue;
    const m=suave(lim((-r.top/(r.height-innerHeight)-.12)/.7));if(Math.abs(m-e.p)<.0003)continue;e.p=m;
    e.a.style.clipPath=`inset(0 ${(m*100).toFixed(2)}% 0 0)`;e.c.style.left=(100-m*100)+'%';e.c.style.opacity=m>0&&m<1?1:0;e.i.style.opacity=m>.85?0:1;e.d.style.opacity=m<.15?0:1}
  requestAnimationFrame(f)})(0);
/* Lista con filtro */
const tbs=Q('.tb'),fil=Q('.tb-filtros button');
function filtrar(c){fil.forEach(b=>b.setAttribute('aria-pressed',b.dataset.f===c));const v=tbs.filter(t=>{t.hidden=!!c&&t.dataset.c!==c;return !t.hidden});
  /* las dos primeras grandes y el resto de a tres; si sobran, cierran la fila en grande */
  const sobra=(v.length-2)%3;v.forEach((t,i)=>t.classList.toggle('gr',i<2||(sobra===2&&i>=v.length-2)||(sobra===1&&i>=v.length-4)))}
fil.forEach(b=>b.onclick=()=>filtrar(b.dataset.f));filtrar('');
/* Visor a pantalla completa */
const D=JSON.parse($('tb-datos').textContent),vi=$('visor'),pi=$('vi-pista');let n=0,total=0;
function cual(){n=Math.round(pi.scrollLeft/Math.max(1,pi.clientWidth));$('vi-n').textContent=`${n+1} de ${total}`;$('vi-ant').disabled=n<=0;$('vi-sig').disabled=n>=total-1}
function ir(k){pi.scrollTo({left:k*pi.clientWidth,behavior:quieto?'auto':'smooth'})}
function abrir(k){const d=D[k];if(!d)return;total=d.f.length;pi.replaceChildren(...d.f.map((x,i)=>{const m=new Image();m.src=`../img/t/${x}.jpg`;m.alt=`${d.t}, foto ${i+1}`;return m}));
  $('vi-t').textContent=d.t;$('vi-c').textContent=d.c;$('vi-d').textContent=d.d;if(!vi.open)vi.showModal();document.documentElement.style.overflow='hidden';pi.scrollLeft=0;cual();history.replaceState(null,'','#'+k);pi.focus()}
vi.addEventListener('close',()=>{document.documentElement.style.overflow='';history.replaceState(null,'',location.pathname+location.search)});
pi.addEventListener('scroll',cual,{passive:true});
$('vi-x').onclick=()=>vi.close();$('vi-ant').onclick=()=>ir(n-1);$('vi-sig').onclick=()=>ir(n+1);
vi.addEventListener('keydown',e=>{if(e.key==='ArrowRight'){e.preventDefault();if(n<total-1)ir(n+1)}if(e.key==='ArrowLeft'){e.preventDefault();if(n>0)ir(n-1)}});
$('vi-cot').onclick=e=>{e.preventDefault();vi.close();$('contacto').scrollIntoView()};
tbs.forEach(t=>t.onclick=()=>abrir(t.dataset.k));
if(D[location.hash.slice(1)])abrir(location.hash.slice(1));
})();
