/* Contador de la web: sumas diarias en ISgestión (Cotizaciones 017). Sin cookies ni datos de la persona.
   Guarda por dónde llegó solo mientras la pestaña está abierta, para anotarlo en la solicitud que deje con Nova.
   Va antes de mudanza.js, que borra ?desde=com. Fuera de innovaservi.cl no envía nada: queda en ISMEDIR.prueba. */
(function(){
const URL_='https://qipfzftvojxfsecjqdzh.supabase.co/functions/v1/cot-solicitud',T='1cfc6ce5c35f27f16bf05ac040c5d8168ea168a53c4944ef';
const REAL=/^(www\.)?innovaservi\.cl$/.test(location.hostname),K='is.llegada',prueba=[];
const pagina=location.pathname.replace(/index\.html$/,'').toLowerCase()||'/';
let mem=null;
const leer=k=>{try{return sessionStorage.getItem(k)}catch(e){return null}},poner=(k,v)=>{try{sessionStorage.setItem(k,v)}catch(e){}};
function llegada(){
  if(mem)return mem;
  try{mem=JSON.parse(leer(K))}catch(e){}
  if(mem)return mem;
  const q=new URLSearchParams(location.search);let ref='';
  try{ref=document.referrer?new URL(document.referrer).hostname:''}catch(e){}
  if(ref===location.hostname)ref='';
  return mem={ref,fuente:q.get('utm_source')||(q.get('desde')==='com'?'innovaservi.com':''),campana:q.get('utm_campaign')||'',anuncio:q.get('gclid')?'google':'',pagina};
}
function contar(evento){
  /* cada toque cuenta una vez por visita; las páginas, siempre */
  if(evento!=='pagina'){if(leer('is.c.'+evento))return;poner('is.c.'+evento,'1')}
  const d={t:T,evento,pagina,llegada:llegada()};
  if(!REAL){prueba.push(d);return}
  if(navigator.webdriver)return;
  const c=JSON.stringify(d);
  /* texto simple: así no hay consulta previa del navegador y alcanza a salir aunque se abra WhatsApp */
  fetch(URL_,{method:'POST',body:c,keepalive:true,credentials:'omit'}).catch(()=>{});
}
window.ISMEDIR={llegada,contar,prueba};
const l=llegada();poner(K,JSON.stringify(l));
const partir=()=>{contar('visita');contar('pagina')};
if(document.visibilityState==='visible')partir();
else document.addEventListener('visibilitychange',function f(){if(document.visibilityState==='visible'){document.removeEventListener('visibilitychange',f);partir()}});
document.addEventListener('click',e=>{const a=e.target.closest&&e.target.closest('a[href]');if(!a)return;const h=a.getAttribute('href');
  if(/^https:\/\/(wa\.me|api\.whatsapp\.com)\//.test(h))contar('whatsapp');else if(h.startsWith('tel:'))contar('telefono');else if(h.startsWith('mailto:'))contar('correo')},true);
})();
