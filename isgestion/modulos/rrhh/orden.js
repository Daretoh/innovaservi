// Trabajadores ordenado (2026-12-22, pedido de Enzo): lista en filas por tipo de vínculo y ficha con resumen y
// documentos por tipo.
import { el } from '../../core/ui/dom.js?v=611b4517';
import { icono } from '../../core/ui/iconos.js?v=611b4517';
import { hoyISO, fechaLarga, telefono } from '../../core/ui/formato.js?v=611b4517';
import { avisar } from '../../core/ui/aviso.js?v=611b4517';
import { urlFirmada } from '../../core/adjuntos.js?v=611b4517';
import { estadoDoc, chipEstado, nombreCompleto, avatar, nivel } from './datos.js?v=611b4517';
import { mismoNombre } from './firmados.js?v=611b4517';
import { lineaTarjeta } from './actividad.js?v=611b4517';

const fecha = (d) => new Date(`${d}T12:00`).toLocaleDateString('es-CL');
// Los estilos se cargan una vez; la vista los espera para no verse desordenada mientras llegan
let css = null;
export const ponerCss = () => (css ??= new Promise((ok) => {
  const l = el('link', { rel: 'stylesheet', href: new URL('./orden.css?v=611b4517', import.meta.url).href });
  l.onload = l.onerror = () => ok(); setTimeout(ok, 3000);
  document.head.append(l);
}));

// Los que suman al % (los de Buk y los propios de un cliente no se piden aquí)
export const cuentaTipo = (t) => t.cuenta && t.fuente !== 'buk' && !t.tercero_id;

// Vencidos, por vencer y pendientes de una persona, en ese orden
export function porResolver(datos, personaId) {
  const orden = { venc: 0, prox: 1, pend: 2 };
  return datos.tiposActivos.filter(cuentaTipo)
    .map((t) => { const d = datos.doc(personaId, t.slug); return { t, d, e: estadoDoc(t, d) }; })
    .filter((x) => x.e.k in orden).sort((a, b) => orden[a.e.k] - orden[b.e.k]);
}

export const hace = (f) => {
  if (!f) return 'Sin jornadas';
  const n = Math.round((new Date(`${hoyISO()}T12:00`) - new Date(`${f}T12:00`)) / 864e5);
  return n <= 0 ? 'Hoy' : n === 1 ? 'Ayer' : n <= 30 ? `Hace ${n} días` : fechaLarga(f);
};

const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
const chips = (c) => el('div', { class: 'pr-chips' },
  c.venc ? el('span', { class: 'chip chip-venc' }, plural(c.venc, 'vencido', 'vencidos')) : null,
  c.prox ? el('span', { class: 'chip chip-prox' }, `${c.prox} por vencer`) : null,
  c.pend ? el('span', { class: 'chip chip-pend' }, `${c.pend === 1 ? 'Falta' : 'Faltan'} ${plural(c.pend, 'documento', 'documentos')}`) : null,
  !c.venc && !c.prox && !c.pend ? el('span', { class: 'chip chip-ok' }, 'Al día') : null);

// Barra de avance de documentos (vigentes de los que se exigen)
const avance = (ok, n) => el('span', { class: `pr-avance pr-${nivel(n ? (ok / n) * 100 : 100)}`, 'aria-hidden': 'true' }, el('i', { style: `width:${n ? Math.round((ok / n) * 100) : 100}%` }));

function grupo(titulo, nota, ico, fichas, cuerpo, clave) {
  if (!fichas.length) return null;
  const suma = (k) => fichas.reduce((t, f) => t + f.c[k], 0);
  const venc = fichas.filter((f) => f.c.venc).length;
  const trabajaron = fichas.filter((f) => f.a.dias).length;
  const k = `isg.trab.cerrado.${clave}`;
  const d = el('details', { class: 'pr-grupo', open: localStorage.getItem(k) !== '1' },
    el('summary', {}, el('span', { class: 'pr-ico' }, icono(ico, { tam: 18 })),
      el('span', { class: 'pr-quien' }, el('strong', { class: 'pr-gtit' }, `${titulo} `, el('span', { class: 'pr-num' }, String(fichas.length))), el('span', { class: 'texto-suave texto-chico' }, nota)),
      el('span', { class: 'pr-gdatos texto-suave texto-chico' },
        venc ? el('span', { class: 'chip chip-venc' }, `${venc} con vencidos`) : null,
        el('span', {}, `${trabajaron} ${trabajaron === 1 ? 'trabajó' : 'trabajaron'} en 30 días`),
        el('span', {}, `${suma('n') ? Math.round((suma('ok') / suma('n')) * 100) : 100}% de documentos al día`)),
      icono('abajo', { tam: 16 })),
    cuerpo);
  d.addEventListener('toggle', () => { if (d.open) localStorage.removeItem(k); else localStorage.setItem(k, '1'); });
  return d;
}

const href = (ctx, f) => ctx.ruta('rrhh.ficha', { p: f.v.persona_id });
const inactivo = (f) => (f.v.estado !== 'activo' ? ' · Inactivo' : '');

// Filas por tipo de vínculo
export function listaA(ctx, fichas) {
  const fila = (f) => el('a', { class: `pr-fila${f.v.estado !== 'activo' ? ' pr-inactiva' : ''}`, href: href(ctx, f) },
    avatar(f.v.personas, f.c.pct, 46),
    el('span', { class: 'pr-quien' }, el('strong', { class: 'pr-nombre' }, nombreCompleto(f.v.personas)), el('span', { class: 'texto-suave texto-chico' }, `${f.v.cargo ?? 'Sin cargo'}${inactivo(f)}`)),
    el('span', { class: 'pr-act' }, lineaTarjeta(f.a)),
    el('span', { class: 'pr-docs' }, el('span', { class: 'pr-docs-n texto-chico' }, el('strong', {}, `${f.c.ok} de ${f.c.n}`), el('span', { class: 'texto-suave' }, ' documentos')), avance(f.c.ok, f.c.n),
      f.c.venc || f.c.prox ? chips({ venc: f.c.venc, prox: f.c.prox }) : null),
    el('span', { class: 'pr-flecha' }, icono('derecha', { tam: 18 })));
  const g = (titulo, nota, ico, tipos) => { const l = fichas.filter((f) => tipos.includes(f.v.tipo_vinculo)); return grupo(titulo, nota, ico, l, el('div', {}, l.map(fila)), `a-${tipos[0]}`); };
  return el('div', { class: 'pr-lista' }, g('Equipo fijo', 'Con contrato', 'users', ['contrato']), g('Spot', 'Por trabajo o temporada', 'briefcase', ['spot']),
    g('Práctica y externos', 'Practicantes, honorarios y servicios con factura', 'birrete', ['practica', 'honorarios', 'externo']));
}

// ---------------------------------------------------------------- Ficha

// Tipos en que se ordenan los documentos, por su slug (los que no calzan van a Otros)
const TIPOS = [
  { id: 'personales', titulo: 'Personales', ico: 'users', es: (t) => /^(cedula|antecedentes|licencia_conducir)$/.test(t.slug) },
  { id: 'laborales', titulo: 'Contrato y laborales', ico: 'briefcase', es: (t) => /^(contrato|perfil|datos)$/.test(t.slug) },
  { id: 'preventivos', titulo: 'Preventivos', ico: 'escudo', es: (t) => /^(riohs|epp|odi|induccion|accidentes)$/.test(t.slug) },
  { id: 'pts', titulo: 'Procedimientos (PTS)', ico: 'lista', es: (t) => /^pts_/.test(t.slug) },
  { id: 'salud', titulo: 'Exámenes y salud', ico: 'revisar', es: (t) => /^(examen_|salud$)/.test(t.slug) },
  { id: 'cursos', titulo: 'Cursos y capacitaciones', ico: 'birrete', es: (t) => t.categoria === 'capacitacion' },
  { id: 'otros', titulo: 'Otros', ico: 'documento', es: () => true },
];
export function porTipo(tipos) {
  const m = new Map(TIPOS.map((x) => [x, []]));
  for (const t of tipos) m.get(TIPOS.find((x) => x.es(t))).push(t);
  return [...m].filter(([, l]) => l.length);
}

// "Entrega individual: PTS-PREV-11 Nombre" → solo los códigos
const sinPrefijo = (n) => { const c = n.match(/\b[A-Z]{2,5}(?:-[A-Z]{2,5})+-\d+\b/g); return c ? `Con ${[...new Set(c)].join(', ')}` : null; };

// Tarjetas por tipo de documento: tocar una deja solo ese tipo; tocarla de nuevo los muestra todos
// grupos = [{ id, titulo, ico, texto, ok, n }] (n = 0: sin barra)
export function tarjetasTipo(grupos, elegido, alElegir) {
  ponerCss();
  return el('div', { class: 'pr-tipos', role: 'group', 'aria-label': 'Tipo de documento' }, grupos.map((g) =>
    el('button', { type: 'button', class: 'pr-tipo', 'aria-pressed': String(elegido === g.id), onclick: () => alElegir(elegido === g.id ? null : g.id) },
      el('span', { class: 'pr-ico' }, icono(g.ico, { tam: 18 })), el('strong', {}, g.titulo),
      el('span', { class: 'texto-suave texto-chico' }, g.texto), g.n ? avance(g.ok, g.n) : null)));
}

let tipoElegido = null;   // filtro de la pestaña Documentos (se mantiene al guardar un documento)
let personaElegida = null;

// Documentos ordenados por tipo: arriba una tarjeta por tipo con su avance (al tocarla se ve solo ese), abajo las secciones
// en columnas fijas. firmados: lo recibido por Prevención (firmados.js), cada documento en su tipo y no por entrega.
export function documentosPorTipo({ ctx, datos, personaId, acciones, firmados }) {
  if (personaElegida !== personaId) { personaElegida = personaId; tipoElegido = null; }
  // Lo firmado que corresponde a un tipo exigido (mismo tipo o mismo nombre) se ve en su fila
  const deTipo = new Map(); const sueltos = [];
  for (const f of firmados) {
    const t = datos.tiposActivos.find((x) => x.slug === f.tipoDoc || mismoNombre(x.nombre) === mismoNombre(f.nombre));
    if (t && !deTipo.has(t.slug)) deTipo.set(t.slug, f); else sueltos.push(f);
  }
  const porId = new Map(porTipo(datos.tiposActivos).map(([x, tipos]) => [x.id, tipos]));
  const grupos = TIPOS.map((x) => {
    const tipos = porId.get(x.id) ?? []; const fir = sueltos.filter((f) => f.seccion === x.id);
    const k = tipos.filter(cuentaTipo).map((t) => { const e = estadoDoc(t, datos.doc(personaId, t.slug)).k; return e === 'pend' && deTipo.get(t.slug)?.u.firmado ? 'ok' : e; }).filter((e) => e !== 'na');
    const n = (e) => k.filter((y) => y === e).length;
    return { ...x, tipos, fir, n: k.length, entregados: tipos.filter((t) => datos.doc(personaId, t.slug)?.estado === 'entregado' || deTipo.get(t.slug)?.u.firmado).length,
      ok: n('ok') + n('prox'), c: { venc: n('venc'), prox: n('prox'), pend: n('pend') } };
  }).filter((g) => g.tipos.length || g.fir.length);

  const ver = (ruta, texto, ico = 'ojo') => el('button', { type: 'button', class: 'boton-enlace', onclick: async () => {
    try { window.open(await urlFirmada(ctx.api, ruta, 120), '_blank', 'noopener'); } catch (err) { avisar(err.message, 'error'); }
  } }, icono(ico, { tam: 15 }), texto);
  const chipFirma = (v) => (v.firmado
    ? el('span', { class: 'chip chip-ok', title: v.wsp ? 'Firmado por WhatsApp' : 'Firmado en papel' }, icono(v.wsp ? 'chat' : 'check', { tam: 14 }), 'Firmado')
    : el('a', { class: 'chip chip-prox', title: 'Ver la entrega', href: ctx.ruta('sst.entrega', { id: v.entrega }) }, icono('reloj', { tam: 14 }), 'Por firmar'));
  // Siempre las mismas seis columnas: documento, estado, fecha, vence, archivos y botones
  const fila = ({ nombre, nota, estado, desde, vence, archivos, botones, clase }) => el('div', { class: `pr-doc${clase ? ` ${clase}` : ''}` },
    el('div', { class: 'pr-doc-n' }, el('strong', {}, nombre), nota ? el('span', { class: 'texto-suave texto-chico' }, nota) : null),
    el('div', { class: 'pr-doc-e' }, estado), el('span', { class: 'pr-doc-f' }, desde ? fecha(desde) : ''),
    el('span', { class: 'pr-doc-f pr-doc-v' }, vence ? fecha(vence) : ''), el('div', { class: 'pr-doc-a' }, archivos), el('div', { class: 'pr-doc-b' }, botones));

  const filaTipo = (t) => {
    const d = datos.doc(personaId, t.slug); const e = estadoDoc(t, d); const f = deTipo.get(t.slug);
    const falta = e.k === 'pend'; const sst = d?.desde_sst; const a = acciones(t, d);
    const estado = falta && f ? chipFirma(f.u)
      : falta && t.fuente === 'buk' ? el('span', { class: 'chip chip-na' }, 'En Buk')
        : falta ? el('span', { class: 'chip chip-pend' }, icono('circulo', { tam: 14 }), 'Falta')
          : sst ? chipFirma({ firmado: true, wsp: true })
          : e.k === 'ok' && f?.u.firmado ? chipFirma(f.u) : chipEstado(e);
    const archivos = [d?.archivo ? ver(d.archivo, t.slug === 'cedula' ? 'Frente' : 'Ver') : f?.doc || f?.registro ? ver(f.doc ?? f.registro, 'Ver') : null, d?.archivo2 ? ver(d.archivo2, 'Reverso') : null];
    return fila({ nombre: t.nombre, nota: sst ? sinPrefijo(d.nota) : [d?.nota && !/^Registro de entrega/.test(d.nota) ? d.nota : null, f?.para].filter(Boolean).join(' · ') || null, estado, desde: f?.u.firmado && !d?.archivo ? f.u.fecha : d?.fecha ?? f?.u.fecha, vence: d?.vence,
      archivos: archivos.some(Boolean) ? archivos : d?.estado === 'entregado' ? el('span', { class: 'texto-suave texto-chico' }, 'Sin archivo') : null, botones: a });
  };
  const filaFirmado = (f) => {
    const resto = f.veces.slice(1);
    const archivos = (v) => [v.doc ? ver(v.doc, 'Ver') : null, v.registro && v.registro !== v.doc ? ver(v.registro, 'Registro', 'documento') : null];
    const viejas = resto.map((v) => { const x = fila({ nombre: '', nota: 'Entrega anterior', estado: chipFirma(v), desde: v.fecha, archivos: archivos(v), clase: 'pr-doc-vieja' }); x.hidden = true; return x; });
    const mas = resto.length ? el('button', { type: 'button', class: 'boton-icono', 'aria-expanded': 'false', title: `Ver ${plural(resto.length, 'entrega anterior', 'entregas anteriores')}`, 'aria-label': `Entregas anteriores de ${f.nombre}`,
      onclick: (ev) => { const abrir = viejas[0].hidden; viejas.forEach((x) => { x.hidden = !abrir; }); ev.currentTarget.setAttribute('aria-expanded', String(abrir)); } }, icono('reloj', { tam: 16 })) : null;
    return [fila({ nombre: f.nombre, nota: [f.codigo, f.para].filter(Boolean).join(' · ') || null, estado: chipFirma(f.u), desde: f.u.fecha, archivos: archivos(f), botones: mas }), ...viejas];
  };

  const secciones = el('div', { class: 'pr-lista' });
  const tarjetas = el('div', {});
  const resumenTipo = (g) => {
    const fir = g.fir.filter((f) => f.u.firmado).length;
    return [g.n ? `${g.ok} de ${g.n} exigidos` : g.tipos.length ? `${g.entregados} de ${g.tipos.length} entregados` : null, fir ? plural(fir, 'firmado', 'firmados') : null].filter(Boolean).join(' · ');
  };
  const pintar = () => {
    tarjetas.replaceChildren(tarjetasTipo(grupos.map((g) => ({ ...g, texto: resumenTipo(g), ok: g.n ? g.ok : g.entregados, n: g.n || g.tipos.length })), tipoElegido, (id) => { tipoElegido = id; pintar(); }));
    secciones.replaceChildren(...grupos.filter((g) => !tipoElegido || g.id === tipoElegido).map((g) => el('div', { class: 'ficha pr-caja' },
      el('div', { class: 'pr-sec' }, el('span', { class: 'pr-ico' }, icono(g.ico, { tam: 18 })), el('h2', {}, g.titulo), g.n ? chips(g.c) : null),
      el('div', { class: 'pr-doc pr-doc-cab', 'aria-hidden': 'true' }, ['Documento', 'Estado', 'Fecha', 'Vence', 'Archivo', ''].map((x) => el('span', {}, x))),
      g.tipos.map(filaTipo), g.fir.flatMap(filaFirmado))));
  };
  pintar();
  return el('div', { class: 'pr-ficha' }, tarjetas, secciones);
}

export function contacto(p) {
  const tel = telefono(p.telefono);
  const dig = String(tel ?? '').replace(/\D/g, '');
  if (!dig) return [];
  return [el('a', { class: 'boton boton-secundario boton-chico', href: `tel:+${dig}` }, 'Llamar'),
    el('a', { class: 'boton boton-secundario boton-chico', href: `https://wa.me/${dig}`, target: '_blank', rel: 'noopener' }, icono('chat', { tam: 15 }), 'WhatsApp')];
}

// Resumen de la ficha: cuatro datos y lo que hay que resolver, por tipo de documento
export function resumenFicha({ datos, personaId, c, a, diasLic, avisos, subir }) {
  const lista = porResolver(datos, personaId);
  const kpi = (t, v) => el('div', { class: 'pr-kpi' }, el('span', { class: 'texto-suave texto-chico' }, t), el('strong', {}, v));
  const fila = ({ t, d, e }) => el('div', { class: 'pr-res' }, el('span', { class: `chip chip-${e.k}` }, e.k === 'pend' ? 'Falta' : e.texto), el('strong', {}, t.nombre),
    subir ? el('button', { type: 'button', class: 'boton boton-secundario boton-chico', onclick: () => subir(t, d) }, icono('subir', { tam: 15 }), e.k === 'pend' ? 'Subir' : 'Actualizar') : null);
  // Agrupado por tipo; primero los tipos con algo vencido
  const grupos = porTipo(lista.map((x) => x.t)).map(([x, tipos]) => ({ x, l: lista.filter((y) => tipos.includes(y.t)) }))
    .sort((a, b) => (b.l.some((y) => y.e.k === 'venc') - a.l.some((y) => y.e.k === 'venc')));
  const caja = grupos.map(({ x, l }) => el('div', { class: 'pr-bloque' },
    el('div', { class: 'pr-sub' }, icono(x.ico, { tam: 16 }), el('strong', {}, x.titulo), el('span', { class: 'texto-suave texto-chico' }, String(l.length))), l.map(fila)));
  return el('div', { class: 'pr-ficha' },
    el('div', { class: 'pr-kpis' }, kpi('Documentos vigentes', `${c.ok} de ${c.n}`), kpi('Días en los últimos 30', String(a.dias)), kpi('Última jornada', a.ult ? hace(a.ult) : '—'), kpi(`Días de licencia ${new Date().getFullYear()}`, String(diasLic))),
    el('div', { class: 'ficha pr-caja' }, el('h2', {}, `Por resolver${lista.length ? ` (${lista.length})` : ''}`), lista.length ? caja : el('p', { class: 'texto-suave' }, 'Tiene todo al día.')),
    avisos);
}
