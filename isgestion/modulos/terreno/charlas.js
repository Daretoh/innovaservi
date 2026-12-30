// En terreno → Charlas (2026-12-29, pedido de Enzo y Jocelyn): el capataz elige una charla en el teléfono, la lee al
// grupo, marca quiénes participaron (propone a los planificados en la faena) y les manda el enlace para firmar por WhatsApp.
// Las charlas son las de Documentos preventivos (tipo charla, SST 019) y las 30 de autocuidado. Todo pasa por las funciones
// de la base (Terreno 002): el capataz no ve Prevención SST, solo las charlas que dio él. Allá queda en Registros de entrega.
import { el } from '../../core/ui/dom.js?v=6346950a';
import { icono } from '../../core/ui/iconos.js?v=6346950a';
import { boton } from '../../core/ui/tabla.js?v=6346950a';
import { avisar } from '../../core/ui/aviso.js?v=6346950a';
import { abrirFormulario } from '../../core/ui/modal.js?v=6346950a';
import { subirArchivo, eliminarArchivo, urlFirmada } from '../../core/adjuntos.js?v=6346950a';
import { enviarAFirmar } from '../../core/firmas.js?v=6346950a';
import { hoyISO, fechaLarga } from '../../core/ui/formato.js?v=6346950a';
import { faenasCercanas, datosDeFaena } from '../sst/formatos.js?v=6346950a';
import { escribirCharla, aTexto, hayBorrador, borrarBorrador } from './propia.js?v=6346950a';

const rpc = async (ctx, fn, datos = {}) => {
  const { data, error } = await ctx.api.rpc(fn, { p_empresa: ctx.empresa.id, ...datos });
  if (error) throw new Error(error.message);
  return data;
};
const puedeDar = (ctx) => ctx.puede('terreno', 'crear') || (ctx.puede('sst', 'crear') && ctx.puede('sst', 'editar'));
const conError = (fn) => async (...a) => { try { await fn(...a); } catch (e) { avisar(e.message, 'error'); } };
const alReves = (f) => String(f ?? '').split('-').reverse().join('-');
const sinTildes = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// Charlas dadas de los últimos días (las suyas, o todas para quien ve Prevención SST). Si falla, la pantalla sigue.
export async function charlasDadas(ctx) {
  try { return await rpc(ctx, 'terreno_charlas_dadas'); } catch (e) { return Object.assign([], { error: e.message }); }
}
export const puedeDarCharla = puedeDar;
// faena: { faenaId, fecha } deja elegida la faena de donde se abrió
export async function darCharla(ctx, faena = null, dadas = null) { await elegirCharla(ctx, dadas ?? await charlasDadas(ctx), faena); }
export const botonCharla = (ctx, faena, dadas, texto = 'Dar una charla', tipo = 'primario') => (puedeDar(ctx) ? boton(texto, { icono: 'megafono', tipo, onclick: conError(() => darCharla(ctx, faena, dadas)) }) : null);

export function bloqueCharlas(ctx, dadas) {
  if (dadas.error) return el('p', { class: 'texto-suave' }, `No se pudieron leer las charlas: ${dadas.error}`);
  return el('div', { class: 'ast-seccion' },
    el('p', { class: 'texto-suave texto-chico' }, 'Elige la charla, léela al grupo y marca quiénes estaban: cada uno firma desde su teléfono. Aquí quedan las de los últimos 30 días.'),
    dadas.length ? el('div', { class: 'ficha doc-grupo' }, dadas.map((d) => filaDada(ctx, d))) : el('p', { class: 'texto-suave' }, 'Todavía no hay charlas.'));
}

export function filaDada(ctx, d) {
  const faltan = d.personas.filter((p) => p.firma !== 'firmada');
  const lista = d.estado === 'firmado';
  const firmaron = d.personas.length - faltan.length;
  const ver = async () => {
    const v = window.open('', '_blank');
    try { const u = await urlFirmada(ctx.api, d.archivo, 300); if (v) v.location = u; else window.open(u, '_blank', 'noopener'); }
    catch (e) { v?.close(); avisar(e.message, 'error'); }
  };
  const quitar = () => abrirFormulario({
    titulo: 'Quitar charla', mensaje: `Se quita "${d.tema}" del ${fechaLarga(d.fecha)}. Los enlaces que mandaste dejan de servir.`, campos: [], textoGuardar: 'Quitar',
    alGuardar: async () => { await rpc(ctx, 'terreno_charla_quitar', { p_id: d.id }); avisar('Charla quitada.'); ctx.refrescar(); },
  });
  return el('div', { class: 'doc-fila' },
    el('div', { class: 'doc-nombre' }, el('strong', {}, d.tema),
      el('span', { class: 'texto-suave texto-chico' }, [fechaLarga(d.fecha), d.lugar, d.relator].filter(Boolean).join(' · ')),
      !lista && faltan.length ? el('span', { class: 'texto-suave texto-chico' }, `Falta: ${faltan.map((p) => p.nombre).join(', ')}`) : null),
    el('span', { class: `chip ${lista ? 'chip-ok' : 'chip-prox'}` }, lista ? 'Firmada' : `${firmaron} de ${d.personas.length} firmaron`),
    el('div', { class: 'doc-acciones' },
      d.archivo ? boton('Ver', { icono: 'ojo', onclick: ver }) : null,
      !lista && d.archivo && faltan.length && puedeDar(ctx) ? boton('Enviar', { icono: 'chat', onclick: conError(() => enviar(ctx, d, faltan)) }) : null,
      !lista && !firmaron && (ctx.puede('terreno', 'crear') || ctx.puede('sst', 'eliminar')) ? boton('Quitar', { icono: 'basura', onclick: quitar }) : null));
}
const enviar = (ctx, d, personas) => enviarAFirmar(ctx, { origen: 'sst_entrega', id: d.id, titulo: d.tema, personas, alTerminar: () => ctx.refrescar() });

// ---------- Elegir y leer ----------
function ventana(titulo, cuerpo, pie = []) {
  const cerrar = () => { d.close(); d.remove(); };
  const d = el('dialog', { class: 'modal', 'aria-label': titulo },
    el('header', { class: 'modal-cabecera' }, el('h2', {}, titulo),
      el('button', { type: 'button', class: 'boton-icono', 'aria-label': 'Cerrar', onclick: cerrar }, icono('cerrar'))),
    el('div', { class: 'modal-cuerpo' }, cuerpo, pie.length ? el('div', { class: 'modal-pie' }, pie) : null));
  document.body.append(d); d.showModal();
  return cerrar;
}

let plantillas = null;   // { empresa, P }: el generador pesa, se carga al abrir la primera charla
async function cargarP(ctx) {
  if (plantillas?.empresa !== ctx.empresa.id) {
    const { cargarPlantillas } = await import('../documentos/editor.js?v=6346950a');
    plantillas = { empresa: ctx.empresa.id, P: (await cargarPlantillas(ctx)).P };
  }
  return plantillas.P;
}

async function elegirCharla(ctx, dadas, faena) {
  if (!document.getElementById('sst-formatos-css')) document.head.append(el('link', { id: 'sst-formatos-css', rel: 'stylesheet', href: new URL('../sst/formatos.css?v=6346950a', import.meta.url).href }));
  const [P, propias] = await Promise.all([cargarP(ctx), rpc(ctx, 'terreno_charlas')]);
  const charlas = [
    ...propias.map((c) => ({ v: 'propia', tema: [c.codigo, c.titulo].filter(Boolean).join(' · '),
      Q: { t: c.titulo, codigo: c.codigo, version: c.version, fecha: alReves(c.fecha), sub: c.contenido.subtitulo, secciones: c.contenido.secciones } })),
    ...P.CHARLAS.map((c, i) => ({ v: `c${i + 1}`, tema: `Charla ${i + 1}: ${c.t}`, c })),
  ];
  const fila = (c) => {
    const ya = dadas.find((d) => d.tema === c.tema);
    return el('button', { type: 'button', class: 'ecal-faena', onclick: () => { cerrar(); leerCharla(ctx, P, c, faena); } }, icono('documento', { tam: 16 }),
      el('span', {}, c.tema, ya ? el('span', { class: 'texto-suave texto-chico' }, ` · dada el ${fechaLarga(ya.fecha)}`) : null));
  };
  const lista = el('div', { class: 'ecal-faenas' });
  const pintar = (t) => {
    const b = sinTildes(t); const si = charlas.filter((c) => sinTildes(c.tema).includes(b));
    const grupo = (titulo, l) => (l.length ? [el('h3', {}, titulo), ...l.map(fila)] : []);
    lista.replaceChildren(...grupo('De la empresa', si.filter((c) => c.Q)), ...grupo('Autocuidado (30 charlas)', si.filter((c) => !c.Q)));
    if (!si.length) lista.append(el('p', { class: 'texto-suave' }, 'Ninguna charla con ese nombre.'));
  };
  pintar('');
  const b = hayBorrador(ctx);
  const propia = el('button', { type: 'button', class: 'chp-entrada', onclick: () => { cerrar(); abrirPropia(ctx, P, faena); } }, icono('brillo', { tam: 22 }),
    el('span', {}, el('strong', {}, b?.texto ? 'Seguir con tu charla' : 'Hacer una charla propia'),
      el('span', { class: 'texto-suave texto-chico' }, b?.texto ? (b.tema || 'Sin tema todavía') : 'Cuenta de qué quieres hablar y la IA la escribe, o escríbela tú')));
  const cerrar = ventana('Dar una charla', [propia, el('input', { type: 'search', class: 'campo', placeholder: 'Buscar charla', 'aria-label': 'Buscar charla', oninput: (ev) => pintar(ev.target.value) }), lista]);
}

const abrirPropia = (ctx, P, faena, base = null) => escribirCharla(ctx, { faena, base, abrirVentana: ventana, seguir: (c) => leerCharla(ctx, P, c, faena) });
const PARTES = (c) => [['Introducción', c.i], ['Desarrollo', c.d], ['Ejemplo', c.e], ['Pregunta', c.p], ['Mensaje final', c.m]];

function textoCharla(c) {
  if (!c.Q) return PARTES(c.c).map(([t, x]) => el('div', {}, el('h3', {}, t), el('p', {}, x)));
  const bloque = (b) => (b.tipo === 'lista' || b.tipo === 'numerada' ? el(b.tipo === 'lista' ? 'ul' : 'ol', {}, (b.items ?? []).map((x) => el('li', {}, x)))
    : b.tipo === 'tabla' ? (b.filas ?? []).map((f) => el('p', {}, f.join(' · '))) : b.tipo === 'firmas' ? null : String(b.texto ?? '').split(/\n+/).filter(Boolean).map((t) => el('p', {}, t)));
  return (c.Q.secciones ?? []).map((s) => el('div', {}, el('h3', {}, s.titulo ?? ''), (s.bloques ?? []).map(bloque)));
}
function leerCharla(ctx, P, c, faena) {
  // Cambiarle algo: la propia vuelve a su texto; una de la lista sirve de base para una propia (la original no cambia)
  const cambiar = () => {
    cerrar();
    abrirPropia(ctx, P, faena, { tema: c.Q?.t ?? c.c.t, texto: c.propia ? c.texto : aTexto(c.Q?.secciones ?? PARTES(c.c).map(([titulo, texto]) => ({ titulo, bloques: [{ tipo: 'parrafo', texto }] }))) });
  };
  const cerrar = ventana(c.tema, textoCharla(c), [boton('Cambiarle algo', { icono: 'editar', onclick: cambiar }), boton('Registrar quiénes estaban', { icono: 'check', tipo: 'primario', onclick: conError(async () => { await registrar(ctx, P, c, faena); cerrar(); }) })]);
}

// ---------- Registrar y enviar a firmar ----------
async function registrar(ctx, P, c, faena) {
  const hoy = faena?.fecha ?? hoyISO();
  const [vinculos, yo, deHoy] = await Promise.all([rpc(ctx, 'terreno_personas'), rpc(ctx, 'terreno_yo'), faenasCercanas(ctx, { desde: hoy, hasta: hoy })]);
  const gente = new Map(vinculos.filter((v) => v.estado === 'activo').map((v) => [v.persona_id,
    { id: v.persona_id, nombre: [v.nombres, v.apellido_paterno, v.apellido_materno].filter(Boolean).join(' '), rut: v.rut ?? '', cargo: v.cargo ?? '' }]));
  const orden = [...gente.values()].sort((a, b) => a.nombre.localeCompare(b.nombre));
  const opcionesFaena = (l) => [['', l.length ? 'Elige la faena (o sin faena)' : 'Sin faenas este día'], ...l.map((f) => [f.faenaId, f.titulo])];
  const datos = new Map();   // faena|fecha → lo que propone: cliente, lugar y gente
  const deFaena = async (id, fecha) => { const k = `${id}|${fecha}`; if (!datos.has(k)) datos.set(k, await datosDeFaena(ctx, id, fecha)); return datos.get(k); };
  // Los planificados quedan marcados y arriba; el resto, abajo para agregarlo
  const marcar = (ids) => {
    const caja = document.querySelector('dialog[open] input[name="personas"]')?.closest('.checks-lista');
    if (!caja) return;
    const filas = [...caja.children].sort((a, b) => a.textContent.localeCompare(b.textContent));
    const va = (f) => ids.includes(f.querySelector('input').value);
    for (const f of filas) f.querySelector('input').checked = va(f);
    caja.replaceChildren(...filas.filter(va), ...filas.filter((f) => !va(f)));
  };
  let pedida = '';
  const alElegirFaena = async (id, fecha, poner) => {
    pedida = `${id}|${fecha}`;
    if (!id) return;
    try {
      const d = await deFaena(id, fecha);
      if (pedida !== `${id}|${fecha}`) return;   // ya eligió otra
      poner('cliente', d.cliente ?? ''); poner('lugar', d.lugar ?? '');
      marcar([...new Set([yo, ...(d.personas ?? []).map((p) => p.id)].filter((x) => gente.has(x)))]);
    } catch (e) { avisar(e.message, 'error'); }
  };
  const alCambiarFecha = async ({ valor, poner, opciones }) => {
    if (!valor) return;
    const l = await faenasCercanas(ctx, { desde: valor, hasta: valor });
    opciones('faena', opcionesFaena(l)); pedida = '';
    if (l.length === 1) { poner('faena', l[0].faenaId); alElegirFaena(l[0].faenaId, valor, poner); }
  };
  abrirFormulario({
    titulo: 'Quiénes estaban',
    mensaje: `${c.tema}. Al guardar te muestra el WhatsApp de cada uno para mandarle a firmar.`,
    campos: [
      { id: 'fecha', etiqueta: 'Fecha', tipo: 'date', valor: hoy, requerido: true, alCambiar: alCambiarFecha },
      { id: 'faena', etiqueta: 'Faena', opciones: opcionesFaena(deHoy), alCambiar: ({ valor, valores, poner }) => alElegirFaena(valor, valores.fecha, poner) },
      { id: 'cliente', etiqueta: 'Cliente' },
      { id: 'lugar', etiqueta: 'Lugar' },
      { id: 'relator', etiqueta: 'Quién dio la charla', opciones: [['', 'Elige'], ...orden.map((p) => [p.id, p.nombre])], valor: gente.has(yo) ? yo : '', requerido: true, ayuda: 'También firma la charla.' },
      { id: 'hi', etiqueta: 'Hora de inicio', tipo: 'time' },
      { id: 'hf', etiqueta: 'Hora de término', tipo: 'time' },
      { id: 'personas', etiqueta: 'Participantes', tipo: 'checks', opciones: orden.map((p) => [p.id, p.nombre]), valor: gente.has(yo) ? [yo] : [] },
      { id: 'obs', etiqueta: 'Observaciones (opcional)', tipo: 'textarea', filas: 2 },
    ],
    textoGuardar: 'Guardar y enviar a firmar',
    alGuardar: async (v) => {
      const relator = gente.get(v.relator);
      const ids = [...new Set([...v.personas, v.relator])];
      if (ids.length < 2) throw new Error('Marca quiénes participaron.');
      const personas = ids.map((id) => gente.get(id)).filter(Boolean).sort((a, b) => a.nombre.localeCompare(b.nombre));
      const id = await guardar(ctx, P, c, { ...v, relator, personas });
      avisar('Charla guardada.');
      if (c.propia) borrarBorrador(ctx);
      // La charla ya quedó guardada: si falla el envío no se vuelve a guardar, se envía desde Charlas dadas
      setTimeout(async () => {
        try {
          const d = (await rpc(ctx, 'terreno_charlas_dadas', { p_desde: v.fecha })).find((x) => x.id === id);
          await enviar(ctx, d, d.personas);
        } catch (e) { avisar(`La charla quedó guardada, pero no se pudo preparar el envío: ${e.message}. Envíala desde Charlas dadas.`, 'error'); ctx.refrescar(); }
      }, 600);
    },
  });
  // La faena de donde se abrió, o la única del día: queda elegida con su gente
  const sola = deHoy.find((f) => f.faenaId === faena?.faenaId) ?? (deHoy.length === 1 ? deHoy[0] : null);
  if (sola) {
    const s = document.querySelector('dialog[open] select[name="faena"]');
    if (s) { s.value = sola.faenaId; s.dispatchEvent(new Event('change', { bubbles: true })); }
  }
}

async function guardar(ctx, P, c, x) {
  // La hoja de siempre (Prevención SST → Charla de seguridad) con sus datos puestos
  const t = document.createElement('template');
  if (c.propia) c.Q.fecha = alReves(x.fecha);
  t.innerHTML = P.docCharla(c.Q ? 'c1' : c.v, x.personas, {}, c.Q);   // la plantilla escapa los textos
  const poner = (k, valor) => t.content.querySelectorAll(`[data-k="${k}"], [data-espejo="${k}"]`).forEach((n) => { n.textContent = valor ?? ''; });
  poner('fecha', alReves(x.fecha)); poner('hi', x.hi); poner('hf', x.hf); poner('cli', x.cliente); poner('lug', x.lugar);
  poner('rel', x.relator.nombre); poner('relc', x.relator.cargo); poner('obs', x.obs);
  // Casilla del relator sobre su línea: su sello va ahí además de en la lista
  const linea = t.content.querySelector('.asis-fir > div');
  if (linea) {
    linea.parentElement.style.marginTop = '66px';
    linea.append(el('span', { 'data-firma': x.relator.id, style: 'position:absolute;left:0;right:0;bottom:100%;height:56px' }));
  }
  const { pdfDePlantilla } = await import('../documentos/editor.js?v=6346950a');
  const bytes = await pdfDePlantilla(t.innerHTML, { titulo: c.tema, autor: ctx.empresa.razon_social });
  const modulo = ctx.puede('terreno', 'crear') ? 'terreno' : 'sst';
  const archivo = new File([bytes], `charla-${x.fecha}.pdf`, { type: 'application/pdf' });
  const { ruta } = await subirArchivo(ctx.api, { empresaId: ctx.empresa.id, modulo, archivo, tabla: 'sst_entregas', tipos: ['application/pdf'] });
  try {
    return await rpc(ctx, 'terreno_charla_guardar', { p_tema: c.tema, p_fecha: x.fecha, p_relator: x.relator.nombre, p_lugar: [x.cliente, x.lugar].filter(Boolean).join(' · '), p_archivo: ruta,
      p_contenido: [x.cliente ? `Cliente: ${x.cliente}` : '', x.lugar ? `Lugar: ${x.lugar}` : '', x.hi || x.hf ? `Horario: ${x.hi} a ${x.hf}` : '', x.obs ? `Observaciones: ${x.obs}` : ''].filter(Boolean).join('\n'),
      p_casillas: bytes.firmas ?? [], p_personas: x.personas.map((p) => p.id), p_faena: x.faena || null });
  } catch (e) { await eliminarArchivo(ctx.api, ruta).catch(() => {}); throw e; }
}
