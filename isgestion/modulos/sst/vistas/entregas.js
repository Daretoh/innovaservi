// Registros de entrega (capacitación, charla, EPP, PTS): se arma la lista, se imprime para firmar y
// se sube el escaneo; al subirlo, cada persona queda con el documento de RRHH entregado.
import { el } from '../../../core/ui/dom.js?v=53b87a42';
import { boton } from '../../../core/ui/tabla.js?v=53b87a42';
import { abrirFormulario } from '../../../core/ui/modal.js?v=53b87a42';
import { fechaLarga, hoyISO, sumarDias } from '../../../core/ui/formato.js?v=53b87a42';
import { icono } from '../../../core/ui/iconos.js?v=53b87a42';
import { urlFirmada } from '../../../core/adjuntos.js?v=53b87a42';
import { TIPOS_ENTREGA, nombreDe, cargarPersonas } from '../datos.js?v=53b87a42';
import { cargarDestinos, agrupar } from '../acreditacion.js?v=53b87a42';

// Solo lo que falta firmar (2026-12-22, pedido de Enzo): lo firmado ya está en la ficha de cada trabajador y en su
// acreditación, así que sale de la lista ('firmado' lo abre con sus filtros). Lo que lleva más de DIAS_VIEJA días sin
// firmar queda plegado abajo, para insistir o eliminarlo.
let filtro = 'pendiente';
const DIAS_VIEJA = 14;
const nombreTipo = nombreDe(TIPOS_ENTREGA);

// "Casco de seguridad 2", "Guantes; 3" o "Lentes x 1" → { item, cantidad }
export const leerItems = (texto) => texto.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
  const m = l.match(/^(.*?)[\s;,x×]+(\d+)$/i);
  return m ? { item: m[1].trim(), cantidad: Number(m[2]) } : { item: l, cantidad: 1 };
});

// Tipos de documento de RRHH (de la empresa) que una entrega puede marcar
export async function tiposRrhh(ctx) {
  if (!ctx.puede('rrhh', 'ver')) return [];
  const { data } = await ctx.api.from('rrhh_tipos_doc').select('slug, nombre, vence').eq('empresa_id', ctx.empresa.id)
    .eq('ambito', 'empresa').eq('activo', true).order('orden');
  return data ?? [];
}

// Lista ordenada (2026-12-18, pedido de Enzo con maqueta): buscador y filtros (tipo, mandante, estado, fecha) para dejar
// solo lo que sirve, pestañas por clase (PTS, Capacitaciones, Otros) y, en pantallas anchas, el detalle del elegido a la
// derecha (trabajadores, firma y PDF de cada uno). Los filtros quedan mientras se navega.
const F = { texto: '', tipo: '', mandante: '', fecha: '', clase: 'todos', elegido: null, viejas: false };
const CLASES = [['todos', 'Todos'], ['pts', 'PTS'], ['cap', 'Capacitaciones'], ['otros', 'Otros']];
const FECHAS = [['', 'Todas'], ['30', 'Últimos 30 días'], ['90', 'Últimos 3 meses'], ['365', 'Último año'], ['anio', 'Este año']];
const normal = (x) => String(x ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function css() {
  if (!document.getElementById('sst-entregas-css')) document.head.append(el('link', { id: 'sst-entregas-css', rel: 'stylesheet', href: new URL('../entregas.css?v=53b87a42', import.meta.url).href }));
}
// Clase de una fila: PTS, capacitación (charla, capacitación, registro de capacitación) u otra (EPP, IRL, matrices…)
function claseDe(g) {
  const t = normal(g.doc ? `${g.doc.codigo} ${g.doc.nombre}` : `${g.primero.tipo} ${g.primero.tema}`);
  if (g.doc ? /\bpts\b|procedimiento de trabajo/.test(t) : g.primero.tipo === 'pts') return 'pts';
  if (g.doc ? /capacitacion|charla|induccion/.test(t) : ['capacitacion', 'charla'].includes(g.primero.tipo)) return 'cap';
  return 'otros';
}
const ICONO_CLASE = { pts: 'documento', cap: 'birrete', otros: 'escudo' };
const tipoFila = (g) => (g.doc ? 'individual' : g.primero.tipo);
const TIPOS_FILTRO = [['', 'Todos'], ['individual', 'Entrega individual'], ...TIPOS_ENTREGA];

export default async function vista(ctx) {
  css();
  const [res, dest, personas] = await Promise.all([
    ctx.api.from('sst_entregas').select('id, tipo, tema, fecha, relator, estado, archivo, tipo_doc, lote_id, acr_tercero_id, acr_sitio_id, documentos, sst_entrega_personas(persona_id, cargo)')
      .eq('empresa_id', ctx.empresa.id).is('deleted_at', null).order('fecha', { ascending: false }).order('created_at').limit(500),
    cargarDestinos(ctx).catch(() => null),
    cargarPersonas(ctx, { todas: true }).catch(() => ({ de: new Map() })),
  ]);
  if (res.error) throw res.error;
  // Una fila por documento: una entrega individual (lote, un registro por trabajador) se abre en sus documentos, cada uno
  // con quiénes lo recibieron y cuántos lo firmaron; los registros grupales (charla, capacitación…) son una fila
  const filasDe = (g) => g.lote && g.documentos.length
    ? g.documentos.map((d) => ({ ...g, doc: d, clave: `${g.clave}|${d.clave}`, personas: d.total, firmados: d.firmados, total: d.total, estado: d.firmados === d.total ? 'firmado' : 'pendiente' }))
    : [{ ...g, doc: null, ...(g.lote || g.estado === 'firmado' || !g.personas ? {} : { firmaron: firmaron.get(g.primero.id) ?? new Set(), firmados: firmaron.get(g.primero.id)?.size ?? 0, total: g.personas }) }];
  // En un registro grupal (charla, PTS de varios) quién firmó sale de sus enlaces: sin esto se vería 0 firmas hasta el final
  const abiertos = res.data.filter((r) => r.estado !== 'firmado' && !r.lote_id).map((r) => r.id);
  const firmaron = new Map();
  if (abiertos.length) {
    const { data: sol } = await ctx.api.from('firma_solicitudes').select('entrega_id, persona_id').eq('empresa_id', ctx.empresa.id).eq('estado', 'firmada').in('entrega_id', abiertos);
    for (const s of sol ?? []) firmaron.set(s.entrega_id, (firmaron.get(s.entrega_id) ?? new Set()).add(s.persona_id));
  }
  const todas = agrupar(res.data).flatMap(filasDe).map((g) => ({ ...g, clase: claseDe(g) }));
  const paraDe = (g) => (g.acr === 'varias' ? 'Varias acreditaciones' : g.acr ? dest?.texto(...g.acr.split('|')) ?? '' : '');
  const nombreFila = (g) => (g.doc ? g.doc.nombre : g.primero.tema);
  const codigoFila = (g) => (g.doc?.codigo || '');

  const nombresFila = (g) => (g.doc ? g.doc.items.map((i) => i.r.sst_entrega_personas?.[0]?.persona_id) : (g.primero.sst_entrega_personas ?? []).map((x) => x.persona_id))
    .map((id) => personas.de.get(id)?.nombre ?? '').join(' ');
  // Filtros (todo menos la clase, que tiene sus pestañas con la cuenta de lo filtrado)
  const hoy = hoyISO();
  const desdeFecha = F.fecha === 'anio' ? `${hoy.slice(0, 4)}-01-01` : F.fecha ? sumarDias(hoy, -Number(F.fecha)) : null;
  const enFirmados = filtro === 'firmado';
  const filtradas = !enFirmados ? todas.filter((g) => g.estado === 'pendiente') : todas.filter((g) => (!F.texto || normal(`${codigoFila(g)} ${nombreFila(g)} ${paraDe(g)} ${g.primero.relator ?? ''} ${nombresFila(g)}`).includes(normal(F.texto)))
    && (!F.tipo || tipoFila(g) === F.tipo)
    && (!F.mandante || (F.mandante === '-' ? !g.acr : String(g.acr ?? '').startsWith(`${F.mandante}|`)))
    && g.estado === 'firmado'
    && (!desdeFecha || g.fecha >= desdeFecha));
  const data = !enFirmados ? filtradas : filtradas.filter((g) => F.clase === 'todos' || g.clase === F.clase);
  const elegido = data.find((g) => g.clave === F.elegido) ?? (filtro === 'firmado' ? data[0] : data.find((g) => g.fecha >= sumarDias(hoy, -DIAS_VIEJA))) ?? null;

  // ---- Acciones de la cabecera
  const acciones = [];
  const nuevoRegistro = async () => {
    if (!ctx.puede('documentos', 'ver')) { nuevo(ctx); return; }
    const { elegirRegistro } = await import('../../documentos/elegir.js?v=53b87a42');
    elegirRegistro(ctx, { libre: () => nuevo(ctx) });
  };
  // ZIP de las entregas que se ven (con los filtros puestos): una carpeta por trabajador, partes de 19 MB
  if (enFirmados && data.length) acciones.push(boton('Descargar ZIP', { icono: 'descargar', title: 'Las entregas de esta lista, en partes de hasta 19 MB para adjuntar en Outlook', onclick: async (ev) => {
    const b = ev.currentTarget;
    const { descargarEntregasZip } = await import('../zip.js?v=53b87a42');
    await descargarEntregasZip(ctx, [...new Set(data.flatMap((g) => g.registros.map((r) => r.id)))], { nombre: 'Registros firmados', boton: b });
  } }));
  // Un solo enlace por persona con todo lo que tiene por firmar (Núcleo 037)
  if (ctx.puede('sst', 'editar') && todas.some((g) => g.estado === 'pendiente')) acciones.push(boton('Enviar a firmar por persona', { icono: 'chat', title: 'Un solo enlace por WhatsApp a cada persona con todo lo que le falta firmar', onclick: async () => {
    const { enviarPorPersona } = await import('../../../core/firmas.js?v=53b87a42');
    try { await enviarPorPersona(ctx, { alTerminar: () => ctx.refrescar() }); } catch (err) { const { avisar } = await import('../../../core/ui/aviso.js?v=53b87a42'); avisar(err.message, 'error'); }
  } }));
  if (ctx.puede('sst', 'crear')) acciones.push(boton('Nueva entrega', { icono: 'mas', tipo: 'primario', onclick: nuevoRegistro }));

  // ---- Barra de filtros
  const sel = (id, etiqueta, opciones, valor, cambiar) => {
    const s = el('select', { class: 'campo', id, 'aria-label': etiqueta, 'data-nativo': '' }, opciones.map(([v, t]) => el('option', { value: v, selected: v === valor }, t)));
    s.addEventListener('change', () => { cambiar(s.value); ctx.refrescar(); });
    return el('label', { class: 'en-filtro' }, el('span', {}, `${etiqueta}:`), s);
  };
  // Por mandante (todos sus lugares juntos)
  const mandantes = [...new Set(todas.map((g) => g.acr).filter((x) => x && x !== 'varias').map((x) => x.split('|')[0]))]
    .map((t) => [t, dest?.texto(t, null) || 'Mandante']).sort((a, b) => a[1].localeCompare(b[1]));
  const buscar = el('input', { class: 'campo', type: 'search', placeholder: 'Buscar documento, trabajador o mandante…', value: F.texto, 'aria-label': 'Buscar' });
  let reloj = null;
  buscar.addEventListener('input', () => { clearTimeout(reloj); reloj = setTimeout(() => { F.texto = buscar.value; ctx.refrescar(); }, 300); });
  const hayFiltros = F.texto || F.tipo || F.mandante || F.fecha;
  const barra = el('div', { class: 'en-barra' },
    el('label', { class: 'en-buscar' }, icono('buscar', { tam: 16 }), buscar),
    sel('en-tipo', 'Tipo', TIPOS_FILTRO, F.tipo, (v) => { F.tipo = v; }),
    sel('en-mandante', 'Mandante', [['', 'Todos'], ['-', 'Sin asignar'], ...mandantes], F.mandante, (v) => { F.mandante = v; }),
    sel('en-fecha', 'Fecha', FECHAS, F.fecha, (v) => { F.fecha = v; }),
    hayFiltros ? el('button', { type: 'button', class: 'enlace texto-chico', onclick: () => { Object.assign(F, { texto: '', tipo: '', mandante: '', fecha: '' }); ctx.refrescar(); } }, 'Quitar filtros') : null);

  // ---- Pestañas por clase, con cuántas hay con los filtros puestos
  const pestanas = el('div', { class: 'en-clases', role: 'tablist' }, CLASES.map(([v, t]) => {
    const n = v === 'todos' ? filtradas.length : filtradas.filter((g) => g.clase === v).length;
    return el('button', { type: 'button', role: 'tab', class: `en-clase${F.clase === v ? ' activa' : ''}`, 'aria-selected': String(F.clase === v), onclick: () => { F.clase = v; F.elegido = null; ctx.refrescar(); } }, `${t} (${n})`);
  }));

  const enlace = (g) => g.doc ? ctx.ruta('sst.lote', { id: g.lote, doc: g.doc.clave }) : g.lote ? ctx.ruta('sst.lote', { id: g.lote }) : ctx.ruta('sst.entrega', { id: g.primero.id });
  const chipEstado = (g) => el('span', { class: `chip ${g.estado === 'firmado' ? 'chip-ok' : 'chip-prox'}` }, g.estado === 'firmado' ? 'Firmado' : g.firmados ? `Faltan ${g.total - g.firmados}` : 'Por firmar');
  // Quiénes (2026-12-18, Enzo: ver el nombre en la fila) y el PDF de cada fila para bajarlo directo
  const personasDe = (g) => (g.doc ? g.doc.items.map((i) => i.r.sst_entrega_personas?.[0]?.persona_id) : (g.primero.sst_entrega_personas ?? []).map((x) => x.persona_id))
    .filter(Boolean).map((id) => personas.de.get(id)?.nombre ?? 'Persona');
  // En lo pendiente interesa a quién le falta; en lo firmado, quiénes son
  const faltan = (g) => (g.doc ? g.doc.items.filter((i) => !i.firmado).map((i) => i.r.sst_entrega_personas?.[0]?.persona_id)
    : (g.primero.sst_entrega_personas ?? []).map((x) => x.persona_id).filter((id) => !g.firmaron?.has(id))).filter(Boolean).map((id) => personas.de.get(id)?.nombre ?? 'Persona');
  const dias = (g) => Math.round((new Date(`${hoy}T12:00`) - new Date(`${g.fecha}T12:00`)) / 864e5);
  const quienes = (g) => { const n = g.estado === 'pendiente' ? faltan(g) : personasDe(g); return n.length > 2 ? `${n.slice(0, 2).join(', ')} y ${n.length - 2} más` : n.join(' y '); };
  const subtitulo = (g) => [codigoFila(g), g.doc ? 'Entrega individual' : nombreTipo[g.primero.tipo], g.estado === 'pendiente' && dias(g) > 0 ? `hace ${dias(g)} día${dias(g) === 1 ? '' : 's'}` : fechaLarga(g.fecha), paraDe(g)].filter(Boolean).join(' · ');
  const archivosDe = (g) => (g.doc ? g.doc.items.map((i) => ({ ruta: i.d.archivo_firmado || i.d.archivo, quien: personas.de.get(i.r.sst_entrega_personas?.[0]?.persona_id)?.nombre }))
    : [{ ruta: g.primero.archivo, quien: personasDe(g).length === 1 ? personasDe(g)[0] : '' }]).filter((x) => x.ruta);
  const bajar = async (ev, g) => {
    ev.preventDefault(); ev.stopPropagation();
    const b = ev.currentTarget; const lista = archivosDe(g);
    if (!lista.length) return;
    b.disabled = true;
    try {
      if (lista.length > 1) {
        const { descargarEntregasZip } = await import('../zip.js?v=53b87a42');
        const { claveDoc } = await import('../acreditacion.js?v=53b87a42');
        await descargarEntregasZip(ctx, g.doc.items.map((i) => i.r.id), { nombre: `${nombreFila(g)}`, soloDoc: (d) => claveDoc(d) === g.doc.clave, boton: b });
        return;
      }
      const res = await fetch(await urlFirmada(ctx.api, lista[0].ruta, 300));
      if (!res.ok) throw new Error('No se pudo bajar el PDF.');
      const nombre = `${nombreFila(g)}${lista[0].quien ? ` - ${lista[0].quien}` : ''}`.replace(/[\\/:*?"<>|]+/g, '-').slice(0, 150);
      const a = el('a', { href: URL.createObjectURL(await res.blob()), download: `${nombre}.pdf` });
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    } catch (e) { const { avisar } = await import('../../../core/ui/aviso.js?v=53b87a42'); avisar(e.message, 'error'); }
    finally { b.disabled = false; }
  };
  // En el teléfono la fila abre la entrega; en pantallas anchas la elige y el detalle se ve al lado
  const ancho = matchMedia('(min-width: 1100px)').matches;
  const lista = (items) => el('div', { class: 'en-lista ficha' }, items.map((g) => {
    const contenido = [
      el('span', { class: 'en-ico' }, icono(ICONO_CLASE[g.clase], { tam: 20 })),
      el('span', { class: 'en-nombre' }, el('strong', {}, nombreFila(g)), quienes(g) ? el('span', { class: 'en-quien' }, quienes(g)) : null, el('span', { class: 'texto-suave texto-chico' }, subtitulo(g))),
      chipEstado(g),
      el('span', { class: 'en-cuenta' }, `${g.firmados}/${g.total}`),
      archivosDe(g).length ? el('span', { class: 'boton-icono en-pdf', role: 'button', tabindex: '0', title: archivosDe(g).length > 1 ? 'Descargar los PDF (ZIP)' : 'Descargar el PDF', 'aria-label': 'Descargar PDF', onclick: (ev) => bajar(ev, g) }, icono('descargar', { tam: 16 })) : el('span'),
      icono('derecha', { tam: 16 })];
    return ancho
      ? el('button', { type: 'button', class: `en-fila${elegido?.clave === g.clave ? ' elegida' : ''}`, onclick: () => { F.elegido = g.clave; ctx.refrescar(); } }, contenido)
      : el('a', { class: 'en-fila', href: enlace(g) }, contenido);
  }));
  const vacio = (t) => el('div', { class: 'en-lista ficha' }, el('p', { class: 'texto-suave en-vacio' }, t));
  const viejas = enFirmados ? [] : data.filter((g) => dias(g) > DIAS_VIEJA);
  const recientes = data.filter((g) => !viejas.includes(g));
  const plegadas = viejas.length ? el('details', { class: 'en-viejas', open: F.viejas },
    el('summary', {}, icono('reloj', { tam: 16 }), el('span', {}, el('strong', {}, `${viejas.length} sin firmar hace más de ${DIAS_VIEJA} días`), el('span', { class: 'texto-suave texto-chico' }, 'Ábrelas para reenviar, dejar solo a quienes firmaron o eliminarlas')), icono('abajo', { tam: 16 })),
    lista(viejas)) : null;
  plegadas?.addEventListener('toggle', () => { F.viejas = plegadas.open; });
  const filas = enFirmados ? (data.length ? lista(data) : vacio(hayFiltros ? 'Nada con estos filtros.' : 'Aún no hay registros firmados.'))
    : el('div', { class: 'en-columna' }, recientes.length ? lista(recientes) : vacio(viejas.length ? 'Nada nuevo por firmar.' : 'Todo firmado.'), plegadas);

  const cuerpo = ancho && elegido ? el('div', { class: 'en-dos' }, filas, detalle(ctx, elegido, { personas, para: paraDe(elegido), enlace: enlace(elegido), chipEstado, codigo: codigoFila(elegido), nombre: nombreFila(elegido) })) : filas;
  const cambiar = (v) => { filtro = v; F.elegido = null; F.clase = 'todos'; ctx.refrescar(); };
  const nFirmados = todas.filter((g) => g.estado === 'firmado').length;
  return el('section', { class: 'listado' },
    enFirmados ? el('button', { type: 'button', class: 'enlace en-atras', onclick: () => cambiar('pendiente') }, icono('volver', { tam: 16 }), 'Por firmar') : null,
    el('header', { class: 'listado-cabecera' },
      el('div', {}, el('h1', {}, enFirmados ? 'Registros firmados' : 'Entregas por firmar'),
        el('p', { class: 'texto-suave' }, enFirmados ? 'Todo lo que ya se firmó, para buscarlo o descargarlo.' : 'Solo lo que falta firmar. Al firmarse sale de aquí y queda en la ficha del trabajador y en su acreditación.')),
      el('div', { class: 'listado-acciones' }, acciones)),
    enFirmados ? [barra, pestanas] : null, cuerpo,
    !enFirmados && nFirmados ? el('button', { type: 'button', class: 'enlace en-atras', onclick: () => cambiar('firmado') }, icono('buscar', { tam: 16 }), `Buscar en lo ya firmado (${nFirmados})`) : null,
    el('p', { class: 'texto-suave texto-chico' }, 'Se firma por WhatsApp (o se imprime y se sube el escaneo). Cada persona que firma queda con el registro en su ficha de RRHH. En una entrega individual cada documento es una fila.'));
}

// Detalle del elegido: datos, trabajadores con su firma y PDF, y acciones
function detalle(ctx, g, { personas, para, enlace, chipEstado, codigo, nombre }) {
  const persona = (r, pid = r.sst_entrega_personas?.[0]?.persona_id) => {
    const p = personas.de.get(pid) ?? { nombre: 'Persona' };
    return { ...p, cargo: r.sst_entrega_personas?.find((x) => x.persona_id === pid)?.cargo ?? p.cargo };
  };
  // Filas: en un documento de lote, un trabajador por registro; en un registro grupal, sus participantes
  const filas = g.doc
    ? g.doc.items.map(({ r, d, firmado }) => ({ p: persona(r), fecha: r.fecha, ruta: d.archivo_firmado || d.archivo, firmado }))
    : (g.primero.sst_entrega_personas ?? []).map((x) => ({ p: persona(g.primero, x.persona_id), fecha: g.primero.fecha, ruta: g.primero.archivo, firmado: g.primero.estado === 'firmado' || !!g.firmaron?.has(x.persona_id) }));
  filas.sort((a, b) => (a.firmado === b.firmado ? 0 : a.firmado ? 1 : -1) || a.p.nombre.localeCompare(b.p.nombre));
  const ver = async (ruta) => {
    const v = window.open('', '_blank');
    try { const u = await urlFirmada(ctx.api, ruta, 300); if (v) v.location = u; else window.open(u, '_blank', 'noopener'); }
    catch (e) { v?.close(); const { avisar } = await import('../../../core/ui/aviso.js?v=53b87a42'); avisar(e.message, 'error'); }
  };
  const dato = (ico, valor, etiqueta) => el('div', { class: 'en-dato' }, icono(ico, { tam: 20 }), el('div', {}, el('strong', {}, valor), el('span', { class: 'texto-suave texto-chico' }, etiqueta)));
  const ids = g.doc ? g.doc.items.map((i) => i.r.id) : g.registros.map((r) => r.id);
  return el('div', { class: 'en-detalle ficha' },
    el('div', { class: 'en-det-cab' },
      el('div', {}, el('h2', {}, nombre), el('p', { class: 'texto-suave texto-chico' }, [codigo, g.doc ? 'Entrega individual' : nombreTipo[g.primero.tipo], g.primero.relator ? `Relator: ${g.primero.relator}` : null].filter(Boolean).join(' · '))),
      chipEstado(g)),
    el('div', { class: 'en-datos' },
      dato('users', String(filas.length), filas.length === 1 ? 'Trabajador' : 'Trabajadores'),
      dato('lapiz', `${g.firmados}/${g.total}`, 'Firmas'),
      dato('calendario', fechaLarga(g.fecha), 'Fecha de entrega'),
      dato('building', para || 'Sin asignar', 'Mandante')),
    el('h3', {}, 'Trabajadores'),
    filas.length ? el('div', { class: 'tabla-contenedor' }, el('table', { class: 'tabla en-tabla' },
      el('thead', {}, el('tr', {}, ['Trabajador', 'Cargo', 'PDF', 'Estado'].map((t) => el('th', {}, t)))),
      el('tbody', {}, filas.map((f) => el('tr', {},
        el('td', {}, f.p.nombre), el('td', {}, f.p.cargo ?? ''),
        el('td', {}, f.ruta ? el('button', { type: 'button', class: 'boton-icono', title: f.firmado ? 'Ver firmado' : 'Ver PDF', 'aria-label': `PDF de ${f.p.nombre}`, onclick: () => ver(f.ruta) }, icono('documento', { tam: 16 })) : ''),
        el('td', {}, el('span', { class: `chip ${f.firmado ? 'chip-ok' : 'chip-prox'}` }, f.firmado ? 'Firmado' : 'Por firmar'))))))) : el('p', { class: 'texto-suave texto-chico' }, 'Sin participantes.'),
    el('div', { class: 'en-det-acciones' },
      el('a', { class: 'boton boton-secundario', href: enlace }, icono('ojo', { tam: 16 }), 'Abrir'),
      boton('Descargar firmas (ZIP)', { icono: 'descargar', onclick: async (ev) => {
        const b = ev.currentTarget;
        const { descargarEntregasZip } = await import('../zip.js?v=53b87a42');
        const { claveDoc } = await import('../acreditacion.js?v=53b87a42');
        await descargarEntregasZip(ctx, ids, { nombre: `${codigo || nombre} ${fechaLarga(g.fecha)}`, soloDoc: g.doc ? (d) => claveDoc(d) === g.doc.clave : null, boton: b });
      } })));
}

async function nuevo(ctx) {
  const [personas, tipos] = await Promise.all([cargarPersonas(ctx), tiposRrhh(ctx)]);
  abrirFormulario({
    titulo: 'Nuevo registro de entrega',
    campos: [
      { id: 'tipo', etiqueta: 'Tipo', opciones: TIPOS_ENTREGA, valor: 'capacitacion' },
      { id: 'tema', etiqueta: 'Tema', requerido: true, ayuda: 'Ej.: Primeros auxilios, Entrega de EPP de invierno, PTS trabajo en altura.' },
      { id: 'fecha', etiqueta: 'Fecha', tipo: 'date', requerido: true, valor: hoyISO() },
      { id: 'relator', etiqueta: 'Relator o responsable' },
      { id: 'duracion', etiqueta: 'Duración', ayuda: 'Ej.: 1 hora.' },
      { id: 'contenido', etiqueta: 'Contenido o instrucciones (una línea por punto)', tipo: 'textarea' },
      { id: 'items', etiqueta: 'Solo EPP: elementos entregados (uno por línea, con cantidad al final)', tipo: 'textarea', ayuda: 'Ej.: Casco de seguridad 1' },
      { id: 'tipo_doc', etiqueta: 'Documento de RRHH que marca al subir el registro firmado', opciones: [['', 'Ninguno'], ...tipos.map((t) => [t.slug, t.nombre])] },
      { id: 'vence', etiqueta: 'Vencimiento del documento (si aplica)', tipo: 'date' },
      { id: 'personas', etiqueta: 'Participantes', tipo: 'checks', opciones: personas.lista.map((p) => [p.id, `${p.nombre}${p.cargo ? ` · ${p.cargo}` : ''}`]) },
    ],
    textoGuardar: 'Crear',
    alGuardar: async (v) => {
      if (!v.personas.length) throw new Error('Marca al menos un participante.');
      const tipoDoc = tipos.find((t) => t.slug === v.tipo_doc);
      if (tipoDoc?.vence && !v.vence) throw new Error(`"${tipoDoc.nombre}" vence: indica la fecha de vencimiento.`);
      const { data, error } = await ctx.api.from('sst_entregas').insert({
        empresa_id: ctx.empresa.id, tipo: v.tipo, tema: v.tema.trim(), fecha: v.fecha, relator: v.relator.trim() || null, duracion: v.duracion.trim() || null,
        contenido: v.contenido.trim() || null, items: v.tipo === 'epp' ? leerItems(v.items) : [], tipo_doc: v.tipo_doc || null, vence: v.vence || null,
      }).select('id').single();
      if (error) throw new Error(error.message);
      const { error: e2 } = await ctx.api.from('sst_entrega_personas').insert(v.personas.map((id) => ({
        entrega_id: data.id, empresa_id: ctx.empresa.id, persona_id: id, cargo: personas.de.get(id)?.cargo ?? null,
      })));
      if (e2) throw new Error(e2.message);
      location.hash = ctx.ruta('sst.entrega', { id: data.id });
    },
  });
}
