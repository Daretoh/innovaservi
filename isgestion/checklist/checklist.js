// Checklist de carga para la cuadrilla (sin cuenta). URL: /checklist/?t=<token>
// Todo pasa por la Edge Function checklist-faena: ver, marcar, subir fotos de la carga y fotos del parte por etapa.
// Sin conexión (2026-12-01): la página queda guardada en el teléfono (sw.js) y lo que se marca o fotografía va a una
// cola (cola.js) que se envía sola, en orden, cuando vuelve la señal. Sin señal se muestra la última vista guardada.
import { el } from '../core/ui/dom.js?v=9615797d';
import { icono } from '../core/ui/iconos.js?v=9615797d';
import { comprimirFoto } from '../core/imagenes.js?v=9615797d';
import { botonesFotos } from '../core/ui/camara.js?v=9615797d';
import { pendientes, encolar, quitar, guardarVista, leerVista, conPendientes, SinSenal } from './cola.js?v=9615797d';

const raiz = document.getElementById('app');
const token = new URLSearchParams(location.search).get('t') ?? '';
const SECCIONES = [['epp', 'EPP'], ['ropa', 'Ropa de trabajo'], ['herramienta', 'Herramientas'], ['maquinaria', 'Maquinaria'], ['material', 'Materiales']];
const ROL = { op: 'Operario', cap: 'Capataz', sup: 'Supervisor', prev: 'Prevencionista' };
const ETAPAS = [['antes', 'Antes'], ['proceso', 'Proceso'], ['despues', 'Después'], ['doc', 'Registro documental'], ['terreno', 'AST / permiso de trabajo (no va al informe)']];
const FRESCA = 9 * 60_000;   // las fotos ya enviadas se ven con direcciones que vencen a los 10 minutos
let url = '';
let etapa = 'antes';

// Estado de la página
let vista = null;          // última respuesta de la función
let vistaCuando = 0;       // cuándo se obtuvo
let cola = [];             // pendientes de este link
let sinSenal = false;
let enviando = false;
let rechazo = '';          // último envío que la función rechazó (no se reintenta)
const miniaturas = new Map();   // cid → URL local de la foto por enviar

const fecha = (iso) => new Date(`${iso}T12:00`).toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long' });
const hora = (t) => String(t ?? '').slice(0, 5);
const horaDe = (ms) => new Date(ms).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

async function urlFuncion() {
  const { organizaciones } = await (await fetch('../core/config/tenants.json')).json();
  const org = Object.values(organizaciones).find((o) => o.dominios.includes(location.hostname));
  if (!org) throw new Error('Este sitio no está configurado.');
  return `${org.supabaseUrl}/functions/v1/checklist-faena`;
}

// Sin respuesta o error del servidor (5xx) = sin señal: se reintenta. Un 4xx es un rechazo con su motivo.
async function pedir(opciones) {
  let r;
  try { r = await fetch(opciones ? url : `${url}?t=${encodeURIComponent(token)}`, opciones); } catch { throw new SinSenal('Sin señal.'); }
  const d = await r.json().catch(() => ({}));
  if (r.status >= 500) throw new SinSenal(d.error ?? 'El servidor no respondió.');
  if (!r.ok) throw new Error(d.error ?? 'No se pudo enviar.');
  return d;
}

function enviarUno(x) {
  if (x.tipo === 'marcar') {
    return pedir({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ t: token, accion: 'marcar', ids: x.ids, cargado: x.cargado, cuando: x.cuando, cid: x.cid }) });
  }
  const datos = new FormData();
  datos.append('t', token); datos.append('accion', x.tipo); datos.append('cid', x.cid);
  if (x.etapa) datos.append('etapa', x.etapa);
  datos.append('foto', x.blob, x.nombre ?? 'foto.jpg');
  return pedir({ method: 'POST', body: datos });
}

// Envía la cola en orden. Se detiene al perder la señal; lo rechazado se saca y se avisa.
async function sincronizar() {
  if (enviando) return;
  enviando = true; pintar();
  let ultimo = null;
  try {
    for (;;) {
      const sig = (await pendientes(token))[0];
      if (!sig) break;
      try {
        ultimo = await enviarUno(sig);
        sinSenal = false; rechazo = '';
      } catch (e) {
        if (e instanceof SinSenal) { sinSenal = true; break; }
        rechazo = `${sig.tipo === 'marcar' ? 'Una marca' : 'Una foto'} no se pudo enviar: ${e.message}`;
      }
      await quitar(sig.cid);
      if (miniaturas.has(sig.cid)) { URL.revokeObjectURL(miniaturas.get(sig.cid)); miniaturas.delete(sig.cid); }
    }
    if (ultimo) { vista = ultimo; vistaCuando = Date.now(); guardarVista(token, ultimo); }
  } finally {
    cola = await pendientes(token).catch(() => cola);
    enviando = false; pintar();
  }
}

// Con la cola vacía, trae la faena al día (cambios de la oficina)
async function refrescar() {
  if (enviando) return;
  try {
    const d = await pedir();
    sinSenal = false; vista = d; vistaCuando = Date.now(); guardarVista(token, d); pintar();
  } catch (e) { if (e instanceof SinSenal) { sinSenal = true; pintar(); } }
}

async function agregar(x) {
  await encolar({ token, ...x });
  cola = await pendientes(token);
  pintar();
  sincronizar();
}

function miniatura(x) {
  if (!miniaturas.has(x.cid)) miniaturas.set(x.cid, URL.createObjectURL(x.blob));
  return el('span', { class: 'cl-pend-foto' }, el('img', { src: miniaturas.get(x.cid), alt: 'Foto por enviar' }), el('span', {}, 'Por enviar'));
}

// Banda de estado: sin señal, por enviar, enviando, rechazos
function banda() {
  const n = cola.length;
  if (!sinSenal && !n && !enviando && !rechazo) return null;
  const textos = [];
  if (sinSenal) textos.push(el('strong', {}, 'Sin señal.'), ' Lo que marques y fotografíes queda guardado en este teléfono y se envía solo al volver la señal.');
  if (n) textos.push(el('span', { class: 'cl-banda-n' }, enviando ? `Enviando ${n} cambio${n === 1 ? '' : 's'}…` : `${n} cambio${n === 1 ? '' : 's'} por enviar.`));
  if (sinSenal && vistaCuando) textos.push(el('span', { class: 'cl-banda-n' }, `Datos de las ${horaDe(vistaCuando)}.`));
  return el('div', { class: `cl-banda ${sinSenal ? 'sin-senal' : ''}`, role: 'status' },
    icono(sinSenal ? 'alerta' : 'reloj', { tam: 18 }),
    el('div', { class: 'cl-banda-texto' }, textos, rechazo ? el('p', { class: 'texto-error' }, rechazo) : null),
    n && !enviando ? el('button', { type: 'button', class: 'boton cl-banda-boton', onclick: () => sincronizar() }, 'Enviar ahora') : null);
}

function pintar() {
  if (!vista) return;
  const d = conPendientes(vista, cola);
  const fresca = Date.now() - vistaCuando < FRESCA;
  if (d.color) document.documentElement.style.setProperty('--empresa', d.color);
  document.title = `Checklist · ${d.faena}`;
  const total = d.items.length;
  const listos = d.items.filter((i) => i.cargado).length;

  const fila = (ids, texto, cant, cargado, quien, pendiente) => {
    const caja = el('input', { type: 'checkbox', checked: cargado });
    caja.addEventListener('change', () => agregar({ tipo: 'marcar', ids, cargado: caja.checked, cuando: new Date().toISOString() }));
    return el('label', { class: `cl-item ${cargado ? 'listo' : ''}` }, caja,
      el('span', { class: 'cl-texto' }, texto, quien ? el('span', { class: 'cl-quien' }, quien) : null,
        pendiente ? el('span', { class: 'cl-quien cl-por-enviar' }, 'Por enviar') : null),
      el('span', { class: 'cl-cant' }, cant));
  };

  const secciones = SECCIONES.map(([tipo, titulo]) => {
    const lista = d.items.filter((i) => i.tipo === tipo);
    if (!lista.length) return null;
    let filas;
    if (tipo === 'ropa') {
      const grupos = new Map();
      for (const i of lista) { const k = `${i.item}|${i.talla ?? ''}`; if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(i); }
      filas = [...grupos.values()].map((g) => fila(g.map((i) => i.id), `${g[0].item}${g[0].talla ? ` talla ${g[0].talla}` : ' (sin talla)'}`, `× ${g.length}`,
        g.every((i) => i.cargado), g.map((i) => i.persona).filter(Boolean).join(', '), g.some((i) => i.pendiente)));
    } else {
      filas = lista.map((i) => fila([i.id], i.item, `× ${i.cantidad}`, i.cargado, null, i.pendiente));
    }
    return el('section', { class: 'fp-seccion' }, el('h2', {}, `${titulo} (${lista.filter((i) => i.cargado).length}/${lista.length})`), filas);
  }).filter(Boolean);

  // Foto de la carga general (se guarda en la cola y se envía sola)
  const nFotos = d.fotos.length + d.fotosPendientes.length;
  const fotoInput = el('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true });
  const subir = el('button', { type: 'button', class: 'boton boton-primario cl-subir', onclick: () => fotoInput.click() }, icono('mas', { tam: 18 }), 'Subir foto de la carga');
  fotoInput.addEventListener('change', async () => {
    const archivo = fotoInput.files[0];
    if (!archivo) return;
    subir.disabled = true; subir.textContent = 'Guardando…';
    const foto = await comprimirFoto(archivo).catch(() => archivo);
    agregar({ tipo: 'foto', blob: foto, nombre: foto.name });
  });
  const fotosEnviadas = d.fotos.length
    ? (fresca ? d.fotos.map((u) => el('a', { href: u, target: '_blank', rel: 'noopener' }, el('img', { src: u, alt: 'Foto de la carga', loading: 'lazy' })))
      : [el('span', { class: 'cl-pend-foto cl-enviada' }, icono('camara', { tam: 22 }), el('span', {}, `${d.fotos.length} enviada${d.fotos.length === 1 ? '' : 's'}`))])
    : [];

  // La entrada animada solo la primera vez: cada marca vuelve a pintar la página
  const quieta = raiz.childElementCount > 0 && !!raiz.querySelector('.ficha-publica');
  raiz.replaceChildren(el('div', { class: `ficha-publica${quieta ? ' cl-quieta' : ''}` },
    el('header', { class: 'fp-cabecera' },
      el('span', { class: 'fp-sobre' }, `Checklist de carga · ${d.empresa}`),
      el('h1', {}, d.faena),
      el('p', {}, [d.cliente, d.sitio].filter(Boolean).join(' · ')),
      el('p', {}, `${fecha(d.fecha)}${d.hora_inicio ? ` · ${hora(d.hora_inicio)}${d.hora_fin ? `–${hora(d.hora_fin)}` : ''}` : ''}`)),
    banda(),
    el('section', { class: 'fp-seccion' },
      el('div', { class: 'fp-avance' }, el('h2', {}, `Carga: ${listos} de ${total} listos`), el('strong', {}, `${total ? Math.round((listos / total) * 100) : 0}%`)),
      el('div', { class: 'cl-progreso', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': total, 'aria-valuenow': listos },
        el('span', { style: `width:${total ? Math.round((listos / total) * 100) : 0}%` }))),
    d.cuadrilla.length ? el('section', { class: 'fp-seccion' }, el('h2', {}, 'Cuadrilla'),
      d.cuadrilla.map((c) => el('p', { class: 'cl-dato' }, `${c.nombre} · ${ROL[c.rol] ?? ''}`))) : null,
    d.tareas.length ? el('section', { class: 'fp-seccion' }, el('h2', {}, 'Tareas'), el('ol', {}, d.tareas.map((t) => el('li', {}, t)))) : null,
    secciones.length ? secciones : el('section', { class: 'fp-seccion' }, el('p', { class: 'texto-suave' }, 'Todavía no hay nada en el checklist.')),
    el('section', { class: 'fp-seccion' },
      el('h2', {}, `Foto de la carga general (${nFotos}/${d.max_fotos})`),
      nFotos ? el('div', { class: 'cl-fotos' }, fotosEnviadas, d.fotosPendientes.map(miniatura)) : null,
      nFotos < d.max_fotos ? subir : null, fotoInput),
    d.reporte ? seccionInforme(d.reporte, d.reportePendiente, fresca) : null,
    el('p', { class: 'texto-suave texto-chico' }, `Link válido hasta el ${new Date(`${d.vence}T12:00`).toLocaleDateString('es-CL')}. ${d.empresa}.`)));
}

function pantallaError(texto) {
  raiz.replaceChildren(el('main', { class: 'pantalla-centro' }, el('h1', {}, 'Checklist de carga'), el('p', { class: 'texto-error' }, texto)));
}

async function iniciar() {
  // La página queda guardada para abrirla sin señal (solo con https o en local)
  navigator.serviceWorker?.register('sw.js').catch(() => null);
  try { url = await urlFuncion(); } catch (e) { pantallaError(e.message); return; }
  cola = await pendientes(token).catch(() => []);
  const guardada = await leerVista(token);
  try {
    // Con cambios por enviar se muestra primero lo guardado y se envía; la respuesta trae la faena al día
    if (cola.length && guardada) { vista = guardada.d; vistaCuando = guardada.cuando; pintar(); sincronizar(); }
    else { vista = await pedir(); vistaCuando = Date.now(); guardarVista(token, vista); pintar(); if (cola.length) sincronizar(); }
  } catch (e) {
    if (!(e instanceof SinSenal)) { pantallaError(e.message); return; }
    sinSenal = true;
    if (!guardada) { pantallaError('Sin señal, y este link todavía no se ha abierto en este teléfono. Ábrelo una vez con señal para tenerlo disponible en terreno.'); return; }
    vista = guardada.d; vistaCuando = guardada.cuando; pintar();
  }
  // Reintentos: al volver la señal, al volver a la página y cada 20 s
  addEventListener('online', () => (cola.length ? sincronizar() : refrescar()));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') (cola.length ? sincronizar() : refrescar()); });
  setInterval(() => { if (cola.length && !enviando) sincronizar(); else if (sinSenal) refrescar(); }, 20_000);
}

iniciar();

// Fotos para el parte de trabajo: se elige la etapa y se guardan en la cola (varias a la vez, achicadas antes)
function seccionInforme(r, pendientesInforme, fresca) {
  const titulo = el('h2', {}, `Fotos para el informe (${r.fotos.length + pendientesInforme.length})`);
  if (r.confirmado) {
    return el('section', { class: 'fp-seccion' }, titulo, el('p', { class: 'texto-suave' }, 'El informe de esta faena ya fue confirmado. Si falta una foto, avisa a quien lo prepara.'));
  }
  const nombre = (k) => ETAPAS.find(([v]) => v === k)[1];
  const quedan = Math.max(0, r.max - r.fotos.length - pendientesInforme.length);
  const progreso = el('p', { class: 'texto-suave texto-chico', 'aria-live': 'polite' });
  // Cámara: varias fotos seguidas sin salir de la página; Galería: varias ya tomadas. Se guardan y se envían solas.
  const guardar = async (lista) => {
    const archivos = lista.slice(0, quedan);
    if (!archivos.length) return;
    botones.camara.disabled = true; botones.galeria.disabled = true;
    for (const [i, a] of archivos.entries()) {
      progreso.textContent = `Guardando ${i + 1} de ${archivos.length} (${nombre(etapa)})…`;
      const foto = await comprimirFoto(a).catch(() => a);
      await encolar({ token, tipo: 'reporte', etapa, blob: foto, nombre: foto.name });
    }
    cola = await pendientes(token);
    pintar();
    sincronizar();
  };
  const botones = botonesFotos({ alElegir: guardar, titulo: () => `Fotos: ${nombre(etapa)}`, textoListo: 'Guardar', claseBoton: 'boton cl-foto', max: quedan, textoGaleria: 'Galería' });
  const etapas = el('div', { class: 'segmento cl-etapas', role: 'group', 'aria-label': 'Etapa de las fotos' },
    ETAPAS.map(([v, t]) => el('button', { type: 'button', 'aria-pressed': String(etapa === v), onclick: (ev) => {
      etapa = v;
      etapas.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === ev.currentTarget)));
    } }, t)));
  const grupos = ETAPAS.map(([v, t]) => {
    const fotos = r.fotos.filter((f) => f.etapa === v);
    const porEnviar = pendientesInforme.filter((x) => x.etapa === v);
    if (!fotos.length && !porEnviar.length) return null;
    const enviadas = fresca
      ? fotos.map((f) => el('a', { href: f.url, target: '_blank', rel: 'noopener' }, el('img', { src: f.url, alt: `Foto ${t}`, loading: 'lazy' })))
      : (fotos.length ? [el('span', { class: 'cl-pend-foto cl-enviada' }, icono('camara', { tam: 22 }), el('span', {}, `${fotos.length} enviada${fotos.length === 1 ? '' : 's'}`))] : []);
    return el('div', {}, el('h3', { class: 'cl-etapa-titulo' }, `${t} (${fotos.length + porEnviar.length})`),
      el('div', { class: 'cl-fotos' }, enviadas, porEnviar.map(miniatura)));
  });
  return el('section', { class: 'fp-seccion' }, titulo,
    el('p', { class: 'texto-suave texto-chico' }, 'Elige la etapa y toca Cámara: saca todas las fotos seguidas y toca Guardar. Galería agrega varias ya tomadas. Se envían solas al parte de trabajo, también si ahora no hay señal.'),
    etapas, grupos, quedan ? el('div', { class: 'fotos-botones cl-botones' }, botones.camara, botones.galeria) : el('p', { class: 'texto-suave' }, 'Se alcanzó el máximo de fotos por el link.'), progreso);
}
