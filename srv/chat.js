/* Generado desde index.html con srv/armar.py: no editar aquí */
(function(){
const $=id=>document.getElementById(id);
/* ---------- Chat de cotización (maqueta: en la web publicada envía la solicitud a ISgestión) ---------- */
(function(){
const caja=$('chat-msjs'),pie=$('chat-pie'),lento=!matchMedia('(prefers-reduced-motion: reduce)').matches;
const esc=t=>String(t).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let datos={};
const SERV=document.body.dataset.servicio;
function inicio(){if(!SERV){preguntar(0);return}datos={servicio:SERV};bot('Hola, soy Nova. Veo que le interesa '+SERV.toLowerCase()+'. Le pido unos datos y dejo su solicitud en nuestro sistema.').then(()=>preguntar(1))}
const PASOS=[
 {k:'servicio',t:'Hola, soy Nova, la asistente de InnovaServi. Le pido unos datos y dejo su solicitud en nuestro sistema. ¿Qué tipo de trabajo necesita?',op:['Limpieza industrial','Estanques y riles','Obras y remodelaciones','Servicios generales','Otro']},
 {k:'lugar',t:'¿Dónde sería el trabajo?',op:['Puerto Montt','Puerto Varas','Chiloé','Calbuco'],libre:'Otra comuna'},
 {k:'cuando',t:'¿Para cuándo lo necesita?',op:['Esta semana','Este mes','Más adelante','Solo estoy cotizando']},
 {k:'detalle',t:'Cuéntenos en pocas palabras qué hay que hacer.',texto:'Ej.: limpiar un estanque de 20 m³ un fin de semana',largo:true},
 {k:'nombre',t:'¿A nombre de quién y de qué empresa?',texto:'Nombre y empresa'},
 {k:'contacto',t:'¿A qué teléfono o correo le respondemos?',texto:'+56 9 … o correo'},
 {k:'privacidad',t:'Para responderle, guardamos estos datos solo para esta solicitud. ¿Está de acuerdo?',op:['Sí, de acuerdo','No']}
];
const ISG={url:'https://qipfzftvojxfsecjqdzh.supabase.co/functions/v1/cot-solicitud',t:'1cfc6ce5c35f27f16bf05ac040c5d8168ea168a53c4944ef'};
const REAL=/(^|\.)innovaservi\.cl$/.test(location.hostname);
/* el contacto se revisa al escribirlo (antes el servidor lo rechazaba recién al enviar) */
const partes=t=>{const m=String(t||'').match(/[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+/),correo=m?m[0]:'',tel=(String(t||'').replace(correo,'').match(/\+?\d[\d\s().-]{6,}\d/)||[''])[0].trim().slice(0,25);return{correo,tel:tel.replace(/\D/g,'').length>=8?tel:''}};
const revisar=(k,v)=>{if(k==='nombre'&&v.length<2)return 'Escriba su nombre, por favor.';
  if(k==='contacto'){const p=partes(v);if(!p.correo&&!p.tel)return v.includes('@')?'Ese correo parece incompleto. Revíselo, por favor (ej.: nombre@empresa.cl).':'A ese teléfono le faltan números. Escríbalo completo, por favor (ej.: 9 1234 5678), o deje un correo.'}
  return ''};
const ETQ={servicio:'Servicio',lugar:'Lugar',cuando:'Plazo',detalle:'Qué hay que hacer',nombre:'Nombre y empresa',contacto:'Contacto',privacidad:'Uso de datos'};
const baja=()=>{caja.scrollTop=caja.scrollHeight};
function msj(html,quien,extra){const d=document.createElement('div');d.className=(extra||'m '+quien);d.innerHTML=html;caja.appendChild(d);baja();return d}
function bot(t){return new Promise(ok=>{pie.innerHTML='';if(!lento){msj(esc(t),'bot');ok();return}
  const e=msj('<i></i><i></i><i></i>','bot','m bot escribe');setTimeout(()=>{e.remove();msj(esc(t),'bot');ok()},Math.min(1300,450+t.length*14))})}
function preguntar(n){
  const p=PASOS[n];if(!p){resumen();return}
  bot(p.t).then(()=>{pie.innerHTML='';
    if(p.op){p.op.forEach((o,i)=>{const b=document.createElement('button');b.className='chip';b.textContent=o;b.style.animationDelay=(i*60)+'ms';b.onclick=()=>responder(n,o);pie.appendChild(b)});
      if(p.libre){const b=document.createElement('button');b.className='chip';b.textContent=p.libre+'…';b.onclick=()=>campo(n,p.libre);pie.appendChild(b)}}
    else campo(n,p.texto,p.largo)});
}
function campo(n,ph,largo){
  pie.innerHTML='';const f=document.createElement('form');f.className='chat-in';
  f.innerHTML=(largo?'<textarea rows="2" id="chat-txt" maxlength="400"></textarea>':'<input id="chat-txt" maxlength="120" autocomplete="off">')+'<button aria-label="Enviar"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg></button>';
  pie.appendChild(f);const t=f.querySelector('#chat-txt');t.placeholder=ph;t.focus({preventScroll:true});
  if(largo)t.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();f.requestSubmit()}});
  f.onsubmit=e=>{e.preventDefault();const v=t.value.trim();if(!v){t.focus();return}const mal=revisar(PASOS[n].k,v);if(mal){msj(esc(v),'yo');bot(mal).then(()=>{campo(n,ph,largo);document.getElementById('chat-txt').value=v});return}responder(n,v)};
}
function responder(n,v){if(window.ISMEDIR)ISMEDIR.contar('nova');datos[PASOS[n].k]=v;msj(esc(v),'yo');pie.innerHTML='';
  if(PASOS[n].k==='privacidad'&&v==='No'){bot('Entendido. Sin ese permiso no puedo dejar la solicitud, pero puede escribirnos directo por WhatsApp al +56 9 5663 5547.').then(()=>{const b=document.createElement('button');b.className='chip';b.textContent='Empezar de nuevo';b.onclick=reiniciar;pie.appendChild(b)});return}
  if(PASOS[n].k==='contacto'&&datos.privacidad){setTimeout(resumen,lento?250:0);return}
  setTimeout(()=>preguntar(n+1),lento?250:0)}
function resumen(){
  bot('Perfecto. Revise su solicitud:').then(()=>{
    const r=msj('<dl>'+PASOS.map(p=>'<dt>'+ETQ[p.k]+'</dt><dd>'+esc(datos[p.k])+'</dd>').join('')+'</dl>','','resumen');
    pie.innerHTML='';const ok=document.createElement('button');ok.className='chip prim';ok.textContent='Enviar solicitud';
    const no=document.createElement('button');no.className='chip';no.textContent='Corregir';
    ok.onclick=enviar;no.onclick=reiniciar;pie.append(ok,no)});
}
function enviar(){
  pie.innerHTML='';const b=msj('<i></i>','','barra-envio');msj('Ingresando su solicitud a ISgestión…','bot');
  const c=datos.contacto||'',{correo,tel}=partes(c);
  const listo=(codigo,simulado)=>{b.remove();
    msj('<b>Solicitud recibida</b><span>N° <span class="num">'+esc(codigo)+'</span> · '+esc(datos.servicio)+' en '+esc(datos.lugar)+'</span><small>Quedó en ISgestión y la revisa nuestro equipo comercial, que le escribirá al '+esc(c)+' para coordinar. Si es urgente: WhatsApp +56 9 5663 5547.</small>'+(simulado?'<small>(Maqueta: aquí no se envía nada. En innovaservi.cl llega a Cotizaciones → Solicitudes.)</small>':''),'','listo');
    const otra=document.createElement('button');otra.className='chip';otra.textContent='Hacer otra solicitud';otra.onclick=reiniciar;pie.appendChild(otra)};
  const fallo=t=>{b.remove();msj('<b>No se envió:</b> '+esc(t||'no pude conectar con el sistema.')+' Puede escribirnos por WhatsApp al +56 9 5663 5547.','bot');const o=document.createElement('button');o.className='chip prim';o.textContent='Intentar de nuevo';o.onclick=enviar;pie.appendChild(o);const k=document.createElement('button');k.className='chip';k.textContent='Corregir mi contacto';k.onclick=()=>preguntar(PASOS.findIndex(p=>p.k==='contacto'));pie.appendChild(k)};
  if(!REAL){setTimeout(()=>listo('SC-'+String(100+Math.floor(Math.random()*900)),true),lento?1500:0);return}
  fetch(ISG.url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({t:ISG.t,servicio:datos.servicio,lugar:datos.lugar,plazo:datos.cuando,detalle:datos.detalle,nombre:datos.nombre,empresa:'',telefono:tel,correo,privacidad:true,sitio_web:'',llegada:window.ISMEDIR&&ISMEDIR.llegada()})})
    .then(r=>r.json().then(j=>({ok:r.ok,j}))).then(({ok,j})=>ok&&j.ok&&j.codigo?listo(j.codigo,false):fallo(j.error)).catch(()=>fallo());
}
function reiniciar(){datos={};caja.innerHTML='';pie.innerHTML='';inicio()}
$('chat-otra').onclick=reiniciar;
let iniciado=false;const arrancar=()=>{if(iniciado)return;iniciado=true;caja.innerHTML='';inicio()};
if('IntersectionObserver' in window){const io=new IntersectionObserver(es=>{if(es[0].isIntersecting){io.disconnect();arrancar()}},{threshold:.3});io.observe($('chat'))}else arrancar();
setTimeout(()=>{if(!iniciado&&caja.childElementCount===0)msj('Hola, soy Nova. Le ayudo a pedir su cotización.','bot')},50);
})();

})();
