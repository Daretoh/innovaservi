// Calendario de trabajos: igual que el de InnovaGestión (innovaservi.cl/planificacion), en diseño y lógica.
// Mes / Semana / Próximos, búsqueda, días agrupados por cliente y sitio (con su color), número de semana, trabajos de
// varios días (⟶), ventana del día, detalle, formulario de trabajo (cliente, sitio sugerido, descripción, tareas,
// fechas, horario con atajos, personas necesarias por rol, repetir) y borrar uno o toda la serie.
// Los datos son las faenas (ope_faenas): lo que se pone aquí aparece en Planificación al armar la faena.
import { el } from '../../../core/ui/dom.js?v=7092fa90';
import { avisar } from '../../../core/ui/aviso.js?v=7092fa90';
import { abrirFormulario } from '../../../core/ui/modal.js?v=7092fa90';
import { hhmm, aISO as iso, hoyISO as hoy } from '../../../core/ui/formato.js?v=7092fa90';
import { cargarBase, turno3, textoTurno, TURNOS, pideInformeFaena } from '../datos.js?v=7092fa90';
import { icono } from '../../../core/ui/iconos.js?v=7092fa90';

const MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const ROLES = [['op', 'Operarios', '#7cb342'], ['cap', 'Capataz', '#0d9488'], ['sup', 'Supervisor', '#2563eb'], ['prev', 'Prevencionista', '#f59e0b']];
const estado = { ref: new Date(), vista: 'mes', buscar: '', filtros: [], anio: '', cliente: '', reporte: '', desde: '', hasta: '' };   // se conserva al volver a la pantalla

// Búsqueda con palabras clave (Enzo, 2026-12-21: los trabajos de un mismo lugar cambian de nombre: "cámaras", "retiro de
// hielo", "frigorífico"): sin tildes ni mayúsculas; la coma (o " o ") separa alternativas, las palabras de una alternativa
// van todas, "entre comillas" busca la frase y -palabra deja fuera. Ej: frigorifico, camara 1, hielo -riles
const normal = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/n[°º]\s*/g, 'n ').replace(/\s+/g, ' ');
function leerBusqueda(q) {
  const fuera = []; const grupos = [];
  for (const parte of normal(q).split(/\s*(?:,|;|\||\so\s)\s*/)) {
    const pal = [];
    for (const m of parte.matchAll(/(-?)"([^"]+)"|(-?)(\S+)/g)) {
      const menos = m[1] || m[3]; const t = (m[2] ?? m[4]).trim();
      if (!t || t === '-') continue;
      (menos ? fuera : pal).push(t);
    }
    if (pal.length) grupos.push(pal);
  }
  return { grupos, fuera };
}
const coincide = (texto, { grupos, fuera }) => !fuera.some((f) => texto.includes(f)) && (!grupos.length || grupos.some((g) => g.every((p) => texto.includes(p))));
const claveGuardadas = (ctx) => `isg.cal.busquedas.${ctx.empresa.id}`;
const leerGuardadas = (ctx) => { try { return JSON.parse(localStorage.getItem(claveGuardadas(ctx)) || '[]'); } catch { return []; } };
const escribirGuardadas = (ctx, l) => localStorage.setItem(claveGuardadas(ctx), JSON.stringify(l));
// Las palabras fijadas con Enter (filtros) y lo que se está escribiendo cuentan como alternativas (una u otra)
const consultaActual = () => [...estado.filtros, estado.buscar].filter(Boolean).join(', ');
const hayBusqueda = () => !!(estado.buscar || estado.filtros.length);
const filtrosDe = (g) => g.filtros ?? (g.q ? [g.q] : []);
// Partes de trabajo de todas las faenas (para la columna Reporte de la búsqueda): faena → { n, conf }
async function cargarPartes(ctx) {
  if (!ctx.puede('reportes', 'ver')) return null;
  const m = new Map();
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await ctx.api.from('rep_parte_faenas').select('faena_id, rep_partes(estado, deleted_at)')
      .eq('empresa_id', ctx.empresa.id).order('faena_id').order('fecha').range(desde, desde + 999);
    if (error) return null;
    for (const x of data) {
      if (!x.rep_partes || x.rep_partes.deleted_at) continue;
      const r = m.get(x.faena_id) ?? { n: 0, conf: 0 }; r.n++; if (x.rep_partes.estado === 'confirmado') r.conf++; m.set(x.faena_id, r);
    }
    if (data.length < 1000) return m;
  }
}
const REPORTE = {
  confirmado: ['Confirmado', 'igcal-rep-ok'], borrador: ['Borrador', 'igcal-rep-bor'], falta: ['Falta', 'igcal-rep-falta'],
  no: ['No lleva', 'igcal-rep-no'], prog: ['Programado', 'igcal-rep-no'],
};

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fecha = (f) => new Date(`${f}T00:00:00`);
// Sin tope el navegador acepta años de 6 dígitos (112026-10-27) si el foco cae en el año del campo de fecha
const FECHA_MIN = '2000-01-01'; const FECHA_MAX = '2099-12-31';
const fechaValida = (f) => /^\d{4}-\d{2}-\d{2}$/.test(f) && f >= FECHA_MIN && f <= FECHA_MAX;
function numSemanaISO(dt) {
  const d = new Date(Date.UTC(dt.getFullYear(), dt.getMonth(), dt.getDate())); const dia = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dia + 3); const jueves = d.getTime(); d.setUTCMonth(0, 1);
  if (d.getUTCDay() !== 4) d.setUTCMonth(0, 1 + ((4 - d.getUTCDay()) + 7) % 7);
  return 1 + Math.round((jueves - d.getTime()) / 604800000);
}
const dotTotal = (d) => (d ? (+d.op || 0) + (+d.cap || 0) + (+d.sup || 0) + (+d.prev || 0) : 0);
function dotTexto(d) {
  const p = [];
  if (d.op) p.push(`${d.op} operario${d.op === 1 ? '' : 's'}`);
  if (d.cap) p.push(`${d.cap} capata${d.cap === 1 ? 'z' : 'ces'}`);
  if (d.sup) p.push(`${d.sup} supervisor${d.sup === 1 ? '' : 'es'}`);
  if (d.prev) p.push(`${d.prev} prevencionista${d.prev === 1 ? '' : 's'}`);
  return p.join(' · ');
}
// Horario: texto "08:00 - 16:00", "9:00" o "Todo el día" ↔ hora_inicio / hora_fin
function leerHora(t) {
  const m = String(t ?? '').match(/(\d{1,2})[:.](\d{2})/g) ?? [];
  const n = (x) => { const [h, mi] = x.split(/[:.]/).map(Number); return h < 24 && mi < 60 ? `${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}` : null; };
  return { ini: m[0] ? n(m[0]) : null, fin: m[1] ? n(m[1]) : null };
}
// Turno día, tarde o noche con su icono (2026-12-10, Enzo): en el mes, la agenda y al abrir la faena
const icoTurno = (e, tam = 12) => (e.turno ? `<span class="igcal-turno t-${e.turno}" title="${TURNOS[e.turno].texto}">${icono(TURNOS[e.turno].icono, { tam, clase: 'icono' }).outerHTML}</span>` : '');
const textoHora = (f) => (f.hora_inicio ? `${hhmm(f.hora_inicio)}${f.hora_fin ? ` - ${hhmm(f.hora_fin)}` : ''}` : '');
const SVG = {
  cal: '<svg class="igcal-ico" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="17" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>',
  pin: '<svg class="igcal-ico" viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13S3 17 3 10a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>',
  pers: '<svg class="igcal-ico" viewBox="0 0 24 24"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
};

function cargarEstilos() {
  if (document.getElementById('igcal-css')) return;
  const l = document.createElement('link');
  l.id = 'igcal-css'; l.rel = 'stylesheet'; l.href = new URL('../calendario.css?v=7092fa90', import.meta.url).href;
  document.head.append(l);
}

// Todas las faenas de la empresa (de a 1000, como InnovaGestión)
// Todas las faenas en páginas de 1.000, pedidas de a 3 a la vez (antes una tras otra: ~1 s con 1.500 faenas)
async function cargarFaenas(ctx) {
  const pagina = (desde) => ctx.api.from('ope_faenas')
    .select('id, titulo, tercero_id, sitio_id, fecha_inicio, fecha_fin, dias, hora_inicio, hora_fin, descripcion, tareas, tareas_check, dotacion, serie_id, pide_informe, pide_ast, pide_permiso')
    .eq('empresa_id', ctx.empresa.id).is('deleted_at', null).neq('estado', 'cancelada')
    .order('fecha_inicio').order('id').range(desde, desde + 999);
  const todas = [];
  for (let desde = 0; ; desde += 3000) {
    const r = await Promise.all([0, 1000, 2000].map((k) => pagina(desde + k)));
    for (const x of r) { if (x.error) throw x.error; todas.push(...x.data); }
    if (r.some((x) => x.data.length < 1000)) return todas;
  }
}

export default async function vista(ctx) {
  cargarEstilos();
  const [base, faenas] = await Promise.all([cargarBase(ctx), cargarFaenas(ctx)]);
  const puedeCrear = ctx.puede('ope', 'crear');
  const puedeEditar = ctx.puede('ope', 'editar');
  const puedeEliminar = ctx.puede('ope', 'eliminar');
  const cliente = new Map(base.clientes.map((c) => [c.id, c]));
  const sitio = new Map(base.sitios.map((s) => [s.id, s]));
  let EVENTS = [];
  const mapear = (lista) => {
    EVENTS = lista.map((f) => {
      const c = cliente.get(f.tercero_id);
      return {
        id: f.id, fecha: f.fecha_inicio, fin: f.fecha_fin > f.fecha_inicio ? f.fecha_fin : '', serie: f.serie_id, hora: textoHora(f), turno: turno3(f.hora_inicio, f.hora_fin),
        titulo: f.titulo, ubic: c?.nombre ?? '', terceroId: f.tercero_id, sitio: sitio.get(f.sitio_id)?.nombre ?? '', sitioId: f.sitio_id,
        color: c?.color ?? '#8b93a7', desc: f.descripcion ?? '', dot: { op: +f.dotacion?.op || 0, cap: +f.dotacion?.cap || 0, sup: +f.dotacion?.sup || 0, prev: +f.dotacion?.prev || 0 },
        tareas: f.tareas ?? [], tchk: f.tareas_check ?? [], dias: f.dias?.length ? f.dias : null, raw: f,
        texto: normal(`${f.titulo} ${c?.nombre ?? ''} ${sitio.get(f.sitio_id)?.nombre ?? ''} ${f.descripcion ?? ''} ${(f.tareas ?? []).map((t) => t?.texto ?? t?.nombre ?? t).join(' ')}`),
      };
    });
  };
  mapear(faenas);
  const evFin = (e) => (e.fin && e.fin >= e.fecha ? e.fin : e.fecha);
  const enDia = (e, f) => e.fecha <= f && f <= evFin(e) && (!e.dias || e.dias.includes(f));   // días a elección
  const evsDe = (f) => EVENTS.filter((e) => enDia(e, f));
  const recargar = async () => { mapear(await cargarFaenas(ctx)); render(); };

  // ---------- Estructura
  const titulo = el('h1', { class: 'igcal-titulo' }, '—');
  const leyenda = el('div', { class: 'igcal-leyenda' });
  const dow = el('div', { class: 'igcal-dow' }, el('div', { class: 'wkh', title: 'N° de semana' }, 'Sem'), ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map((d) => el('div', {}, d)));
  const grid = el('div', { class: 'igcal-grid' });
  const cal = el('div', { class: 'igcal-cal' }, dow, grid);
  const buscador = el('input', { type: 'search', class: 'igcal-buscar', value: estado.buscar,
    title: 'Escribe y Enter para dejarla como filtro; luego agrega otra (se busca una u otra). Sin tildes ni mayúsculas; -palabra = sin esa; "entre comillas" = la frase.' });
  const chipsFiltro = el('span', { class: 'igcal-fchips' });
  const cajaBuscar = el('div', { class: 'igcal-filtros', onclick: (ev) => { if (ev.target === cajaBuscar || ev.target === chipsFiltro) buscador.focus(); } }, chipsFiltro, buscador);
  function pintarFiltros() {
    buscador.placeholder = estado.filtros.length ? 'Agregar otra…' : 'Buscar y Enter: frigorífico…';
    chipsFiltro.replaceChildren(...estado.filtros.map((f, i) => {
      const neg = /^-/.test(f);
      return el('span', { class: `igcal-fchip${neg ? ' neg' : ''}`, title: neg ? `Sin "${f.slice(1)}"` : f }, neg ? `sin ${f.slice(1)}` : f,
        el('button', { type: 'button', 'aria-label': `Quitar ${f}`, onclick: () => { estado.filtros.splice(i, 1); render(); buscador.focus(); } }, '×'));
    }));
  }
  buscador.addEventListener('input', () => { estado.buscar = buscador.value.trim(); render(); });
  buscador.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && buscador.value.trim()) {
      ev.preventDefault();
      // "a, b" con Enter queda como dos filtros; "-x" queda como "sin x"
      const nuevos = buscador.value.split(/\s*[,;|]\s*/).map((x) => x.trim()).filter((x) => x && !estado.filtros.includes(x));
      estado.filtros.push(...nuevos); buscador.value = ''; estado.buscar = ''; render();
    } else if (ev.key === 'Backspace' && !buscador.value && estado.filtros.length) {
      estado.filtros.pop(); render();
    }
  });
  const usar = (filtros) => { estado.filtros = [...filtros]; buscador.value = ''; estado.buscar = ''; estado.anio = ''; estado.cliente = ''; estado.reporte = ''; estado.desde = ''; estado.hasta = ''; render(); };
  let partes; let cargandoPartes = false;   // se piden la primera vez que se busca
  const guardadas = el('div', { class: 'igcal-guardadas' });
  function pintarGuardadas() {
    const l = leerGuardadas(ctx);
    guardadas.replaceChildren(...(l.length ? [el('span', { class: 'texto-suave texto-chico' }, 'Búsquedas guardadas:'),
      ...l.map((g, i) => { const q = filtrosDe(g).join(', '); const activa = !estado.buscar && estado.filtros.join(', ') === q;
        return el('span', { class: `igcal-guardada${activa ? ' on' : ''}` },
        el('button', { type: 'button', title: q, onclick: () => usar(activa ? [] : filtrosDe(g)) }, g.nombre),
        el('button', { type: 'button', class: 'igcal-quitar', 'aria-label': `Quitar ${g.nombre}`, title: 'Quitar de las guardadas',
          onclick: () => { const n = leerGuardadas(ctx); n.splice(i, 1); escribirGuardadas(ctx, n); pintarGuardadas(); } }, '×')); })] : []));
  }
  const seg = el('div', { class: 'igcal-seg' }, [['mes', 'Mes'], ['semana', 'Semana'], ['proximos', 'Próximos']].map(([v, t]) =>
    el('button', { type: 'button', 'data-v': v, class: estado.vista === v ? 'on' : '', onclick: () => { estado.vista = v; marcarSeg(); render(); } }, t)));
  const marcarSeg = () => seg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === estado.vista));
  const mover = (n) => { const r = estado.ref; if (estado.vista === 'mes') { r.setDate(1); r.setMonth(r.getMonth() + n); } else r.setDate(r.getDate() + 7 * n); render(); };   // mes: desde el día 1, así el 31 no salta un mes

  const raiz = el('section', { class: 'igcal' },
    el('div', { class: 'igcal-bar' },
      el('div', { class: 'igcal-nav' },
        el('button', { type: 'button', 'aria-label': 'Anterior', onclick: () => mover(-1) }, '‹'), titulo,
        el('button', { type: 'button', 'aria-label': 'Siguiente', onclick: () => mover(1) }, '›')),
      el('div', { class: 'igcal-acc' }, cajaBuscar,
        el('button', { type: 'button', class: 'igcal-hoy', onclick: () => { estado.ref = new Date(); if (estado.vista === 'proximos') { estado.vista = 'mes'; marcarSeg(); } render(); } }, 'Hoy'),
        seg,
        puedeCrear ? el('button', { type: 'button', class: 'igcal-add', onclick: () => abrirForm(null) }, '＋ Nuevo trabajo') : null)),
    guardadas, leyenda, cal);

  function pintarLeyenda(evs) {
    const vistos = new Map();
    evs.forEach((e) => { if (e.ubic && !vistos.has(e.ubic.toUpperCase())) vistos.set(e.ubic.toUpperCase(), e); });
    leyenda.innerHTML = [...vistos.values()].sort((a, b) => a.ubic.localeCompare(b.ubic))
      .map((e) => `<span><i style="background:${esc(e.color)}"></i>${esc(e.ubic)}</span>`).join('');
  }
  // Grupos de un día: los del mismo cliente y sitio van juntos
  function agrupar(evs) {
    const grupos = new Map();
    evs.forEach((e) => { const k = e.ubic ? `${e.ubic.toUpperCase()}${e.sitio.toUpperCase()}` : `#${e.id}`; if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(e); });
    return [...grupos.values()];
  }
  // setDate y no + 24 h: el día del cambio de hora sumar 24 h da el mismo día
  const md = (e, f = e.fecha) => { const d1 = fecha(f); d1.setDate(d1.getDate() + 1); const sig = iso(d1); return e.fin && e.fin > e.fecha && enDia(e, sig) ? '<span class="igcal-md" title="Sigue al día siguiente">⟶</span>' : ''; };

  // ---------- Mes y semana
  function render() {
    pintarGuardadas(); pintarFiltros();
    if (hayBusqueda()) { renderBusqueda(); return; }
    grid.classList.remove('agenda');
    cal.classList.toggle('week', estado.vista === 'semana');
    dow.style.display = estado.vista === 'proximos' ? 'none' : '';
    if (estado.vista === 'proximos') { renderProximos(); return; }
    if (estado.vista === 'semana' && matchMedia('(max-width:760px)').matches) { renderSemanaLista(); return; }
    const r = estado.ref; const y = r.getFullYear(); const m = r.getMonth();
    const celdas = [];
    if (estado.vista === 'mes') {
      const ini = (new Date(y, m, 1).getDay() + 6) % 7; const dim = new Date(y, m + 1, 0).getDate(); const prevDim = new Date(y, m, 0).getDate();
      for (let i = 0; i < ini; i++) celdas.push({ d: new Date(y, m - 1, prevDim - ini + 1 + i), out: true });
      for (let d = 1; d <= dim; d++) celdas.push({ d: new Date(y, m, d), out: false });
      while (celdas.length % 7) celdas.push({ d: new Date(y, m + 1, celdas.length - (ini + dim) + 1), out: true });
      titulo.textContent = `${MES[m]} ${y}`;
    } else {
      const b = new Date(r); b.setDate(b.getDate() - (b.getDay() + 6) % 7);
      for (let w = 0; w < 7; w++) { const c = new Date(b); c.setDate(b.getDate() + w); celdas.push({ d: c, out: c.getMonth() !== m }); }
      titulo.textContent = `Semana ${numSemanaISO(celdas[0].d)} · ${celdas[0].d.getDate()} ${MES[celdas[0].d.getMonth()].slice(0, 3)} – ${celdas[6].d.getDate()} ${MES[celdas[6].d.getMonth()].slice(0, 3)}`;
    }
    const desde = iso(celdas[0].d); const hasta = iso(celdas[celdas.length - 1].d);
    pintarLeyenda(EVENTS.filter((e) => e.fecha >= desde && e.fecha <= hasta));
    const t = hoy(); const max = 60;   // en la celda sale todo lo del día (Enzo, 2026-11-09)
    const html = celdas.map((c) => {
      const f = iso(c.d); const grupos = agrupar(evsDe(f));
      let ev = grupos.slice(0, max).map((g) => {
        const e0 = g[0]; const col = esc(e0.color);
        const sit = e0.sitio ? ` <span class="igcal-sit">· ${esc(e0.sitio)}</span>` : '';
        const head = e0.ubic ? `${esc(e0.ubic)}${sit}${g.length > 1 ? ` <span class="igcal-sit">· ${g.length}</span>` : ''}` : `${icoTurno(e0)}${esc(e0.titulo)}${md(e0, f)}`;
        const items = e0.ubic ? g.map((e) => `<span class="igcal-gitem" data-id="${e.id}" title="${esc(e.titulo)}${e.turno ? ` · ${TURNOS[e.turno].texto}` : ''}">${icoTurno(e)}${esc(e.titulo)}${md(e, f)}</span>`).join('') : '';
        const datos = e0.ubic ? `data-ubic="${esc(e0.ubic)}" data-sitio="${esc(e0.sitio)}" data-f="${f}"` : `data-id="${e0.id}"`;
        return `<div class="igcal-grupo" style="border-left-color:${col}"><span class="igcal-ghead${e0.ubic ? '' : ' plain'}" style="color:${col}" ${datos}>${head}</span>${items}</div>`;
      }).join('');
      if (grupos.length > max) ev += `<div class="igcal-mas" data-f="${f}">+${grupos.length - max} más</div>`;
      const puntos = grupos.length ? `<div class="igcal-puntos">${grupos.slice(0, 6).map((g) => `<i style="background:${esc(g[0].color)}"></i>`).join('')}${grupos.length > 6 ? `<span class="more">+${grupos.length - 6}</span>` : ''}</div>` : '';
      return `<div class="igcal-cell${c.out ? ' out' : ''}${f === t ? ' today' : ''}" data-f="${f}"><span class="igcal-dnum" data-f="${f}">${c.d.getDate()}</span>${ev}${puntos}</div>`;
    });
    const filas = [];
    for (let i = 0; i < html.length; i += 7) filas.push(`<div class="igcal-wk" title="Semana ISO">${numSemanaISO(celdas[i].d)}</div>${html.slice(i, i + 7).join('')}`);
    grid.innerHTML = filas.join('');
    grid.querySelectorAll('.igcal-gitem').forEach((b) => b.addEventListener('click', (ev) => { ev.stopPropagation(); abrir(b.dataset.id, b.closest('.igcal-cell')?.dataset.f); }));
    grid.querySelectorAll('.igcal-ghead').forEach((b) => b.addEventListener('click', (ev) => { ev.stopPropagation(); if (b.dataset.id) abrir(b.dataset.id, b.closest('.igcal-cell')?.dataset.f); else abrirDiaUbic(b.dataset.f, b.dataset.ubic, b.dataset.sitio); }));
    grid.querySelectorAll('.igcal-mas').forEach((b) => b.addEventListener('click', (ev) => { ev.stopPropagation(); abrirDia(b.dataset.f); }));
    grid.querySelectorAll('.igcal-cell').forEach((c) => c.addEventListener('click', (ev) => {
      if (ev.target.closest('.igcal-grupo') || ev.target.closest('.igcal-mas')) return;
      const f = c.dataset.f; if (evsDe(f).length) abrirDia(f); else nuevoEn(f);
    }));
    if (estado.vista === 'mes') requestAnimationFrame(() => ajustarMes(celdas.length / 7));
  }

  // Mes (Enzo, 2026-11-09): las semanas se reparten el alto de la pantalla como mínimo, y la semana con más trabajos crece y
  // muestra todo lo del día, sin "+N más". Si no cabe, la página se desliza.
  function ajustarMes(semanas) {
    if (!grid.isConnected || matchMedia('(max-width:760px)').matches) return;
    const arriba = grid.getBoundingClientRect().top + window.scrollY;
    const alto = Math.max(92, Math.floor((window.innerHeight - arriba - 24) / semanas));
    grid.querySelectorAll('.igcal-cell').forEach((c) => { c.style.minHeight = `${alto}px`; });
  }
  let altoVentana = window.innerHeight;
  const alRedimensionar = () => {
    if (!raiz.isConnected) { window.removeEventListener('resize', alRedimensionar); return; }
    if (Math.abs(window.innerHeight - altoVentana) > 40 && estado.vista === 'mes' && !hayBusqueda()) { altoVentana = window.innerHeight; render(); }
  };
  window.addEventListener('resize', alRedimensionar);

  // ---------- Agenda: Próximos, semana en teléfono y búsqueda
  function renderAgenda(lista, desc) {
    grid.classList.add('agenda'); dow.style.display = 'none'; cal.classList.remove('week');
    pintarLeyenda(lista);
    if (!lista.length) { grid.innerHTML = '<div class="igcal-vacio">Sin trabajos.</div>'; return; }
    const porDia = new Map(); lista.forEach((e) => { if (!porDia.has(e.fecha)) porDia.set(e.fecha, []); porDia.get(e.fecha).push(e); });
    const claves = [...porDia.keys()].sort(); if (desc) claves.reverse();
    const t = hoy();
    grid.innerHTML = claves.map((f) => {
      const d = fecha(f); const esHoy = f === t;
      const tarjetas = agrupar(porDia.get(f)).map((g) => {
        const e0 = g[0]; const col = esc(e0.color);
        const sit = e0.sitio ? ` <span class="igcal-sit">· ${esc(e0.sitio)}</span>` : '';
        const head = e0.ubic ? `${esc(e0.ubic)}${sit}${g.length > 1 ? ` <span class="igcal-cnt">${g.length}</span>` : ''}` : esc(e0.titulo);
        const items = g.map((e) => `<div class="igcal-aitem" data-id="${e.id}"><div class="igcal-att">${icoTurno(e, 14)}${esc(e.titulo)}${e.fin && e.fin > e.fecha ? ' <span class="igcal-md">⟶</span>' : ''}${e.hora ? ` <span class="igcal-hora">${esc(e.hora)}</span>` : ''}</div>${e.desc ? `<div class="igcal-adesc">${esc(e.desc)}</div>` : ''}</div>`).join('');
        return `<div class="igcal-ucard" style="border-left-color:${col};background:linear-gradient(100deg, color-mix(in srgb, ${col} 15%, var(--superficie)), var(--superficie) 60%)"><div class="igcal-uhead" style="color:${col}"><span class="igcal-udot" style="background:${col}"></span>${head}</div>${items}</div>`;
      }).join('');
      return `<div class="igcal-agd${esHoy ? ' hoy' : ''}"><div class="igcal-agh">${esHoy ? '<span class="igcal-badge">HOY</span> ' : ''}<b>${DIAS[d.getDay()]} ${d.getDate()}</b> de ${MES[d.getMonth()]} ${d.getFullYear()}</div>${tarjetas}</div>`;
    }).join('');
    grid.querySelectorAll('[data-id]').forEach((r) => r.addEventListener('click', () => abrir(r.dataset.id)));
  }
  // Un trabajo de varios días aparece en cada uno de sus días
  const porDias = (desde, hasta) => {
    const out = [];
    EVENTS.forEach((e) => {
      const a = e.fecha < desde ? desde : e.fecha; const b = evFin(e) > hasta ? hasta : evFin(e);
      for (let d = fecha(a), g = 0; iso(d) <= b && g < 400; d.setDate(d.getDate() + 1), g++) if (enDia(e, iso(d))) out.push({ ...e, fecha: iso(d) });
    });
    return out.sort((x, y) => x.fecha.localeCompare(y.fecha));
  };
  function renderSemanaLista() {
    const b = new Date(estado.ref); b.setDate(b.getDate() - (b.getDay() + 6) % 7); const b7 = new Date(b); b7.setDate(b.getDate() + 6);
    titulo.textContent = `Semana ${numSemanaISO(b)} · ${b.getDate()} ${MES[b.getMonth()].slice(0, 3)} – ${b7.getDate()} ${MES[b7.getMonth()].slice(0, 3)}`;
    renderAgenda(porDias(iso(b), iso(b7)), false);
  }
  function renderProximos() { titulo.textContent = 'Próximos trabajos'; renderAgenda(porDias(hoy(), '9999-12-31'), false); }
  // Búsqueda en lista compacta (Enzo, 2026-11-02: "desde cuándo y cuántas faenas de cámaras tuvimos este año"): una fila
  // por trabajo, resumen (total, hechos y programados, primero y último) y filtro por año; se exporta a Excel.
  function renderBusqueda() {
    if (partes === undefined && !cargandoPartes) { cargandoPartes = true; cargarPartes(ctx).then((m) => { partes = m; if (hayBusqueda()) render(); }); }
    const consultaTxt = consultaActual();
    const consulta = leerBusqueda(consultaTxt);
    const todos = EVENTS.filter((e) => coincide(e.texto, consulta)).sort((a, b) => b.fecha.localeCompare(a.fecha));
    const t = hoy();
    // Reporte de cada trabajo: confirmado, borrador, falta (lleva informe y no tiene), no lleva o programado
    const repDe = (e) => {
      if (!partes) return null;
      const p = partes.get(e.id);
      if (p) return p.conf === p.n ? 'confirmado' : 'borrador';
      if (e.fecha > t) return 'prog';
      return pideInformeFaena(e.raw, base) ? 'falta' : 'no';
    };
    const pasaRep = (e) => {
      const r = repDe(e);
      return !estado.reporte || !r || (estado.reporte === 'con' ? ['confirmado', 'borrador'].includes(r) : estado.reporte === 'sin' ? ['falta', 'no'].includes(r) : r === estado.reporte);
    };
    // Filtros en cadena: cliente → año → reporte (cada lista cuenta con los anteriores)
    const clientes = new Map(); todos.forEach((e) => { const k = e.terceroId ?? '-'; const c = clientes.get(k) ?? { n: 0, nombre: e.ubic || 'Sin cliente' }; c.n++; clientes.set(k, c); });
    if (estado.cliente && !clientes.has(estado.cliente)) estado.cliente = '';
    const delCliente = estado.cliente ? todos.filter((e) => (e.terceroId ?? '-') === estado.cliente) : todos;
    const anios = [...new Set(delCliente.map((e) => e.fecha.slice(0, 4)))].sort().reverse();
    if (estado.anio && !anios.includes(estado.anio)) estado.anio = '';
    // Desde–hasta (2026-12-21, pedido de Enzo): entra el trabajo que toca el rango (empieza antes de "hasta" y termina después de "desde")
    const enRango = (e) => (!estado.desde || evFin(e) >= estado.desde) && (!estado.hasta || e.fecha <= estado.hasta);
    const delAnio = (estado.anio ? delCliente.filter((e) => e.fecha.startsWith(estado.anio)) : delCliente).filter(enRango);
    const res = delAnio.filter(pasaRep);
    titulo.textContent = `Búsqueda · ${res.length} trabajo${res.length === 1 ? '' : 's'}`;
    grid.classList.add('agenda'); dow.style.display = 'none'; cal.classList.remove('week');
    pintarLeyenda(res);
    const ayuda = '<div class="igcal-bayuda texto-suave texto-chico">Escribe una palabra y <b>Enter</b> para dejarla como filtro; después agrega otra: salen los trabajos con <b>una u otra</b>. Sin tildes ni mayúsculas · <b>-palabra</b> deja fuera · <b>"frase exacta"</b> · varias palabras en un filtro = todas.</div>';
    if (!todos.length) { grid.innerHTML = `<div class="igcal-vacio">Sin trabajos con esa búsqueda.</div>${ayuda}`; return; }
    const largo = (f) => { const d = fecha(f); return `${d.getDate()} de ${MES[d.getMonth()]} de ${d.getFullYear()}`; };
    const corto = (f) => { const d = fecha(f); return `${String(d.getDate()).padStart(2, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${d.getFullYear()}`; };
    const dias = (e) => (e.dias ? e.dias.length : Math.round((fecha(evFin(e)) - fecha(e.fecha)) / 864e5) + 1);
    const hechos = res.filter((e) => e.fecha <= t).length;
    const primero = res[res.length - 1]; const ultimo = res[0];
    const conRep = partes ? res.filter((e) => ['confirmado', 'borrador'].includes(repDe(e))).length : null;
    const faltan = partes ? res.filter((e) => repDe(e) === 'falta').length : null;
    const opc = (v, txt, sel) => `<option value="${esc(v)}"${sel === v ? ' selected' : ''}>${esc(txt)}</option>`;
    const selCli = `<label class="igcal-bsel"><span>Cliente</span><select data-f="cliente">${opc('', `Todos los clientes (${todos.length})`, estado.cliente)}${[...clientes].sort((a, b) => b[1].n - a[1].n).map(([k, c]) => opc(k, `${c.nombre} (${c.n})`, estado.cliente)).join('')}</select></label>`;
    const selAnio = `<label class="igcal-bsel"><span>Año</span><select data-f="anio">${opc('', `Todos los años (${delCliente.length})`, estado.anio)}${anios.map((a) => opc(a, `${a} (${delCliente.filter((e) => e.fecha.startsWith(a)).length})`, estado.anio)).join('')}</select></label>`;
    const campoFecha = (f, txt) => `<label class="igcal-bsel igcal-bfecha"><span>${txt}</span><input type="date" class="campo" data-fecha="${f}" min="${FECHA_MIN}" max="${FECHA_MAX}" value="${esc(estado[f])}"></label>`;
    const selRango = `${campoFecha('desde', 'Desde')}${campoFecha('hasta', 'Hasta')}`;
    const cuentaRep = (v) => { const prev = estado.reporte; estado.reporte = v; const n = delAnio.filter(pasaRep).length; estado.reporte = prev; return n; };
    const selRep = partes ? `<label class="igcal-bsel"><span>Reporte</span><select data-f="reporte" data-nativo>${[['', 'Con o sin reporte'], ['con', 'Con reporte'], ['confirmado', 'Reporte confirmado'], ['borrador', 'Reporte en borrador'], ['sin', 'Sin reporte'], ['falta', 'Falta reporte (lo lleva)'], ['no', 'No lleva reporte']].map(([v, txt]) => opc(v, `${txt} (${cuentaRep(v)})`, estado.reporte)).join('')}</select></label>` : '';
    const yaGuardada = !estado.buscar && leerGuardadas(ctx).some((g) => filtrosDe(g).join(', ') === estado.filtros.join(', '));
    const pRep = (e) => { const r = repDe(e); return r ? `<span class="igcal-rep ${REPORTE[r][1]}">${REPORTE[r][0]}</span>` : ''; };
    grid.innerHTML = `<div class="igcal-bres">
      <div class="igcal-bsum">
        <div><b>${res.length}</b><span>trabajo${res.length === 1 ? '' : 's'}</span></div>
        <div><b>${hechos}</b><span>hechos (hasta hoy)</span></div>
        <div><b>${res.length - hechos}</b><span>programados</span></div>
        ${partes ? `<div><b>${conRep}</b><span>con reporte${faltan ? ` · <span class="igcal-rep-falta-txt">faltan ${faltan}</span>` : ''}</span></div>` : ''}
        <div><b>${res.length ? corto(primero.fecha) : '—'}</b><span>el primero${res.length ? ` · ${esc(largo(primero.fecha))}` : ''}</span></div>
        <div><b>${res.length ? corto(ultimo.fecha) : '—'}</b><span>el último</span></div>
      </div>
      <div class="igcal-banios">${selCli}${selAnio}${selRango}${selRep}<span class="igcal-bespacio"></span>
        ${estado.filtros.length ? `<button type="button" class="igcal-hoy igcal-bguardar"${yaGuardada ? ' disabled' : ''}>${yaGuardada ? 'Guardada' : 'Guardar búsqueda'}</button>` : ''}
        <button type="button" class="igcal-hoy igcal-blimpiar">Limpiar</button>${ctx.puede('ope', 'exportar') ? '<button type="button" class="igcal-hoy igcal-bexcel">Exportar a Excel</button>' : ''}</div>
      ${ayuda}
      <div class="tabla-contenedor"><table class="tabla igcal-btabla"><thead><tr><th>Fecha</th><th class="num">Días</th><th>Cliente</th><th>Sitio</th><th>Trabajo</th>${partes ? '<th>Reporte</th>' : ''}</tr></thead><tbody>
      ${res.length ? res.map((e) => `<tr data-id="${e.id}" class="${e.fecha > t ? 'igcal-futuro' : ''}"><td>${corto(e.fecha)}${evFin(e) > e.fecha ? ` <span class="texto-suave">→ ${corto(evFin(e))}</span>` : ''}</td>
        <td class="num">${dias(e)}</td><td><span class="igcal-bcli"><i style="background:${esc(e.color)}"></i>${esc(e.ubic || '—')}</span></td><td>${esc(e.sitio)}</td>
        <td><strong>${esc(e.titulo)}</strong>${e.desc ? `<div class="texto-suave texto-chico igcal-bdesc">${esc(e.desc)}</div>` : ''}</td>${partes ? `<td>${pRep(e)}</td>` : ''}</tr>`).join('')
        : `<tr><td colspan="6" class="tabla-vacia">Ningún trabajo con estos filtros.</td></tr>`}
      </tbody></table></div></div>`;
    grid.querySelectorAll('tr[data-id]').forEach((r) => r.addEventListener('click', () => abrir(r.dataset.id)));
    grid.querySelectorAll('select[data-f]').forEach((sel) => sel.addEventListener('change', () => {
      estado[sel.dataset.f] = sel.value;
      if (sel.dataset.f === 'cliente') estado.anio = '';
      render();
    }));
    // Se escribe o se elige en el calendario del campo; solo cuenta una fecha completa (mientras se digita el año no se rearma)
    grid.querySelectorAll('input[data-fecha]').forEach((inp) => {
      const aplicar = () => {
        const v = inp.value;
        if (v && !fechaValida(v)) return;
        if (estado[inp.dataset.fecha] === v) return;
        estado[inp.dataset.fecha] = v;
        if (estado.desde && estado.hasta && estado.desde > estado.hasta) estado[inp.dataset.fecha === 'desde' ? 'hasta' : 'desde'] = v;
        render();
      };
      inp.addEventListener('change', aplicar);
      inp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') aplicar(); });
    });
    grid.querySelector('.igcal-blimpiar').addEventListener('click', () => usar([]));
    grid.querySelector('.igcal-bguardar')?.addEventListener('click', () => abrirFormulario({
      titulo: 'Guardar búsqueda', mensaje: `Queda como botón arriba del calendario en este navegador: ${estado.filtros.join(' · ')}`,
      campos: [{ id: 'nombre', etiqueta: 'Nombre', requerido: true, ayuda: 'Ej: Cámaras de frío Cermaq' }],
      alGuardar: ({ nombre }) => {
        const q = estado.filtros.join(', ');
        escribirGuardadas(ctx, [...leerGuardadas(ctx).filter((g) => filtrosDe(g).join(', ') !== q), { nombre: nombre.trim(), filtros: [...estado.filtros] }]); render();
      },
    }));
    grid.querySelector('.igcal-bexcel')?.addEventListener('click', async () => {
      try {
        const { nuevoExcel } = await import('../../../core/excel.js?v=7092fa90');
        const x = await nuevoExcel(ctx, { titulo: 'Trabajos', subtitulo: `Búsqueda: ${consultaTxt}${estado.cliente ? ` · ${clientes.get(estado.cliente)?.nombre ?? ''}` : ''}${estado.anio ? ` · ${estado.anio}` : ''}${estado.desde || estado.hasta ? ` · ${estado.desde ? `desde ${corto(estado.desde)}` : ''}${estado.desde && estado.hasta ? ' ' : ''}${estado.hasta ? `hasta ${corto(estado.hasta)}` : ''}` : ''} · ${res.length} trabajos` });
        x.tabla({ columnas: [{ t: 'Fecha', tipo: 'fecha' }, { t: 'Hasta', tipo: 'fecha' }, { t: 'Días', tipo: 'numero' }, 'Cliente', 'Sitio', 'Trabajo', 'Descripción', ...(partes ? ['Reporte'] : [])],
          filas: [...res].reverse().map((e) => [e.fecha, evFin(e), dias(e), e.ubic, e.sitio, e.titulo, e.desc, ...(partes ? [REPORTE[repDe(e)]?.[0] ?? ''] : [])]) });
        await x.guardar(`trabajos-${consultaTxt.replace(/[^\p{L}\p{N}]+/gu, '-').toLowerCase().slice(0, 60) || 'busqueda'}`);
      } catch (err) { avisar(err.message, 'error'); }
    });
  }

  // ---------- Ventanas
  function ventana({ cabeza, titulo: t, cuerpo, ancho = '' }) {
    const box = el('div', { class: `igcal-box ${ancho}` });
    const fondo = el('div', { class: 'igcal-modal igcal' }, box);
    const cerrar = () => { fondo.remove(); document.removeEventListener('keydown', tecla); };
    const tecla = (ev) => { if (ev.key === 'Escape') cerrar(); };
    box.innerHTML = `<div class="igcal-mhead" style="background:${cabeza}"><h3>${esc(t)}</h3><button type="button" aria-label="Cerrar">×</button></div><div class="igcal-mbody">${cuerpo}</div>`;
    box.querySelector('.igcal-mhead button').addEventListener('click', cerrar);
    fondo.addEventListener('click', (ev) => { if (ev.target === fondo) cerrar(); });
    document.addEventListener('keydown', tecla);
    document.body.append(fondo);
    return { box, cerrar };
  }
  function rangoTexto(e) {
    const d = fecha(e.fecha);
    if (e.dias) return `${e.dias.length} días: ${e.dias.map((x) => { const y = fecha(x); return `${y.getDate()} ${MES[y.getMonth()].slice(0, 3)}`; }).join(', ')}`;
    if (e.fin && e.fin > e.fecha) {
      const d2 = fecha(e.fin); const n = Math.round((d2 - d) / 86400000) + 1;
      return `Del ${d.getDate()} ${MES[d.getMonth()].slice(0, 3)} al ${d2.getDate()} ${MES[d2.getMonth()].slice(0, 3)} ${d2.getFullYear()} · ${n} días`;
    }
    return `${d.getDate()} de ${MES[d.getMonth()]} ${d.getFullYear()}`;
  }
  function abrir(id, dia = null) {   // dia: el día desde el que se abrió (lo propone al eliminar)
    const e = EVENTS.find((x) => String(x.id) === String(id)); if (!e) return;
    const v = ventana({
      cabeza: `linear-gradient(135deg,${esc(e.color)},#0c0f2e)`, titulo: e.titulo,
      cuerpo: `<div class="igcal-row">${SVG.cal}<b>${rangoTexto(e)}</b>${e.hora ? ` · ${esc(e.hora)}` : ''}</div>`
        + (e.turno ? `<div class="igcal-row igcal-turno-fila t-${e.turno}">${icoTurno(e, 18)}<span><b>${TURNOS[e.turno].nombre}</b> · ${esc(textoTurno(e.raw.hora_inicio, e.raw.hora_fin).replace(/^[^:]+: /, ''))}</span></div>` : '')
        + (e.ubic ? `<div class="igcal-row">${SVG.pin}Cliente:<span class="igcal-chip" style="background:${esc(e.color)}">${esc(e.ubic)}</span>${e.sitio ? ` <span style="font-weight:600">· ${esc(e.sitio)}</span>` : ''}</div>` : '')
        + (dotTotal(e.dot) ? `<div class="igcal-row">${SVG.pers}<span><b>${dotTotal(e.dot)}</b> necesarias · ${esc(dotTexto(e.dot))}</span></div>` : '')
        + '<div class="igcal-lbl">Tareas</div><div class="igcal-tchk"></div>'
        + '<div class="igcal-lbl">Observaciones</div><div class="igcal-obs"></div>'
        + `<div class="igcal-btns"><a class="igcal-hoy" style="text-decoration:none" href="${ctx.ruta('ope.plan', { f: e.id, d: dia && enDia(e, dia) ? dia : e.fecha })}">Planificar</a>${puedeEliminar ? '<button type="button" class="igcal-del" data-a="del">Eliminar</button>' : ''}${puedeEditar ? '<button type="button" class="igcal-hoy" data-a="mover" title="Cambiar este día a otra fecha, con su planificación">Mover día</button>' : ''}${puedeEditar && puedeEliminar ? '<button type="button" class="igcal-hoy" data-a="unir" title="Juntar con otra faena duplicada">Unir con otra</button>' : ''}${puedeEditar ? '<button type="button" class="igcal-add" data-a="edit">✎ Editar</button>' : ''}</div>`,
    });
    v.box.querySelector('[data-a="edit"]')?.addEventListener('click', () => { v.cerrar(); abrirForm(e, { dia }); });
    v.box.querySelector('[data-a="mover"]')?.addEventListener('click', () => { v.cerrar(); abrirMover(e, dia); });
    v.box.querySelector('[data-a="unir"]')?.addEventListener('click', () => { v.cerrar(); unir(e); });
    detalleExtra(v.box, e);
    v.box.querySelector('[data-a="del"]')?.addEventListener('click', () => { v.cerrar(); abrirBorrado(e, dia); });
    v.box.querySelector('a.igcal-hoy')?.addEventListener('click', () => v.cerrar());
  }
  // Tareas con casilla (quién y cuándo) y observaciones con autor y fecha: basta con ver Faenas
  async function detalleExtra(box, e) {
    const cajaT = box.querySelector('.igcal-tchk'); const cajaO = box.querySelector('.igcal-obs');
    const [{ data: obs }, us] = await Promise.all([
      ctx.api.from('ope_faena_obs').select('*').eq('faena_id', e.id).order('created_at'),
      ctx.api.rpc('nombres_usuarios', { p_empresa: ctx.empresa.id }),
    ]);
    const quien = new Map((us.data ?? []).map((u) => [u.user_id, u.nombre]));
    // Lista de tareas: las del trabajo + las agregadas al marcar
    let lista = [...e.tareas.map((t) => ({ t, ok: false })), ...e.tchk.filter((x) => !e.tareas.some((t) => t.trim().toLowerCase() === String(x.t).trim().toLowerCase()))];
    lista = lista.map((x) => ({ ...x, ...(e.tchk.find((y) => String(y.t).trim().toLowerCase() === String(x.t).trim().toLowerCase()) ?? {}) }));
    const guardarT = async () => {
      const { error } = await ctx.api.rpc('ope_tareas_set', { p_faena: e.id, p_tareas: lista });
      if (error) { avisar(error.message, 'error'); return false; }
      e.tchk = lista; e.raw.tareas_check = lista; return true;
    };
    const pintarT = () => {
      cajaT.replaceChildren(...lista.map((x, i) => {
        const cb = el('input', { type: 'checkbox', checked: !!x.ok });
        cb.addEventListener('change', async () => {
          lista[i] = { ...x, ok: cb.checked, por: cb.checked ? ctx.usuario?.id ?? null : null, at: cb.checked ? new Date().toISOString() : null };
          if (!(await guardarT())) cb.checked = !cb.checked; else pintarT();
        });
        return el('label', { class: 'igcal-tline' }, cb, el('span', {}, x.t), x.ok && x.at ? el('small', {}, `${quien.get(x.por) ?? ''} · ${new Date(x.at).toLocaleDateString('es-CL')}`) : null);
      }), (() => {
        const i = el('input', { type: 'text', placeholder: 'Agregar tarea y Enter…' });
        i.addEventListener('keydown', async (ev) => { if (ev.key !== 'Enter' || !i.value.trim()) return; lista.push({ t: i.value.trim(), ok: false }); if (await guardarT()) pintarT(); });
        return el('div', { class: 'igcal-tadd' }, i);
      })());
    };
    pintarT();
    const pintarO = (l) => {
      const t = el('textarea', { rows: 2, placeholder: 'Agregar observación (queda con tu nombre y la fecha)…' });
      const b = el('button', { type: 'button', class: 'igcal-mini' }, 'Agregar');
      b.addEventListener('click', async () => {
        if (!t.value.trim() || b.disabled) return;
        b.disabled = true;   // doble toque no deja dos observaciones
        const { data, error } = await ctx.api.from('ope_faena_obs').insert({ empresa_id: ctx.empresa.id, faena_id: e.id, texto: t.value.trim() }).select('*').single();
        b.disabled = false;
        if (error) { avisar(error.message, 'error'); return; }
        pintarO([...l, data]);
      });
      cajaO.replaceChildren(...(l.length ? l.map((o) => el('div', { class: 'igcal-obsi' }, el('small', {}, `${quien.get(o.autor) ?? 'Sin autor'} · ${new Date(o.created_at).toLocaleDateString('es-CL')}`), el('span', {}, o.texto)))
        : [el('small', { class: 'igcal-hint' }, 'Sin observaciones.')]), el('div', { class: 'igcal-oadd' }, t, b));
    };
    pintarO(obs ?? []);
  }
  // Unir con otra faena del mismo cliente (la elegida se junta dentro de esta)
  function unir(e) {
    const candidatas = EVENTS.filter((x) => x.id !== e.id && x.terceroId === e.terceroId).sort((a, b) => Math.abs(fecha(a.fecha) - fecha(e.fecha)) - Math.abs(fecha(b.fecha) - fecha(e.fecha))).slice(0, 40);
    if (!candidatas.length) { avisar('No hay otra faena de este cliente para unir.', 'error'); return; }
    abrirFormulario({
      titulo: `Unir con "${e.titulo}"`,
      mensaje: 'La faena elegida se junta dentro de esta: se suman sus días y pasan su planificación, partes y fotos, marcajes, gastos y observaciones. La elegida queda eliminada.',
      campos: [{ id: 'otra', etiqueta: 'Faena a unir', opciones: candidatas.map((x) => [x.id, `${rangoTexto(x)} · ${x.titulo}${x.sitio ? ` · ${x.sitio}` : ''}`]) }],
      textoGuardar: 'Unir',
      alGuardar: async (v) => {
        const { data, error } = await ctx.api.rpc('ope_unir', { p_dest: e.id, p_orig: v.otra });
        if (error) throw new Error(error.message);
        avisar(`Unidas: ${data.dias} días${data.plan_descartados ? ` (${data.plan_descartados} día(s) de planificación repetidos quedaron en la eliminada)` : ''}.`);
        recargar();
      },
    });
  }
  function abrirDia(f) {
    const evs = evsDe(f); if (!evs.length) { nuevoEn(f); return; }
    const d = fecha(f);
    const v = ventana({
      cabeza: 'linear-gradient(135deg,#1a1f6e,#0c0f2e)', titulo: `Todo el ${d.getDate()} de ${MES[d.getMonth()]}`,
      cuerpo: evs.map((e) => `<div class="igcal-row click" data-id="${e.id}"><span class="igcal-chip" style="background:${esc(e.color)}">&nbsp;</span> ${esc(e.titulo)}${e.ubic ? ` · ${esc(e.ubic)}` : ''}${e.sitio ? ` · ${esc(e.sitio)}` : ''}</div>`).join('')
        + (puedeCrear ? '<div class="igcal-btns"><button type="button" class="igcal-add" data-a="add">＋ Agregar aquí</button></div>' : ''),
    });
    v.box.querySelectorAll('[data-id]').forEach((r) => r.addEventListener('click', () => { v.cerrar(); abrir(r.dataset.id, f); }));
    v.box.querySelector('[data-a="add"]')?.addEventListener('click', () => { v.cerrar(); nuevoEn(f); });
  }
  function abrirDiaUbic(f, ubic, sit) {
    const U = ubic.toUpperCase(); const S = (sit ?? '').toUpperCase();
    const evs = evsDe(f).filter((e) => e.ubic.toUpperCase() === U && e.sitio.toUpperCase() === S); if (!evs.length) return;
    const d = fecha(f); const lbl = `${ubic}${sit ? ` · ${sit}` : ''}`;
    const v = ventana({
      cabeza: `linear-gradient(135deg,${esc(evs[0].color)},#0c0f2e)`, titulo: `${lbl} · ${d.getDate()} ${MES[d.getMonth()].slice(0, 3)}`,
      cuerpo: evs.map((e) => `<div class="igcal-row click" data-id="${e.id}"><span class="igcal-chip" style="background:${esc(e.color)}">&nbsp;</span> ${icoTurno(e)}${esc(e.titulo)}${e.hora ? ` · ${esc(e.hora)}` : ''}</div>`).join('')
        + (puedeCrear ? `<div class="igcal-btns"><button type="button" class="igcal-add" data-a="add">＋ Agregar a ${esc(lbl)}</button></div>` : ''),
    });
    v.box.querySelectorAll('[data-id]').forEach((r) => r.addEventListener('click', () => { v.cerrar(); abrir(r.dataset.id, f); }));
    v.box.querySelector('[data-a="add"]')?.addEventListener('click', () => { v.cerrar(); nuevoEn(f, evs[0].terceroId, sit); });
  }
  function nuevoEn(f, terceroId, sit) { if (puedeCrear) abrirForm(null, { fecha: f, terceroId, sitio: sit }); }

  // Borrar: solo este o toda la serie (las faenas se marcan como eliminadas, no se borran de la base)
  // Una faena de varios días es un solo registro: "solo ese día" lo saca de sus días y el resto del trabajo queda igual (Enzo, 2026-11-09)
  function diasDeTrabajo(e) {
    if (e.dias) return [...e.dias].sort();
    const out = []; const fin = e.fin || e.fecha;
    for (let d = fecha(e.fecha); iso(d) <= fin; d.setDate(d.getDate() + 1)) out.push(iso(d));
    return out;
  }
  // Mover UN día (Faenas 012, reporte de Jorge 2026-12-04): cambia ese día y su planificación va con él (ope_mover_dia)
  function abrirMover(e, dia = null) {
    const dias = diasDeTrabajo(e); const varios = dias.length > 1;
    const etiquetaDia = (f) => { const d = fecha(f); return `${DIAS[d.getDay()]} ${d.getDate()} de ${MES[d.getMonth()]} ${d.getFullYear()}`; };
    const desde0 = dias.includes(dia) ? dia : dias[0];
    const v = ventana({
      cabeza: `linear-gradient(135deg,${esc(e.color)},#0c0f2e)`, titulo: 'Mover día',
      cuerpo: `<p style="font-size:.92rem;line-height:1.6;margin:0 0 14px">${varios ? `Este trabajo tiene <b>${dias.length} días</b>. Se mueve solo el que elijas; los otros quedan igual.` : 'Elige la nueva fecha del trabajo.'} La planificación de ese día (personas y vehículos) se mueve con él.</p>`
        + '<div class="igcal-fgrid">'
        + (varios ? `<label class="full"><span>Día que se mueve</span><select data-a="desde" data-nativo style="width:100%">${dias.map((f) => `<option value="${f}"${f === desde0 ? ' selected' : ''}>${etiquetaDia(f)}</option>`).join('')}</select></label>` : `<div class="full"><span class="igcal-hint">Hoy está el ${etiquetaDia(desde0)}</span></div>`)
        + `<label class="full"><span>Nueva fecha</span><input type="date" data-a="hasta" min="${FECHA_MIN}" max="${FECHA_MAX}" value="${desde0 === hoy() ? '' : hoy()}"></label>`
        + '<div class="full igcal-hint" data-a="resumen"></div></div>'
        + '<div class="igcal-btns"><button type="button" class="igcal-hoy" data-a="no">Cancelar</button><button type="button" class="igcal-add" data-a="si">Mover</button></div>',
    });
    const $v = (s) => v.box.querySelector(s);
    const desde = () => $v('[data-a="desde"]')?.value ?? desde0;
    const resumen = () => {
      const h = $v('[data-a="hasta"]').value;
      $v('[data-a="resumen"]').textContent = !h ? '' : h === desde() ? 'Es el mismo día.' : dias.includes(h) ? `El trabajo ya tiene el ${etiquetaDia(h)}.` : `${etiquetaDia(desde())} → ${etiquetaDia(h)}`;
    };
    $v('[data-a="hasta"]').addEventListener('input', resumen); $v('[data-a="desde"]')?.addEventListener('change', resumen); resumen();
    $v('[data-a="no"]').addEventListener('click', v.cerrar);
    $v('[data-a="si"]').addEventListener('click', async (ev) => {
      const btn = ev.currentTarget;   // después del await currentTarget vale null
      const h = $v('[data-a="hasta"]').value; const d = desde();
      if (!h || !fechaValida(h)) { avisar('Elige la nueva fecha.', 'error'); return; }
      if (h === d) { v.cerrar(); return; }
      btn.disabled = true;
      const { data, error } = await ctx.api.rpc('ope_mover_dia', { p_faena: e.id, p_desde: d, p_hasta: h });
      if (error) { avisar(error.message, 'error'); btn.disabled = false; return; }
      avisar(`Movido al ${etiquetaDia(h)}${data?.plan ? ', con su planificación' : ''}.`);
      v.cerrar(); recargar();
    });
  }
  function abrirBorrado(e, dia = null) {
    const serie = !!e.serie && EVENTS.filter((x) => x.serie === e.serie).length > 1;
    const dias = diasDeTrabajo(e); const varios = dias.length > 1;
    const etiquetaDia = (f) => { const d = fecha(f); return `${DIAS[d.getDay()]} ${d.getDate()} de ${MES[d.getMonth()]}`; };
    const pregunta = varios ? `Este trabajo dura <b>${dias.length} días</b>. ¿Qué quieres eliminar?` : serie ? 'Este trabajo es parte de una <b>serie repetida</b>. ¿Qué quieres eliminar?' : '¿Seguro que quieres eliminar este trabajo?';
    const v = ventana({
      cabeza: 'linear-gradient(135deg,#dc2626,#7f1d1d)', titulo: 'Eliminar trabajo', ancho: '',
      cuerpo: `<p style="font-size:.92rem;line-height:1.6;margin:0 0 16px">${pregunta}</p>`
        + '<div style="display:flex;flex-direction:column;gap:9px">'
        + (varios ? `<select data-a="dia" data-nativo aria-label="Día a eliminar" style="width:100%">${dias.map((f) => `<option value="${f}"${f === dia ? ' selected' : ''}>${etiquetaDia(f)}</option>`).join('')}</select><button type="button" class="igcal-del" data-a="dia-solo" style="width:100%">Eliminar solo ese día</button>` : '')
        + `<button type="button" class="igcal-del" data-a="uno" style="width:100%">${varios ? `Eliminar los ${dias.length} días` : serie ? 'Eliminar solo este' : 'Eliminar'}</button>`
        + (serie ? '<button type="button" class="igcal-del" data-a="serie" style="width:100%;background:#dc2626;color:#fff;border-color:#dc2626">Eliminar toda la serie</button>' : '')
        + '<button type="button" class="igcal-hoy" data-a="no" style="width:100%">Cancelar</button></div>',
    });
    const borrar = async (filtro) => {
      const { data, error } = await filtro(ctx.api.from('ope_faenas').update({ deleted_at: new Date().toISOString() })).select('id');
      if (error || !data?.length) { avisar(error?.message ?? 'No tienes permiso para eliminar.', 'error'); return; }
      avisar(data.length > 1 ? `Se eliminaron ${data.length} trabajos.` : 'Trabajo eliminado.');
      v.cerrar(); document.querySelector('.igcal-modal.form')?.remove(); recargar();
    };
    const quitarDia = async (f) => {
      const resto = dias.filter((x) => x !== f);
      const { data, error } = await ctx.api.from('ope_faenas').update({ dias: resto.length > 1 ? resto : null, fecha_inicio: resto[0], fecha_fin: resto[resto.length - 1] }).eq('id', e.id).select('id');
      if (error || !data?.length) { avisar(error?.message ?? 'No tienes permiso para eliminar.', 'error'); return; }
      avisar(`Se quitó el ${etiquetaDia(f)}. El trabajo sigue los otros ${resto.length === 1 ? 'día' : `${resto.length} días`}.`);
      v.cerrar(); document.querySelector('.igcal-modal.form')?.remove(); recargar();
    };
    v.box.querySelector('[data-a="dia-solo"]')?.addEventListener('click', () => quitarDia(v.box.querySelector('[data-a="dia"]').value));
    v.box.querySelector('[data-a="uno"]').addEventListener('click', () => borrar((q) => q.eq('id', e.id)));
    v.box.querySelector('[data-a="serie"]')?.addEventListener('click', () => borrar((q) => q.eq('serie_id', e.serie).eq('empresa_id', ctx.empresa.id)));
    v.box.querySelector('[data-a="no"]').addEventListener('click', v.cerrar);
  }

  // ---------- Formulario nuevo / editar trabajo
  function abrirForm(e, pre = {}) {
    let tareas = e ? [...e.tareas] : [];
    const box = el('div', { class: 'igcal-box igcal-ffbox' });
    const fondo = el('div', { class: 'igcal-modal igcal form' }, box);
    const conReportes = ctx.hayVista?.('reportes.lista');
    const opcionesCli = base.clientes.map((c) => `<option value="${c.id}">${esc(c.nombre)}</option>`).join('');
    const rolHtml = ROLES.map(([k, n, col]) => `<div class="igcal-rol"><span class="igcal-rl"><i style="background:${col}"></i>${n}</span><div class="igcal-step"><button type="button" data-d="-1" aria-label="Menos">−</button><input type="number" data-rol="${k}" min="0" max="99" placeholder="0"><button type="button" data-d="1" aria-label="Más">+</button></div></div>`).join('');
    box.innerHTML = `
      <div class="igcal-mhead igcal-ffhead"><div><h3>${e ? 'Editar trabajo' : 'Nuevo trabajo'}</h3><p class="igcal-ffsub">Lo que pongas en <b>Personas</b> y <b>Tareas</b> aparece en Planificación al armar la faena.</p></div><button type="button" data-a="x" aria-label="Cerrar">×</button></div>
      <div class="igcal-ffbody">
        <div class="igcal-ffcol">
          <section class="igcal-ffsec igcal-o1"><h4><svg viewBox="0 0 24 24"><rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>Trabajo</h4>
            <div class="igcal-fgrid">
              <label class="full"><span>Título <i class="igcal-req">*</i></span><input type="text" name="titulo" class="igcal-big" placeholder="Ej: Limpieza estanque"></label>
              <label><span>Empresa / Cliente <i class="igcal-req">*</i></span><select name="cliente"><option value="">— elige cliente —</option>${opcionesCli}</select></label>
              <label><span>Ubicación / Sitio <i class="igcal-req">*</i></span><input type="text" name="sitio" list="igcal-sitios" placeholder="Ej: Chinquihue"></label>
              <datalist id="igcal-sitios"></datalist>
              <span class="full igcal-hint" style="margin-top:-6px">Solo clientes registrados. ¿Falta uno? Agrégalo en Clientes y proveedores. El sitio sugiere los ya usados por ese cliente.</span>
              ${conReportes ? '<label class="full igcal-check"><input type="checkbox" name="informe"><span>Lleva reporte de trabajo</span></label>' : ''}
              <label class="full igcal-check"><input type="checkbox" name="ast"><span>Lleva AST (imprimir y llevar a terreno)</span></label>
              <label class="full igcal-check"><input type="checkbox" name="permiso"><span>Exige permiso de trabajo (imprimir y llevar a terreno)</span></label>
              <label class="full">${e ? 'Nueva observación' : 'Observación'} <span class="igcal-opt">(queda con tu nombre y la fecha; las anteriores se ven en el detalle)</span><textarea name="desc" rows="3" placeholder="Detalle, materiales, accesos, contacto en sitio…"></textarea></label>
            </div></section>
          <section class="igcal-ffsec igcal-o4"><h4><svg viewBox="0 0 24 24"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>Tareas <span class="igcal-fcnt" data-a="tcnt"></span></h4>
            <ol class="igcal-tareas"></ol>
            <div class="igcal-tadd"><input type="text" name="tarea" placeholder="Escribe una tarea y presiona Enter…" autocomplete="off"><button type="button" class="igcal-mini" data-a="tadd">Agregar</button></div></section>
        </div>
        <div class="igcal-ffcol igcal-ffside">
          <section class="igcal-ffsec igcal-o2"><h4><svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="17" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>Cuándo</h4>
            <div class="igcal-fgrid">
              <div class="full igcal-modo"><button type="button" data-modo="seguidos">Días seguidos</button><button type="button" data-modo="eleccion">Días a elección</button></div>
              <label data-seg><span>Inicio <i class="igcal-req">*</i></span><input type="date" name="fecha" min="${FECHA_MIN}" max="${FECHA_MAX}"></label>
              <label data-seg><span>Fin <span class="igcal-opt">(si dura varios días)</span></span><input type="date" name="fin" min="${FECHA_MIN}" max="${FECHA_MAX}"></label>
              <div class="full igcal-mini-cal" hidden></div>
              <div class="full igcal-dur"></div>
              <label class="full">Horario<input type="text" name="hora" placeholder="09:00 - 13:00 o Todo el día"></label>
              <div class="full igcal-chips"></div>
            </div></section>
          <section class="igcal-ffsec igcal-o3"><h4><svg viewBox="0 0 24 24"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></svg>Personas necesarias <span class="igcal-fcnt" data-a="ptot"></span></h4>
            <div class="igcal-roles">${rolHtml}</div>
            <span class="igcal-hint">Cupo que verás en Planificación, con el color de cada rol (se puede ajustar por día allá).</span></section>
          <section class="igcal-ffsec igcal-o5"><h4><svg viewBox="0 0 24 24"><path d="M17 1l4 4-4 4"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><path d="M7 23l-4-4 4-4"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>Repetir</h4>
            <div class="igcal-rep">
              <select name="repetir"><option value="no">No repetir</option><option value="dia">Cada día</option><option value="semana">Cada semana</option><option value="quincena">Cada 2 semanas</option><option value="mes">Cada mes</option></select>
              <label class="igcal-inl" data-a="cadaw" style="display:none">cada<input type="number" name="cada" min="1" max="60" value="1"></label>
              <label class="igcal-inl" data-a="vecesw" style="display:none">veces<input type="number" name="veces" min="2" max="52" value="4"></label>
            </div>
            <span class="igcal-hint" data-a="rephint" style="display:none"></span></section>
        </div>
      </div>
      <div class="igcal-fffoot">${e && puedeEliminar ? '<button type="button" class="igcal-del" data-a="del">Eliminar</button>' : ''}<span class="igcal-kbd">Ctrl + Enter para guardar</span><button type="button" class="igcal-hoy" data-a="cancel">Cancelar</button><button type="button" class="igcal-add" data-a="save">Guardar</button></div>`;
    const $ = (s) => box.querySelector(s);
    const campo = (n) => box.querySelector(`[name="${n}"]`);
    const cerrar = () => { fondo.remove(); document.removeEventListener('keydown', tecla); };
    const tecla = (ev) => { if (ev.key === 'Escape') cerrar(); else if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); if (!ev.repeat) guardar(); } };
    document.addEventListener('keydown', tecla);
    $('[data-a="x"]').addEventListener('click', cerrar);
    $('[data-a="cancel"]').addEventListener('click', cerrar);
    $('[data-a="del"]')?.addEventListener('click', () => abrirBorrado(e, pre.dia ?? null));

    // Valores iniciales
    campo('titulo').value = e?.titulo ?? '';
    campo('cliente').value = e?.terceroId ?? pre.terceroId ?? '';
    campo('sitio').value = e?.sitio ?? pre.sitio ?? '';
    campo('fecha').value = e?.fecha ?? pre.fecha ?? hoy();
    campo('fin').value = e?.fin ?? '';
    campo('hora').value = e?.hora ?? '';
    box.querySelectorAll('[data-rol]').forEach((i) => { i.value = e?.dot?.[i.dataset.rol] || ''; });

    // Lleva reporte: marcado según el cliente hasta que se cambie a mano en este trabajo (sin tocar, sigue lo que diga el cliente)
    const informe = campo('informe');
    let informeTocado = false;
    const informeCliente = () => !!base.clientes.find((c) => c.id === campo('cliente').value)?.pideInforme;
    if (informe) {
      informe.checked = e?.raw.pide_informe ?? informeCliente();
      informe.addEventListener('change', () => { informeTocado = true; });
      campo('cliente').addEventListener('change', () => { if (!informeTocado && e?.raw.pide_informe == null) informe.checked = informeCliente(); });
    }

    // AST y permiso de trabajo (Faenas 006): igual que "Lleva reporte", según el cliente hasta que se cambie a mano
    const tocados = new Set();
    const deCliente = (k) => !!base.clientes.find((c) => c.id === campo('cliente').value)?.[k];
    for (const [nombre, col, k] of [['ast', 'pide_ast', 'pideAst'], ['permiso', 'pide_permiso', 'pidePermiso']]) {
      const i = campo(nombre); if (!i) continue;
      i.checked = e?.raw[col] ?? deCliente(k);
      i.addEventListener('change', () => tocados.add(col));
      campo('cliente').addEventListener('change', () => { if (!tocados.has(col) && e?.raw[col] == null) i.checked = deCliente(k); });
    }

    // Sitios sugeridos: los del cliente y los ya usados en sus trabajos
    const pintarSitios = () => {
      const cli = campo('cliente').value; const set = new Set();
      base.sitios.filter((s) => s.tercero_id === cli && s.activo !== false).forEach((s) => set.add(s.nombre));
      EVENTS.filter((x) => x.terceroId === cli && x.sitio).forEach((x) => set.add(x.sitio));
      $('#igcal-sitios').innerHTML = [...set].sort().map((s) => `<option value="${esc(s)}"></option>`).join('');
    };
    campo('cliente').addEventListener('change', pintarSitios); pintarSitios();

    // Tareas
    const pintarTareas = () => {
      const ol = $('.igcal-tareas');
      ol.innerHTML = tareas.map((t, i) => `<li><input value="${esc(t)}" data-i="${i}" aria-label="Tarea ${i + 1}"><button type="button" data-i="${i}" title="Quitar tarea" aria-label="Quitar">×</button></li>`).join('');
      $('[data-a="tcnt"]').textContent = tareas.length || '';
      ol.querySelectorAll('input').forEach((inp) => {
        inp.addEventListener('input', () => { tareas[+inp.dataset.i] = inp.value; });
        inp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && !ev.ctrlKey) { ev.preventDefault(); campo('tarea').focus(); } });
      });
      ol.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { tareas.splice(+b.dataset.i, 1); pintarTareas(); }));
    };
    const agregarTarea = () => { const v = campo('tarea').value.trim(); if (!v) return; tareas.push(v); campo('tarea').value = ''; pintarTareas(); campo('tarea').focus(); };
    $('[data-a="tadd"]').addEventListener('click', agregarTarea);
    campo('tarea').addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && !ev.ctrlKey) { ev.preventDefault(); agregarTarea(); } });
    campo('tarea').addEventListener('paste', (ev) => {   // pegar una lista crea una tarea por línea
      const t = ev.clipboardData?.getData('text') ?? ''; if (!t.includes('\n')) return; ev.preventDefault();
      t.split(/\r?\n+/).map((x) => x.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim()).filter(Boolean).forEach((x) => tareas.push(x)); pintarTareas();
    });
    pintarTareas();

    // Personas necesarias
    const dotForm = () => Object.fromEntries([...box.querySelectorAll('[data-rol]')].map((i) => [i.dataset.rol, Math.max(0, parseInt(i.value, 10) || 0)]));
    const totPers = () => { const t = dotTotal(dotForm()); $('[data-a="ptot"]').textContent = t ? `${t} en total` : ''; };
    box.querySelectorAll('.igcal-step button').forEach((b) => b.addEventListener('click', () => {
      const inp = b.parentNode.querySelector('input'); const n = (parseInt(inp.value, 10) || 0) + Number(b.dataset.d);
      inp.value = n <= 0 ? '' : Math.min(n, 99); totPers();
    }));
    box.querySelectorAll('[data-rol]').forEach((i) => i.addEventListener('input', totPers)); totPers();

    // Horario: "Todo el día" y los 4 horarios más usados
    const pintarChips = () => {
      const cnt = new Map(); EVENTS.forEach((x) => { if (x.hora) cnt.set(x.hora, (cnt.get(x.hora) ?? 0) + 1); });
      const top = ['Todo el día', ...[...cnt.keys()].sort((a, b) => cnt.get(b) - cnt.get(a)).slice(0, 4)];
      const cur = campo('hora').value.trim();
      $('.igcal-chips').innerHTML = top.map((h) => `<button type="button" class="${h === cur ? 'on' : ''}" data-h="${esc(h)}">${esc(h)}</button>`).join('');
      $('.igcal-chips').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { campo('hora').value = b.dataset.h; pintarChips(); }));
    };
    campo('hora').addEventListener('input', () => { const v = campo('hora').value.trim(); $('.igcal-chips').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.h === v)); });
    pintarChips();

    // Duración
    const actualizarDur = () => {
      const fi = campo('fecha').value; const ff = campo('fin').value; const d = $('.igcal-dur');
      if (!fi) { d.textContent = ''; return; }
      if (!fechaValida(fi) || (ff && !fechaValida(ff))) { d.textContent = 'Revisa el año de la fecha.'; return; }
      const a = fecha(fi);
      if (ff && ff < fi) { d.textContent = 'La fecha de fin es anterior al inicio; se guardará como trabajo de un día.'; return; }
      if (ff && ff > fi) { const b = fecha(ff); d.textContent = `${Math.round((b - a) / 86400000) + 1} días · del ${a.getDate()} ${MES[a.getMonth()].slice(0, 3)} al ${b.getDate()} ${MES[b.getMonth()].slice(0, 3)}`; return; }
      d.textContent = `1 día · ${DIAS[a.getDay()]} ${a.getDate()} de ${MES[a.getMonth()]}`;
    };
    campo('fin').addEventListener('change', actualizarDur); actualizarDur();

    // Días a elección: mini calendario con casillas (la faena sigue siendo una sola)
    let modo = e?.dias ? 'eleccion' : 'seguidos';
    const elegidos = new Set(e?.dias ?? []);
    let mesMini = (pre.dia ?? e?.fecha ?? pre.fecha ?? hoy()).slice(0, 7);   // en el mes del día que se abrió (Jorge, 2026-12-04)
    const pintarMini = () => {
      const [y, m] = mesMini.split('-').map(Number);
      const ini = (new Date(y, m - 1, 1).getDay() + 6) % 7; const dim = new Date(y, m, 0).getDate();
      const celdas = [...Array(ini).fill(''), ...Array.from({ length: dim }, (_, i) => `${mesMini}-${String(i + 1).padStart(2, '0')}`)];
      const caja = $('.igcal-mini-cal');
      caja.innerHTML = `<div class="igcal-mini-nav"><button type="button" data-m="-1" aria-label="Mes anterior">‹</button><b>${MES[m - 1]} ${y}</b><button type="button" data-m="1" aria-label="Mes siguiente">›</button></div>`
        + `<div class="igcal-mini-grid">${['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((d) => `<span class="dow">${d}</span>`).join('')}${celdas.map((d) => (d ? `<label class="${elegidos.has(d) ? 'on' : ''}${d === pre.dia ? ' abierto' : ''}"${d === pre.dia ? ' title="Día desde el que abriste el trabajo"' : ''}><input type="checkbox" data-d="${d}" ${elegidos.has(d) ? 'checked' : ''}>${Number(d.slice(8))}</label>` : '<span></span>')).join('')}</div>`
        + `<span class="igcal-hint">${elegidos.size ? `${elegidos.size} día${elegidos.size === 1 ? '' : 's'} elegido${elegidos.size === 1 ? '' : 's'}: ${[...elegidos].sort().map((d) => { const x = fecha(d); return `${x.getDate()} ${MES[x.getMonth()].slice(0, 3)}`; }).join(', ')}` : 'Marca los días en que se trabaja.'}</span>`;
      caja.querySelectorAll('[data-m]').forEach((b) => b.addEventListener('click', () => { const [yy, mm] = mesMini.split('-').map(Number); const d = new Date(yy, mm - 1 + Number(b.dataset.m), 1); mesMini = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; pintarMini(); }));
      caja.querySelectorAll('[data-d]').forEach((c) => c.addEventListener('change', () => { if (c.checked) elegidos.add(c.dataset.d); else elegidos.delete(c.dataset.d); pintarMini(); }));
    };
    const pintarModo = () => {
      box.querySelectorAll('[data-modo]').forEach((b) => b.classList.toggle('on', b.dataset.modo === modo));
      box.querySelectorAll('[data-seg]').forEach((x) => { x.hidden = modo === 'eleccion'; });
      $('.igcal-dur').hidden = modo === 'eleccion';
      $('.igcal-mini-cal').hidden = modo !== 'eleccion';
      if (modo === 'eleccion') { if (!elegidos.size && campo('fecha').value) elegidos.add(campo('fecha').value); pintarMini(); }
    };
    box.querySelectorAll('[data-modo]').forEach((b) => b.addEventListener('click', () => { modo = b.dataset.modo; pintarModo(); }));
    pintarModo();

    // Repetir
    const fechasSerie = (baseIso, rep, cada, veces) => {
      const b = fecha(baseIso); const out = []; cada = Math.max(1, cada || 1);
      for (let i = 0; i < veces; i++) {
        const d = new Date(b);
        if (rep === 'dia') d.setDate(d.getDate() + cada * i); else if (rep === 'semana') d.setDate(d.getDate() + 7 * cada * i);
        else if (rep === 'quincena') d.setDate(d.getDate() + 14 * i); else if (rep === 'mes') {   // el 31 queda el último día del mes (no salta al siguiente)
          d.setDate(1); d.setMonth(d.getMonth() + cada * i);
          d.setDate(Math.min(b.getDate(), new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
        }
        out.push(d);
      }
      return out;
    };
    const usaCada = (r) => r === 'dia' || r === 'semana' || r === 'mes';
    const unidad = (r) => ({ dia: 'días', semana: 'semanas', mes: 'meses' }[r] ?? '');
    const hintRep = () => {
      const rep = campo('repetir').value; const h = $('[data-a="rephint"]');
      if (rep === 'no') { h.style.display = 'none'; return; }
      const cada = Math.max(1, parseInt(campo('cada').value, 10) || 1); const veces = Math.min(Math.max(2, parseInt(campo('veces').value, 10) || 2), 52);
      const fs = fechasSerie(campo('fecha').value || hoy(), rep, cada, veces);
      h.textContent = `${usaCada(rep) ? `Cada ${cada} ${unidad(rep)} · ` : ''}${veces} fechas: ${fs.slice(0, 6).map((d) => `${DIAS[d.getDay()].slice(0, 3)} ${d.getDate()}`).join(', ')}${fs.length > 6 ? ' …' : ''}`;
      h.style.display = '';
    };
    campo('repetir').addEventListener('change', () => {
      const rep = campo('repetir').value;
      $('[data-a="vecesw"]').style.display = rep === 'no' ? 'none' : ''; $('[data-a="cadaw"]').style.display = usaCada(rep) ? '' : 'none'; hintRep();
    });
    campo('cada').addEventListener('input', hintRep); campo('veces').addEventListener('input', hintRep);
    campo('fecha').addEventListener('change', () => { hintRep(); actualizarDur(); });

    // Guardar
    const btnGuardar = $('[data-a="save"]');
    async function guardar() {
      if (btnGuardar.disabled) return;   // Ctrl + Enter mientras guarda no crea otra faena
      const dias = modo === 'eleccion' ? [...elegidos].sort() : null;
      const fi = dias ? dias[0] : campo('fecha').value; const ff = dias ? dias[dias.length - 1] : campo('fin').value;
      if (dias && !dias.length) { avisar('Marca al menos un día.', 'error'); return; }
      if (dias && campo('repetir').value !== 'no') { avisar('Con días a elección no se puede repetir: elige los días en el calendario.', 'error'); return; }
      const tituloT = campo('titulo').value.trim(); const cli = campo('cliente').value; const sitioT = campo('sitio').value.trim();
      if (!fi || !tituloT) { avisar('Fecha y título son obligatorios.', 'error'); return; }
      if (!dias && (!fechaValida(fi) || (ff && !fechaValida(ff)))) { avisar('Revisa la fecha: el año debe estar entre 2000 y 2099.', 'error'); return; }
      // Las faenas antiguas sin cliente o sin sitio (cargadas de InnovaGestión) se pueden mover de fecha sin completarlos
      if (!cli && (!e || e.terceroId || sitioT)) { avisar('Elige la empresa / cliente (de la lista).', 'error'); return; }
      if (!sitioT && (!e || e.sitioId)) { avisar('Indica la ubicación / sitio.', 'error'); campo('sitio').focus(); return; }
      btnGuardar.disabled = true;
      try {
        // El sitio se busca entre los del cliente; si es nuevo, se crea
        let s = sitioT ? base.sitios.find((x) => x.tercero_id === cli && x.nombre.trim().toUpperCase() === sitioT.toUpperCase()) : null;
        if (!s && sitioT) {
          const { data, error } = await ctx.api.from('ope_sitios').insert({ empresa_id: ctx.empresa.id, tercero_id: cli, nombre: sitioT }).select('*').single();
          if (error) throw new Error(`No se pudo crear el sitio: ${error.message}`);
          s = data; base.sitios.push(s); sitio.set(s.id, s);
        }
        const h = /todo el d[ií]a/i.test(campo('hora').value) ? { ini: null, fin: null } : leerHora(campo('hora').value);
        const pendiente = campo('tarea').value.trim();   // una tarea escrita sin Enter también se guarda
        const fila = {
          titulo: tituloT, tercero_id: cli || null, sitio_id: s?.id ?? null, fecha_inicio: fi, fecha_fin: ff && ff >= fi ? ff : fi,
          hora_inicio: h.ini, hora_fin: h.ini ? h.fin : null, dias: dias && dias.length > 1 ? dias : null,
          tareas: [...tareas, ...(pendiente ? [pendiente] : [])].map((t) => String(t ?? '').trim()).filter(Boolean),
          dotacion: dotForm(),
          ...(informe && informeTocado ? { pide_informe: informe.checked } : {}),
          ...(tocados.has('pide_ast') ? { pide_ast: campo('ast').checked } : {}),
          ...(tocados.has('pide_permiso') ? { pide_permiso: campo('permiso').checked } : {}),
        };
        const rep = campo('repetir').value;
        const veces = Math.min(parseInt(campo('veces').value, 10) || 0, 52);
        if (rep !== 'no' && veces > 1) {
          const serie = crypto.randomUUID(); const dur = Math.round((fecha(fila.fecha_fin) - fecha(fi)) / 86400000);
          const filas = fechasSerie(fi, rep, Math.max(1, parseInt(campo('cada').value, 10) || 1), veces).map((d) => {
            const fe = new Date(d); fe.setDate(fe.getDate() + dur);
            return { ...fila, fecha_inicio: iso(d), fecha_fin: iso(fe), serie_id: serie, empresa_id: ctx.empresa.id };
          });
          if (e) {   // al editar con repetición, este pasa a ser el primero de la nueva serie
            const [primera, ...resto] = filas; delete primera.empresa_id;
            const { error } = await ctx.api.from('ope_faenas').update(primera).eq('id', e.id);
            if (error) throw new Error(error.message);
            if (resto.length) { const { error: e2 } = await ctx.api.from('ope_faenas').insert(resto); if (e2) throw new Error(`Se guardó el trabajo, pero no las repeticiones: ${e2.message}`); }
          }
          let primeraId = e?.id;
          if (!e) {
            const { data, error } = await ctx.api.from('ope_faenas').insert(filas).select('id, fecha_inicio');
            if (error) throw new Error(error.message);
            primeraId = (data ?? []).sort((a, b) => a.fecha_inicio.localeCompare(b.fecha_inicio))[0]?.id;
          }
          // La observación escrita va en el primero de la serie (antes se perdía al repetir)
          const obsSerie = campo('desc').value.trim();
          if (obsSerie && primeraId) {
            const { error: e3 } = await ctx.api.from('ope_faena_obs').insert({ empresa_id: ctx.empresa.id, faena_id: primeraId, texto: obsSerie });
            if (e3) avisar(`Los trabajos quedaron guardados, pero no la observación: ${e3.message}`, 'error');
          }
          avisar(`Se guardaron ${filas.length} trabajos.`);
        } else {
          const { data, error } = e
            ? await ctx.api.from('ope_faenas').update(fila).eq('id', e.id).select('id')
            : await ctx.api.from('ope_faenas').insert({ ...fila, empresa_id: ctx.empresa.id }).select('id');
          if (error) throw new Error(error.message);
          if (!data?.length) throw new Error('No tienes permiso para guardar.');
          const obs = campo('desc').value.trim();
          if (obs) {
            const { error: e3 } = await ctx.api.from('ope_faena_obs').insert({ empresa_id: ctx.empresa.id, faena_id: data[0].id, texto: obs });
            if (e3) avisar(`El trabajo quedó guardado, pero no la observación: ${e3.message}`, 'error');
          }
          avisar(e ? 'Trabajo actualizado.' : 'Trabajo creado.');
        }
        cerrar(); recargar();
      } catch (err) { avisar(err.message, 'error'); btnGuardar.disabled = false; }
    }
    btnGuardar.addEventListener('click', guardar);
    document.body.append(fondo);
    setTimeout(() => campo('titulo').focus(), 30);
  }

  render();
  // Desde el "+" del teléfono: abre el formulario una vez y deja la dirección limpia (recargar no lo vuelve a abrir)
  if (ctx.params.nuevo && puedeCrear) { history.replaceState(null, '', ctx.ruta('ope.calendario')); abrirForm(null); }
  return raiz;
}
