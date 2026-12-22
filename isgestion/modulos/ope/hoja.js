// Planificación semanal como hoja de cálculo (pedido de los usuarios, Enzo 2026-11-27), con la forma de la planilla
// que ya usan en Excel: cada faena del día es una COLUMNA (día arriba, faena y horario debajo), las personas van hacia
// abajo y al pie el total contra la dotación. Los días sin faenas no ocupan columnas.
// - Siglas: el cliente se muestra corto (CERMAQ → CQ, INNOVA SERVI → IS) con el sitio, como en su planilla.
// - Días plegables: un clic en el día lo pliega o despliega (los pasados parten plegados; se recuerda en el equipo).
// - Celda: buscador con los trabajadores activos de la empresa (core/ui/combo.js; libres del día primero). Nunca se
//   guarda un nombre que no sea de un trabajador: si no calza, queda escrito en rojo, sin guardar. Se muestra el
//   nombre y apellido (con la inicial del segundo apellido si se repite); el texto entre paréntesis de Excel, ej. "Melvin (Maquinas)", no cuenta.
// - Cargo: cada persona lleva uno de los roles operativos (Op, Cap, Sup, Prev) en su celda. Se elige a mano por
//   faena-día, sin importar el cargo de su ficha (cualquiera puede ir de capataz ese día); parte con el sugerido, que es
//   el de Roles operativos o, si no se eligió, el que se deduce del cargo de RRHH, y el menú lo marca como "sugerido". Supervisores en rojo y prevencionistas en azul, como en Excel.
// - Teclado y mouse de planilla: flechas, Enter (elige y baja) y Tab (elige y pasa a la columna siguiente), Shift +
//   flechas o arrastrar para marcar, Ctrl + C / V (un bloque pegado desde Excel cae columna por columna en las faenas
//   y fila por fila hacia abajo), Supr quita a las marcadas y el cuadrito de la celda activa copia a la persona hacia
//   el lado (otros días) o hacia abajo. Quien ya está en una faena no se repite (se salta).
// - Filas (Faenas 018, 2026-12-22): cada persona queda en la fila donde se puso (ope_plan_personas.orden). Con las dos
//   rayitas a la izquierda del nombre se arrastra a la persona con su cargo (o todo lo marcado) a otra fila, faena o día;
//   si ahí hay alguien, se cambian de lugar. Lo guarda ope_acomodar de una vez: o queda todo, o nada.
// - Se guarda solo al elegir o salir de la celda (la faena-día se crea una sola vez); las enviadas quedan de solo lectura.
// - Faenas juntas (Faenas 014, 2026-12-10): varias faenas del mismo día con la misma cuadrilla son UNA columna, con sus
//   faenas una bajo otra; la gente se escribe en la primera y la base la deja igual en todas. El botón del encabezado
//   junta con otras faenas del día o separa una.
import { el } from '../../core/ui/dom.js?v=38615376';
import { abrirFormulario } from '../../core/ui/modal.js?v=38615376';
import { icono } from '../../core/ui/iconos.js?v=38615376';
import { avisar } from '../../core/ui/aviso.js?v=38615376';
import { normalizar } from '../../core/ui/combo.js?v=38615376';
import { nombreDia, hhmm, sumarDias, hoyISO, esFinde } from '../../core/ui/formato.js?v=38615376';
import { ROLES, nombreRol, nombreCompleto, faenasDelDia, etiquetaFaena, horarioDe, dotacionDe, dotTotal, turno3, TURNOS } from './datos.js?v=38615376';

if (!document.getElementById('ope-hoja-css')) {
  document.head.append(el('link', { id: 'ope-hoja-css', rel: 'stylesheet', href: new URL('./hoja.css?v=38615376', import.meta.url).href }));
}

const CORTO = { op: 'Op', cap: 'Cap', sup: 'Sup', prev: 'Prev' };
const PLEGADOS = 'isg.plan.hoja.plegados';   // { fecha: true/false } elegido a mano; sin elegir, los días pasados van plegados
const leerPlegados = () => { try { return JSON.parse(localStorage.getItem(PLEGADOS) ?? '{}') ?? {}; } catch { return {}; } };
const guardarPlegados = (m) => { try { const k = Object.keys(m).sort().slice(-60); localStorage.setItem(PLEGADOS, JSON.stringify(Object.fromEntries(k.map((x) => [x, m[x]])))); } catch { /* sin almacenamiento */ } };
// Sigla del cliente, como la usan en su planilla: una palabra → primera y última letra (CERMAQ → CQ); varias → iniciales
const SOBRA = new Set(['SPA', 'SA', 'S', 'A', 'LTDA', 'LIMITADA', 'DE', 'DEL', 'LA', 'LAS', 'LOS', 'EL', 'Y', 'E', 'CIA', 'EIRL', 'CHILE']);
export function sigla(nombre) {
  const palabras = String(nombre ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().split(/[^A-Z0-9]+/).filter((w) => w && !SOBRA.has(w));
  if (!palabras.length) return String(nombre ?? '');
  if (palabras.length === 1) return palabras[0].length <= 4 ? palabras[0] : `${palabras[0][0]}${palabras[0][palabras[0].length - 1]}`;
  return palabras.slice(0, 3).map((w) => w[0]).join('');
}
let secuencia = 0;
let copiado = null;   // lo último copiado en la hoja, con sus cargos (al pegar lo mismo, los conserva)
// Cada persona en su fila; quien no tiene fila guardada (o choca) va en las que queden libres, por orden de llegada
export function enFilas(gente) {
  const filas = []; const sueltas = [];
  for (const g of gente) if (g.orden != null && g.orden >= 0 && !filas[g.orden]) filas[g.orden] = g; else sueltas.push(g);
  let i = 0;
  for (const g of sueltas) { while (filas[i]) i += 1; filas[i] = g; }
  return filas;
}

export function hojaSemana(ctx, { lunes, base, semana, editable }) {
  const e = ctx.empresa.id;
  const puedeJuntar = editable && ctx.puede('ope', 'crear');
  const puedeQuitar = ctx.puede('ope', 'eliminar');
  const uid = `hs${++secuencia}`;

  // Nombres: completo en la lista (único, con RUT si se repite) y corto en la celda (nombre y apellido si no se repite)
  const etiqueta = new Map(); const corto = new Map(); const porNombre = new Map();
  const cuenta = (f) => { const m = new Map(); for (const v of base.activos) { const n = f(v); m.set(n, (m.get(n) ?? 0) + 1); } return m; };
  const nCompletos = cuenta((v) => nombreCompleto(v.personas));
  // Nombre y apellido; si se repite, con la inicial del segundo apellido (Enzo, 2026-11-27); si aun así se repite, completo
  const cortoDe = (p) => `${p.nombres.split(' ')[0]} ${p.apellido_paterno}`;
  const conInicial = (p) => `${cortoDe(p)}${p.apellido_materno ? ` ${p.apellido_materno[0].toUpperCase()}.` : ''}`;
  const nCortos = cuenta((v) => cortoDe(v.personas));
  const nIniciales = cuenta((v) => conInicial(v.personas));
  for (const v of base.activos) {
    let n = nombreCompleto(v.personas);
    if (nCompletos.get(n) > 1) n += ` (${v.personas.rut ?? '?'})`;
    etiqueta.set(v.persona_id, n); porNombre.set(normalizar(n), v.persona_id);
    const p = v.personas;
    corto.set(v.persona_id, nCortos.get(cortoDe(p)) === 1 ? cortoDe(p) : nIniciales.get(conInicial(p)) === 1 ? conInicial(p) : n);
  }
  const activoDe = new Map(base.activos.map((v) => [v.persona_id, v]));
  const mostrar = (id) => corto.get(id) ?? (base.personas.get(id) ? cortoDe(base.personas.get(id).personas) : 'Otra empresa');
  const completo = (id) => etiqueta.get(id) ?? (base.personas.get(id) ? nombreCompleto(base.personas.get(id).personas) : 'Persona de otra empresa');
  const soloRut = (t) => String(t ?? '').toLowerCase().replace(/[^0-9k]/g, '');
  // Texto → persona_id (null = vacío, false = no es un trabajador activo o calzan varios)
  const resolver = (texto) => {
    const q = normalizar(String(texto ?? '').replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' '));
    if (!q) return null;
    if (porNombre.has(q)) return porNombre.get(q);
    const rq = soloRut(q);
    if (rq.length >= 7 && /^[\d.\-\sk]+$/.test(q)) { const r = base.activos.filter((v) => soloRut(v.personas.rut).startsWith(rq)); return r.length === 1 ? r[0].persona_id : false; }
    const palabras = q.split(' ');
    const calzan = base.activos.filter((v) => { const k = normalizar(`${etiqueta.get(v.persona_id)} ${corto.get(v.persona_id)}`); return palabras.every((p) => k.includes(p)); });
    if (calzan.length === 1) return calzan[0].persona_id;
    // "Luis" o "Luis Pérez": si una sola persona tiene ese nombre de pila (y apellido), es ella
    const exactos = calzan.filter((v) => normalizar(v.personas.nombres.split(' ')[0]) === palabras[0] && (palabras.length === 1 || normalizar(v.personas.apellido_paterno).startsWith(palabras[1])));
    return exactos.length === 1 ? exactos[0].persona_id : false;
  };

  // Columnas: una por faena-día (días sin faenas no ocupan columnas)
  const dias = [0, 1, 2, 3, 4, 5, 6].map((i) => sumarDias(lunes, i));
  const cols = [];
  const delDia = new Map();
  for (const fecha of dias) {
    const fs = faenasDelDia(semana.faenas, fecha)
      .sort((a, b) => String(horarioDe(a, semana.planDe(a, fecha)).ini ?? '99').localeCompare(String(horarioDe(b, semana.planDe(b, fecha)).ini ?? '99')));
    delDia.set(fecha, []);
    // Juntas: las faenas del día con el mismo junta_id (si quedan dos o más a la vista) van en una sola columna
    const grupos = new Map();
    for (const f of fs) { const k = semana.planDe(f, fecha)?.junta_id; if (k) grupos.set(k, [...(grupos.get(k) ?? []), f]); }
    const vistos = new Set();
    for (const f of fs) {
      if (vistos.has(f.id)) continue;
      const p = semana.planDe(f, fecha);
      const juntas = p?.junta_id && grupos.get(p.junta_id).length > 1 ? grupos.get(p.junta_id) : [f];
      juntas.forEach((x) => vistos.add(x.id));
      const planes = juntas.map((x) => semana.planDe(x, fecha));
      const b = { f, juntas, fecha, plan: p ? { id: p.id } : null, bloqueada: planes.some((x) => x?.estado === 'enviada'), h: horarioDe(f, p),
        nec: Math.max(...juntas.map((x, k) => dotTotal(dotacionDe(x, planes[k])))),
        iniciales: enFilas(p?.ope_plan_personas ?? []), orden: new Map((p?.ope_plan_personas ?? []).map((x) => [x.persona_id, x.orden])), filas: [], planPromesa: null };   // orden: fila guardada de cada persona
      b.j = cols.length; cols.push(b); delDia.get(fecha).push(b);
    }
  }
  const sinFaenas = dias.filter((d) => !delDia.get(d).length);
  let filasN = Math.max(3, ...cols.map((b) => Math.max(b.iniciales.length, b.nec) + 1));
  // Días plegados
  const elegidos = leerPlegados();
  const hoy = hoyISO();
  const plegado = (fecha) => elegidos[fecha] ?? fecha < hoy;
  const visible = (j) => !!cols[j] && !plegado(cols[j].fecha);

  function nuevaCelda(b, i, persona_id = null, rol = null) {
    const x = { b, i, persona_id, rol, cola: Promise.resolve(), error: null };
    const solo = !editable || b.bloqueada;
    x.inPer = el('input', { class: 'pl-in hs-persona', list: `${uid}-dl-${b.fecha}`, 'data-planilla': '', 'data-flechas': '',
      'data-sin-sugerencias': 'Ningún trabajador activo con ese nombre', spellcheck: 'false', autocomplete: 'off', readonly: solo, 'aria-label': `Persona ${i + 1} de ${b.f.titulo}` });
    // Cargo: botón chico (Op / Sup / Prev) que abre un menú con los nombres completos (la lista nativa salía angosta y cortada)
    x.inRol = el('button', { type: 'button', class: 'hs-rol', tabindex: '-1', disabled: solo, 'aria-haspopup': 'menu', 'aria-label': 'Cargo' });
    x.inPer.hsCelda = x;
    if (!solo) {
      x.inPer.addEventListener('change', () => confirmarPersona(x));
      x.inRol.addEventListener('click', (ev) => { ev.stopPropagation(); abrirMenuRol(x); });
    }
    x.mano = solo ? null : el('span', { class: 'hs-mano', title: 'Arrastra para mover a la persona con su cargo (o todo lo marcado)', 'aria-hidden': 'true' }, icono('arrastrar', { tam: 14 }));
    x.mano?.addEventListener('pointerdown', (ev) => arrastrarPersona(x, ev));
    x.td = el('td', { class: 'hs-c' }, el('div', { class: 'hs-c-in' }, x.mano, x.inPer, x.inRol));
    pintarCelda(x);
    return x;
  }
  function pintarCelda(x) {
    if (!x.error) x.inPer.value = x.persona_id ? mostrar(x.persona_id) : '';
    x.inRol.textContent = CORTO[x.rol ?? 'op'];
    x.inRol.title = `Cargo: ${nombreRol[x.rol ?? 'op']}${x.b.bloqueada || !editable ? '' : ' (clic para cambiarlo)'}`;
    x.inRol.hidden = !x.persona_id;
    if (x.mano) x.mano.hidden = !x.persona_id;
    x.td.className = ['hs-c', x.persona_id ? `rol-${x.rol}` : '', x.error ? 'hs-error' : '', x.b.bloqueada || !editable ? 'hs-solo' : '', x.otraFaena ? 'hs-doble' : '', x.b.ini ? 'hs-ini' : '', plegado(x.b.fecha) ? 'hs-oculta' : ''].filter(Boolean).join(' ');
    x.inPer.title = x.error ?? (x.persona_id ? `${completo(x.persona_id)} · ${nombreRol[x.rol]}${x.otraFaena ? ` · también en ${x.otraFaena}` : ''}${activoDe.has(x.persona_id) ? '' : ' · no es trabajador activo'}` : '');
  }

  // Encabezados
  const trDias = el('tr', { class: 'hs-cab-dia' });
  const trFaenas = el('tr', { class: 'hs-cab-faena' });
  const trHoras = el('tr', { class: 'hs-cab-hora' });
  const trPie = el('tr', { class: 'hs-pie' });
  const diaTh = new Map();   // fecha → th del día
  const plegadoPie = new Map();   // fecha → total del día plegado
  for (const fecha of dias) {
    const bs = delDia.get(fecha); if (!bs.length) continue;
    const nombre = `${nombreDia(fecha)} ${Number(fecha.slice(8))}`;
    const th = el('th', { class: ['hs-dia', 'hs-ini', fecha === hoy ? 'hoy' : '', esFinde(fecha) ? 'finde' : ''].filter(Boolean).join(' '), 'data-dia': fecha },
      el('button', { type: 'button', class: 'hs-plegar', onclick: () => plegar(fecha), 'aria-expanded': 'true', title: `Plegar o desplegar el ${nombre.toLowerCase()}` },
        icono('volver', { tam: 12 }), el('span', { class: 'hs-dia-nom' }, nombre), el('span', { class: 'hs-dia-n' }, `${bs.length}`)));
    diaTh.set(fecha, th); trDias.append(th);
    // Columna angosta que queda cuando el día está plegado
    trFaenas.append(el('th', { class: 'hs-plegada hs-ini', 'data-dia': fecha, rowspan: '2', title: `${nombre}: ${bs.length} faena${bs.length === 1 ? '' : 's'} (clic en el día para desplegar)` },
      el('span', {}, `${bs.length} faena${bs.length === 1 ? '' : 's'}`)));
    const pp = el('span', { class: 'texto-chico' });
    plegadoPie.set(fecha, pp);
    trPie.append(el('td', { class: 'hs-plegada hs-ini', 'data-dia': fecha }, pp));
    bs.forEach((b, k) => {
      b.ini = k === 0;
      const et = etiquetaFaena(b.f, base);
      const ini = b.ini ? ' hs-ini' : '';
      const abrirFaena = (x) => { const ex = etiquetaFaena(x, base); return el('button', { type: 'button', class: 'hs-faena-abrir', onclick: () => { location.href = ctx.ruta('ope.plan', { f: x.id, d: b.fecha }); }, title: `${ex.texto} · ${x.titulo}\nAbrir la faena (vehículos, preparación, enviar)` },
        el('span', { class: 'hs-faena-cli' }, `${sigla(ex.cliente)}${ex.sitio ? ` - ${ex.sitio}` : ''}`), el('span', { class: 'hs-faena-tit' }, x.titulo)); };
      const junta = b.juntas.length > 1;
      const otrasDelDia = bs.filter((o) => o !== b && !o.bloqueada);
      const menu = puedeJuntar && !b.bloqueada && (otrasDelDia.length || junta)
        ? el('button', { type: 'button', class: 'hs-juntar', title: junta ? 'Juntar con otra faena del día o separar una' : 'Juntar con otra faena del día (misma cuadrilla y horario)', 'aria-label': 'Juntar o separar faenas', onclick: (ev) => { ev.stopPropagation(); menuJuntar(b, otrasDelDia); } }, icono('enlace', { tam: 13 }))
        : null;
      trFaenas.append(el('th', { class: `hs-faena${ini}${junta ? ' hs-junta' : ''}`, style: `--c:${et.color}`, 'data-dia': fecha },
        junta ? el('span', { class: 'hs-junta-chip', title: 'Faenas juntas: la misma cuadrilla para todas' }, icono('enlace', { tam: 11 }), `${b.juntas.length} juntas`) : null,
        ...b.juntas.map(abrirFaena), menu,
        b.bloqueada ? el('span', { class: 'chip chip-ok hs-env' }, 'Enviada') : null));
      const t3 = turno3(b.h.ini, b.h.fin);
      trHoras.append(el('th', { class: `hs-hora${ini}`, style: `--c:${et.color}`, 'data-dia': fecha, title: t3 ? `Turno ${TURNOS[t3].nombre.toLowerCase()}` : '' }, t3 ? icono(TURNOS[t3].icono, { tam: 12 }) : null,
        b.h.ini ? ` ${hhmm(b.h.ini)}${b.h.fin ? ` a ${hhmm(b.h.fin)}` : ''}` : 'Sin hora'));
      b.pie = el('span', { class: 'chip' });
      trPie.append(el('td', { class: `hs-total${ini}`, 'data-dia': fecha }, b.pie));
    });
  }
  const cuerpo = el('tbody', {});
  const agregarFilaTabla = () => {
    const i = cuerpo.children.length;
    const tr = el('tr', {});
    for (const b of cols) {
      if (b.ini) tr.append(el('td', { class: `hs-plegada hs-ini${plegado(b.fecha) ? '' : ' hs-oculta'}`, 'data-dia': b.fecha }));
      const g = b.iniciales[i]; const x = nuevaCelda(b, i, g?.persona_id ?? null, g?.rol ?? null); b.filas.push(x); tr.append(x.td);
    }
    cuerpo.append(tr);
  };
  for (let i = 0; i < filasN; i++) agregarFilaTabla();
  // Siempre una fila libre abajo de todo
  // Plegar o desplegar un día: se ocultan sus columnas y queda una angosta con el total
  function aplicarPlegado(fecha) {
    const p = plegado(fecha); const bs = delDia.get(fecha);
    const th = diaTh.get(fecha); if (!th) return;
    th.colSpan = p ? 1 : bs.length;
    th.classList.toggle('plegado', p);
    th.querySelector('.hs-plegar').setAttribute('aria-expanded', String(!p));
    for (const n of tabla.querySelectorAll(`[data-dia="${fecha}"]`)) {
      if (n === th) continue;
      n.classList.toggle('hs-oculta', n.classList.contains('hs-plegada') ? !p : p);
    }
    for (const b of bs) for (const x of b.filas) x.td.classList.toggle('hs-oculta', p);
  }
  function plegar(fecha) {
    elegidos[fecha] = !plegado(fecha); guardarPlegados(elegidos); aplicarPlegado(fecha);
    if (sel.b && !visible(sel.b.j)) { sel.a = sel.b = null; pintarSel(); }
    actualizarTodo();
  }
  const actualizarTodo = () => { if (todo) todo.hidden = !dias.some((d) => delDia.get(d).length && plegado(d)); };
  const asegurarFilaLibre = () => { while (cols.some((b) => { const u = b.filas[b.filas.length - 1]; return u.persona_id || u.error; })) { agregarFilaTabla(); filasN += 1; } };

  // Avisos, totales y sugerencias del día
  const datalists = new Map(dias.map((d) => [d, el('datalist', { id: `${uid}-dl-${d}` })]));
  const ocupadoEn = (bs) => {
    if (!bs?.length) return 'libre';
    if (bs.length > 1) return `en ${bs.length} faenas`;
    const t = bs[0].f.titulo.trim();
    return `en ${t.length > 26 ? `${t.slice(0, 25)}…` : t}`;
  };
  function refrescarDia(fecha) {
    const bs = delDia.get(fecha); if (!bs.length) return;
    const en = new Map();
    for (const b of bs) for (const x of b.filas) if (x.persona_id) en.set(x.persona_id, [...(en.get(x.persona_id) ?? []), b]);
    for (const b of bs) {
      const asg = b.filas.filter((x) => x.persona_id).length;
      b.pie.textContent = `${asg}${b.nec ? ` de ${b.nec}` : ''} persona${(b.nec || asg) === 1 ? '' : 's'}`;
      b.pie.className = `chip ${b.nec && asg >= b.nec ? 'chip-ok' : asg ? 'chip-venc' : 'chip-pend'}`;
      b.pie.title = b.nec ? 'Asignadas de la dotación necesaria' : 'La faena no tiene dotación: se define en la faena';
      for (const x of b.filas) {
        const otras = x.persona_id ? (en.get(x.persona_id) ?? []).filter((o) => o !== b) : [];
        x.otraFaena = otras.length ? otras.map((o) => o.f.titulo).join(', ') : null;
        pintarCelda(x);
      }
    }
    const tot = bs.reduce((n, b) => n + b.filas.filter((x) => x.persona_id).length, 0);
    plegadoPie.get(fecha).textContent = `${tot} pers.`;
    const libres = []; const ocupados = [];
    for (const v of base.activos) (en.has(v.persona_id) ? ocupados : libres).push(v);
    datalists.get(fecha).replaceChildren(...[...libres, ...ocupados].map((v) => el('option', { value: etiqueta.get(v.persona_id), label: `${nombreRol[v.rol]} · ${ocupadoEn(en.get(v.persona_id))}` })));
  }

  // Juntar o separar faenas del día (Faenas 014). Se guarda en la base y se vuelve a cargar la semana.
  function menuJuntar(b, otras) {
    const nombre = (x) => { const ex = etiquetaFaena(x, base); return `${sigla(ex.cliente)}${ex.sitio ? ` - ${ex.sitio}` : ''} · ${x.titulo}`; };
    const campos = [];
    if (otras.length) campos.push({ id: 'con', etiqueta: `Juntar con (${nombreDia(b.fecha)} ${Number(b.fecha.slice(8))})`, tipo: 'checks',
      opciones: otras.map((o) => [o.juntas.map((x) => x.id).join(','), o.juntas.map(nombre).join(' + ')]) });
    if (b.juntas.length > 1) campos.push({ id: 'separar', etiqueta: 'Separar del grupo', tipo: 'checks', opciones: b.juntas.map((x) => [x.id, nombre(x)]) });
    abrirFormulario({
      titulo: b.juntas.length > 1 ? 'Faenas juntas' : 'Juntar faenas',
      mensaje: 'Las faenas juntas llevan la misma cuadrilla ese día: quien pongas o quites en una queda igual en todas, y al enviar una se envían todas. Cada faena conserva su cliente, partes y preparación. Al separar, cada una queda con la gente que tenía.',
      campos, textoGuardar: 'Guardar',
      alGuardar: async (v) => {
        const con = (v.con ?? []).flatMap((x) => x.split(','));
        const separar = v.separar ?? [];
        if (!con.length && !separar.length) throw new Error('Marca con qué faena juntarla o cuál separar.');
        if (con.length) {
          const ids = [...new Set([...b.juntas.map((x) => x.id).filter((id) => !separar.includes(id)), ...con])];
          const { error } = await ctx.api.rpc('ope_juntar', { p_empresa: e, p_fecha: b.fecha, p_faenas: ids });
          if (error) throw new Error(error.message);
        }
        for (const id of separar) {
          const plan = semana.planDe({ id }, b.fecha);
          if (!plan) continue;
          const { error } = await ctx.api.rpc('ope_separar', { p_plan: plan.id });
          if (error) throw new Error(error.message);
        }
        avisar(con.length ? 'Faenas juntas: la cuadrilla queda igual en todas.' : 'Faena separada.');
        ctx.refrescar();
      },
    });
  }

  // Guardado
  let cambios = 0;
  const encolar = (x, fn) => { x.cola = x.cola.then(fn); return x.cola; };
  function asegurarPlan(b) {
    if (b.plan?.id) return Promise.resolve(b.plan.id);
    if (!b.planPromesa) {
      b.planPromesa = (async () => {
        const { data, error } = await ctx.api.from('ope_plan').insert({ empresa_id: e, faena_id: b.f.id, fecha: b.fecha }).select('id').single();
        if (!error) { b.plan = { id: data.id }; return data.id; }
        const r = await ctx.api.from('ope_plan').select('id').eq('faena_id', b.f.id).eq('fecha', b.fecha).maybeSingle();   // otra pestaña la creó
        if (r.data) { b.plan = { id: r.data.id }; return r.data.id; }
        b.planPromesa = null; throw error;
      })();
    }
    return b.planPromesa;
  }
  const marcarError = (x, msg) => { x.error = msg; avisar(msg, 'error'); refrescarDia(x.b.fecha); };

  function confirmarPersona(x, rolPedido = null) {
    if (!editable || x.b.bloqueada) return;
    const texto = x.inPer.value.trim();
    if (!x.error && texto === (x.persona_id ? mostrar(x.persona_id) : '')) return;   // sin cambios
    const id = resolver(texto);
    if (id === false) { marcarError(x, `"${texto}" no es un trabajador activo de la empresa (o hay varios con ese nombre): elige uno de la lista.${x.persona_id ? ` Sigue ${mostrar(x.persona_id)}.` : ''}`); return; }
    if ((id ?? null) === x.persona_id) { x.error = null; refrescarDia(x.b.fecha); return; }
    if (id && x.b.filas.some((o) => o !== x && o.persona_id === id)) { marcarError(x, `${mostrar(id)} ya está en esta faena.`); return; }
    if (x.persona_id && !puedeQuitar) { x.error = null; avisar('Tu rol no permite quitar personas de una faena (permiso eliminar de Faenas).', 'error'); refrescarDia(x.b.fecha); return; }
    const anterior = x.persona_id; const rolAnterior = x.rol;
    const rol = rolPedido || activoDe.get(id)?.rol || 'op';
    x.persona_id = id ?? null; x.rol = id ? rol : null; x.error = null;
    x.td.classList.add('hs-guardando');
    if (id) asegurarFilaLibre();
    refrescarDia(x.b.fecha);
    encolar(x, async () => {
      let puesto = false;
      try {
        if (id) {
          const plan_id = await asegurarPlan(x.b);
          const { error } = await ctx.api.from('ope_plan_personas').insert({ plan_id, empresa_id: e, persona_id: id, rol, orden: x.i });
          if (error) throw error;
          puesto = true; x.b.orden.set(id, x.i);
        }
        if (anterior) {
          const { data, error } = await ctx.api.from('ope_plan_personas').delete().eq('plan_id', x.b.plan.id).eq('persona_id', anterior).select('persona_id');
          if (error) throw error;
          if (!data?.length) throw new Error('la base no dejó quitarla');
        }
        cambios += 1;
      } catch (err) {
        if (puesto) {   // la nueva quedó y la anterior no salió: la anterior pasa a la primera celda libre de la columna
          const libre = x.b.filas.find((o) => !o.persona_id && !o.error);
          if (libre) { libre.persona_id = anterior; libre.rol = rolAnterior; }
          asegurarFilaLibre();
          avisar(`No se pudo quitar a ${mostrar(anterior)}: ${err.message}`, 'error');
        } else {
          x.persona_id = anterior; x.rol = rolAnterior;
          x.error = `No se guardó: ${err.message}`;
          x.inPer.value = texto;   // lo escrito no se pierde
          avisar(x.error, 'error');
        }
      } finally {
        x.td.classList.remove('hs-guardando');
        refrescarDia(x.b.fecha);
      }
    });
  }

  // Menú de cargo junto a la celda: Operario, Supervisor, Prevencionista (roles operativos existentes)
  let menuRol = null;
  const cerrarMenuRol = () => { menuRol?.remove(); menuRol = null; document.removeEventListener('mousedown', fueraMenu, true); document.removeEventListener('keydown', teclaMenu, true); document.removeEventListener('scroll', alDesplazar, true); };
  const alDesplazar = (ev) => { if (menuRol && !menuRol.contains(ev.target)) cerrarMenuRol(); };
  const fueraMenu = (ev) => { if (menuRol && !menuRol.contains(ev.target)) cerrarMenuRol(); };
  const teclaMenu = (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); const x = menuRol?.hsCelda; cerrarMenuRol(); x?.inPer.focus(); } };
  function abrirMenuRol(x) {
    if (menuRol?.hsCelda === x) { cerrarMenuRol(); return; }
    cerrarMenuRol();
    const r = x.td.getBoundingClientRect();
    menuRol = el('div', { class: 'hs-menu-rol', role: 'menu', style: `top:${Math.round(r.bottom + 2)}px;left:${Math.round(Math.max(8, Math.min(r.right - 170, innerWidth - 178)))}px` },
      ROLES.map(([k, nombre]) => el('button', { type: 'button', role: 'menuitemradio', 'aria-checked': String(x.rol === k), class: `rol-${k}`,
        onclick: () => { cerrarMenuRol(); confirmarRol(x, k); x.inPer.focus(); } }, el('span', { class: 'hs-menu-marca' }, x.rol === k ? icono('check', { tam: 14 }) : null), nombre,
          activoDe.get(x.persona_id)?.rol === k ? el('span', { class: 'hs-menu-sug' }, 'sugerido') : null)));
    menuRol.hsCelda = x;
    document.body.append(menuRol);
    menuRol.querySelector('[aria-checked="true"]')?.focus();
    setTimeout(() => { document.addEventListener('mousedown', fueraMenu, true); document.addEventListener('keydown', teclaMenu, true); document.addEventListener('scroll', alDesplazar, true); }, 0);
  }

  function confirmarRol(x, rol) {
    if (!editable || x.b.bloqueada || !x.persona_id) return;
    if (!rol || rol === x.rol) return;
    const anterior = x.rol; x.rol = rol; pintarCelda(x);
    encolar(x, async () => {
      x.td.classList.add('hs-guardando');
      const { data, error } = await ctx.api.from('ope_plan_personas').update({ rol }).eq('plan_id', x.b.plan?.id).eq('persona_id', x.persona_id).select('rol');
      x.td.classList.remove('hs-guardando');
      if (error || !data?.length) { x.rol = anterior; pintarCelda(x); avisar(`No se guardó el cargo: ${error?.message ?? 'sin permiso'}`, 'error'); return; }
      cambios += 1;
    });
  }

  // ---- Mover personas con su cargo: la celda (o lo marcado) va a otra fila, faena o día; quien estaba ahí pasa al lugar que quedó
  // pasos: [celda de origen, celda de destino]. Se pinta al tiro y se guarda de una vez; si la base no deja, vuelve atrás.
  function moverCeldas(pasos) {
    const origenes = pasos.map(([o]) => o); const destinos = pasos.map(([, d]) => d);
    const tocadas = [...new Set([...origenes, ...destinos])];
    if (tocadas.some((x) => x.b.bloqueada)) { avisar('Hay una faena ya enviada: reábrela para mover a su gente.', 'error'); return false; }
    if (tocadas.some((x) => x.error)) { avisar('Hay una celda en rojo sin guardar: corrígela antes de mover.', 'error'); return false; }
    const valor = (x) => ({ persona_id: x.persona_id, rol: x.rol });
    const nuevo = new Map(pasos.map(([o, d]) => [d, valor(o)]));
    // Lo que había en los destinos ocupa, en orden, las celdas que quedan vacías
    const desplazadas = destinos.filter((d) => !origenes.includes(d)).map(valor);
    origenes.filter((o) => !destinos.includes(o)).forEach((o, k) => nuevo.set(o, desplazadas[k] ?? { persona_id: null, rol: null }));
    const bs = [...new Set(tocadas.map((x) => x.b))];
    for (const b of bs) {
      const vistas = new Set();
      for (const x of b.filas) { const id = (nuevo.get(x) ?? x).persona_id; if (!id) continue; if (vistas.has(id)) { avisar(`${mostrar(id)} ya está en ${b.f.titulo}.`, 'error'); return false; } vistas.add(id); }
    }
    const antes = new Map(tocadas.map((x) => [x, valor(x)]));
    const gente = (b, m) => new Map(b.filas.map((x) => [x, m?.get(x) ?? valor(x)]).filter(([, v]) => v.persona_id).map(([x, v]) => [v.persona_id, { rol: v.rol, i: x.i }]));
    const cambio = bs.map((b) => ({ b, de: gente(b), a: gente(b, nuevo) }));
    const pasaDeFaena = cambio.some(({ de, a }) => [...de.keys()].some((id) => !a.has(id)));
    if (pasaDeFaena && !(puedeQuitar && ctx.puede('ope', 'crear'))) { avisar('Tu rol no permite pasar a alguien a otra faena (solo cambiarlo de fila).', 'error'); return false; }
    for (const [x, v] of nuevo) Object.assign(x, v);
    asegurarFilaLibre();
    const fechas = [...new Set(bs.map((b) => b.fecha))];
    fechas.forEach(refrescarDia);
    const espera = Promise.all(bs.flatMap((b) => b.filas.map((x) => x.cola)));   // primero lo que ya se estaba guardando
    const guardar = espera.then(async () => {
      tocadas.forEach((x) => x.td.classList.add('hs-guardando'));
      try {
        const envio = [];
        for (const { b, de, a } of cambio) {
          const plan = a.size || b.plan ? await asegurarPlan(b) : null; if (!plan) continue;
          for (const id of de.keys()) if (!a.has(id)) envio.push({ plan, persona: id, accion: 'quitar' });
          for (const [id, v] of a) {
            if (!de.has(id)) envio.push({ plan, persona: id, accion: 'poner', rol: v.rol, orden: v.i });
            else if (b.orden.get(id) !== v.i) envio.push({ plan, persona: id, accion: 'orden', orden: v.i });
          }
        }
        if (envio.length) { const { error } = await ctx.api.rpc('ope_acomodar', { p_cambios: envio }); if (error) throw error; }
        for (const { b, a } of cambio) b.orden = new Map([...a].map(([id, v]) => [id, v.i]));
        cambios += 1;
      } catch (err) {
        for (const [x, v] of antes) Object.assign(x, v);
        avisar(`No se pudo mover: ${err.message}`, 'error');
      } finally {
        tocadas.forEach((x) => x.td.classList.remove('hs-guardando'));
        fechas.forEach(refrescarDia);
      }
    });
    for (const b of bs) for (const x of b.filas) x.cola = guardar;   // lo que se cambie después espera a que termine
    return true;
  }
  function arrastrarPersona(x, ev) {
    if (ev.button !== 0 || !x.persona_id) return;
    ev.preventDefault(); ev.stopPropagation();
    document.activeElement?.blur?.();
    const r = rango();
    const enBloque = varias() && x.i >= r.i0 && x.i <= r.i1 && x.b.j >= r.j0 && x.b.j <= r.j1;
    if (!enBloque) { sel.a = sel.b = { i: x.i, j: x.b.j }; pintarSel(); }
    const visibles = cols.map((_, j) => j).filter(visible);
    const pos = (j) => visibles.indexOf(j);
    const origen = [];
    const q = enBloque ? r : { i0: x.i, i1: x.i, j0: x.b.j, j1: x.b.j };
    for (let i = q.i0; i <= q.i1; i++) for (let j = q.j0; j <= q.j1; j++) if (visible(j) && celda(i, j)) origen.push(celda(i, j));
    let fin = null; let pasos = null;
    const limpiar = () => cuerpo.querySelectorAll('.hs-destino').forEach((n) => n.classList.remove('hs-destino'));
    const mover = (e2) => {
      fantasma.style.transform = `translate(${e2.clientX + 12}px, ${e2.clientY + 8}px)`;
      // Cerca del borde la hoja se corre sola
      const caja = tabla.parentElement; const c = caja.getBoundingClientRect();
      if (e2.clientX > c.right - 36) caja.scrollLeft += 18; else if (e2.clientX < c.left + 36) caja.scrollLeft -= 18;
      if (e2.clientY > c.bottom - 48) caja.scrollTop += 14; else if (e2.clientY < c.top + 120) caja.scrollTop -= 14;
      const p = posDe(document.elementFromPoint(e2.clientX, e2.clientY)?.closest('td.hs-c')?.querySelector('.hs-persona'));
      if (!p || (fin && p.i === fin.i && p.j === fin.j)) return;
      fin = p; limpiar();
      const di = p.i - x.i; const dj = pos(p.j) - pos(x.b.j);
      const lista = origen.map((o) => [o, celda(o.i + di, visibles[pos(o.b.j) + dj])]);
      pasos = (di || dj) && lista.every(([, d]) => d) ? lista : null;
      for (const [, d] of pasos ?? []) d.td.classList.add('hs-destino');
    };
    const terminar = (e2) => {
      x.mano.removeEventListener('pointermove', mover); x.mano.removeEventListener('pointerup', terminar); x.mano.removeEventListener('pointercancel', terminar);
      document.removeEventListener('keydown', escape, true);
      fantasma.remove(); limpiar(); origen.forEach((o) => o.td.classList.remove('hs-moviendo'));
      if (e2?.type !== 'pointerup' || !pasos) return;
      if (moverCeldas(pasos)) { const ds = pasos.map(([, d]) => d); sel.a = { i: ds[0].i, j: ds[0].b.j }; sel.b = { i: ds.at(-1).i, j: ds.at(-1).b.j }; pintarSel(); }
    };
    const escape = (e2) => { if (e2.key === 'Escape') { e2.preventDefault(); e2.stopPropagation(); terminar(null); } };
    const n = origen.filter((o) => o.persona_id).length;
    const fantasma = el('div', { class: 'hs-fantasma' }, n > 1 ? `${n} personas` : `${mostrar(x.persona_id)} · ${CORTO[x.rol]}`);
    fantasma.style.transform = `translate(${ev.clientX + 12}px, ${ev.clientY + 8}px)`;
    document.body.append(fantasma);
    origen.forEach((o) => o.td.classList.add('hs-moviendo'));
    try { x.mano.setPointerCapture(ev.pointerId); } catch { /* */ }
    x.mano.addEventListener('pointermove', mover); x.mano.addEventListener('pointerup', terminar); x.mano.addEventListener('pointercancel', terminar);
    document.addEventListener('keydown', escape, true);
  }

  // Pone a una persona como si se escribiera (pegar, rellenar, Supr). repetidos: quien ya está en esa faena se salta.
  function poner(x, texto, repetidos = null, rol = null) {
    if (!editable || x.b.bloqueada) return;
    if (repetidos && texto) { const id = resolver(texto); if (id && x.persona_id !== id && x.b.filas.some((o) => o !== x && o.persona_id === id)) { repetidos.n += 1; return; } }
    x.error = null; x.inPer.value = texto; confirmarPersona(x, rol);
  }
  const textoDe = (x) => (x.persona_id ? mostrar(x.persona_id) : '');

  // Selección y teclado (i = fila, j = columna)
  const celda = (i, j) => cols[j]?.filas[i];
  const sel = { a: null, b: null, arrastrando: false, nav: false };
  const posDe = (n) => { const x = n?.hsCelda; return x ? { i: x.i, j: x.b.j } : null; };
  const rango = () => (sel.a && sel.b ? { i0: Math.min(sel.a.i, sel.b.i), i1: Math.max(sel.a.i, sel.b.i), j0: Math.min(sel.a.j, sel.b.j), j1: Math.max(sel.a.j, sel.b.j) } : null);
  const varias = () => { const r = rango(); return !!r && (r.i0 !== r.i1 || r.j0 !== r.j1); };
  const asa = el('span', { class: 'hs-asa', title: 'Arrastra hacia el lado (otros días) o hacia abajo para copiar a la persona', 'aria-hidden': 'true' });
  const pintarSel = () => {
    cuerpo.querySelectorAll('.pl-sel').forEach((n) => n.classList.remove('pl-sel'));
    const r = rango();
    if (varias()) for (let i = r.i0; i <= r.i1; i++) for (let j = r.j0; j <= r.j1; j++) if (visible(j)) celda(i, j)?.td.classList.add('pl-sel');
    const act = sel.b && celda(sel.b.i, sel.b.j);
    if (act && editable && !act.b.bloqueada && act.persona_id && !varias()) act.td.append(asa); else asa.remove();
  };
  const enfocar = (i, j, mantener = false, paso = 1) => {
    i = Math.max(0, Math.min(filasN - 1, i));
    const dir = paso < 0 ? -1 : 1;
    j = Math.max(0, Math.min(cols.length - 1, j));
    while (cols[j] && !visible(j)) j += dir;   // los días plegados se saltan
    if (!cols[j]) { j -= dir; while (cols[j] && !visible(j)) j -= dir; }
    if (!cols[j]) return;
    const x = celda(i, j); if (!x) return;
    sel.nav = true; x.inPer.focus(); sel.nav = false;
    try { x.inPer.select(); } catch { /* */ }
    if (!mantener) sel.a = { i, j };
    sel.b = { i, j }; pintarSel(); x.td.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };

  const tabla = el('table', { class: 'hs-tabla' },
    el('thead', {}, trDias, trFaenas, trHoras), cuerpo, el('tfoot', {}, trPie));
  let ultimaTecla = null;
  tabla.addEventListener('keydown', (ev) => { ultimaTecla = ev.key; }, true);
  // Enter con la lista abierta: combo.js elige y detiene la tecla; aquí se baja de fila al confirmar
  tabla.addEventListener('change', (ev) => {
    const x = ev.target.hsCelda;
    if (x && ultimaTecla === 'Enter') { ultimaTecla = null; setTimeout(() => enfocar(x.i + 1, x.b.j), 0); }
  });
  tabla.addEventListener('focusin', (ev) => { if (sel.nav) return; const p = posDe(ev.target); if (p) { sel.a = sel.b = p; pintarSel(); } });
  tabla.addEventListener('mousedown', (ev) => {
    if (ev.target === asa || ev.target.classList?.contains('hs-rol') || ev.target.closest?.('.hs-mano')) return;
    const p = posDe(ev.target); if (!p) return;
    if (ev.shiftKey && sel.a) { ev.preventDefault(); sel.b = p; pintarSel(); return; }
    sel.arrastrando = true; sel.a = sel.b = p; pintarSel();
  });
  tabla.addEventListener('mouseover', (ev) => {
    if (!sel.arrastrando || !(ev.buttons & 1)) return;
    const p = posDe(ev.target) ?? posDe(ev.target.closest?.('td')?.querySelector('.hs-persona'));
    if (!p || (p.i === sel.b?.i && p.j === sel.b?.j)) return;
    sel.b = p; pintarSel(); if (varias()) window.getSelection()?.removeAllRanges();
  });
  const soltar = () => { sel.arrastrando = false; };
  document.addEventListener('mouseup', soltar);

  tabla.addEventListener('keydown', (ev) => {
    if (ev.defaultPrevented) return;   // la lista de sugerencias ya usó la tecla
    const n = ev.target; const p = posDe(n); if (!p) return;
    const r0 = rango();   // la tecla parte de la celda activa (si está fuera de lo marcado, se marca solo ella)
    if (!r0 || p.i < r0.i0 || p.i > r0.i1 || p.j < r0.j0 || p.j > r0.j1) { sel.a = sel.b = p; pintarSel(); }
    const k = ev.key; const mod = ev.ctrlKey || ev.metaKey;
    const x = celda(p.i, p.j);
    if (k === 'Escape') { x.error = null; pintarCelda(x); x.inPer.select(); sel.a = sel.b = p; pintarSel(); return; }
    const todoMarcado = n.readOnly || (n.selectionStart === 0 && n.selectionEnd === n.value.length);
    if (k === 'Delete' && (varias() || todoMarcado)) {
      ev.preventDefault();
      const r = rango() ?? { i0: p.i, i1: p.i, j0: p.j, j1: p.j };
      for (let i = r.i0; i <= r.i1; i++) for (let j = r.j0; j <= r.j1; j++) {
        const c = visible(j) && celda(i, j); if (!c) continue;
        if (c.persona_id) poner(c, ''); else if (c.error) { c.error = null; pintarCelda(c); }
      }
      return;
    }
    const borde = (lado) => { if (n.readOnly) return true; const s = n.selectionStart; const f = n.selectionEnd; const l = n.value.length; if (s === 0 && f === l) return true; return lado < 0 ? s === 0 && f === 0 : s === l && f === l; };
    let di = 0; let dj = 0;
    if (k === 'ArrowDown') di = 1; else if (k === 'ArrowUp') di = -1;
    else if (k === 'ArrowLeft' && (ev.shiftKey || borde(-1))) dj = -1;
    else if (k === 'ArrowRight' && (ev.shiftKey || borde(1))) dj = 1;
    else if (k === 'Enter' && !mod) { ev.preventDefault(); confirmarPersona(x); enfocar(p.i + (ev.shiftKey ? -1 : 1), p.j); return; }
    else if (k === 'Tab') { ev.preventDefault(); confirmarPersona(x); enfocar(p.i, p.j + (ev.shiftKey ? -1 : 1), false, ev.shiftKey ? -1 : 1); return; }
    if (!di && !dj) return;
    ev.preventDefault();
    confirmarPersona(x);
    if (ev.shiftKey) { const b = sel.b ?? p; enfocar(b.i + di, b.j + dj, true, dj || 1); return; }
    enfocar(p.i + di, p.j + dj, false, dj || 1);
  });

  tabla.addEventListener('copy', (ev) => {
    const n = document.activeElement; const p = posDe(n); if (!p) return;
    let t; const roles = [];
    if (varias()) {
      const r = rango(); const lineas = [];
      for (let i = r.i0; i <= r.i1; i++) { const f = []; const c = []; for (let j = r.j0; j <= r.j1; j++) if (visible(j)) { f.push(textoDe(celda(i, j))); c.push(celda(i, j).rol); } lineas.push(f.join('\t')); roles.push(c); }
      t = lineas.join('\n');
    } else if (n.selectionStart === n.selectionEnd || (n.selectionStart === 0 && n.selectionEnd === n.value.length)) { t = textoDe(celda(p.i, p.j)); roles.push([celda(p.i, p.j).rol]); }
    else return;
    ev.preventDefault(); ev.clipboardData.setData('text/plain', t); copiado = { texto: t.trim(), roles }; avisar(varias() ? 'Copiado.' : 'Celda copiada.');
  });
  tabla.addEventListener('paste', (ev) => {
    const p = posDe(ev.target); if (!p) return;
    const t = ev.clipboardData?.getData('text/plain') ?? ''; if (!t.trim()) return;
    ev.preventDefault();
    if (!editable) { avisar('No tienes permiso para cambiar la planificación.', 'error'); return; }
    const bloque = t.replace(/\r/g, '').replace(/\n+$/, '').split('\n').map((l) => l.split('\t'));
    const rep = { n: 0 }; let malos = 0; let enviadas = 0;
    const r = varias() ? rango() : null;
    const uno = bloque.length === 1 && bloque[0].length === 1;
    const roles = copiado && copiado.texto === t.replace(/\r/g, '').trim() ? copiado.roles : null;   // copiado de la hoja: con su cargo
    const aplicar = (x, v, rol = null) => {
      if (!x) return;
      const s = String(v ?? '').trim();
      if (!s && !x.persona_id) return;
      if (x.b.bloqueada) { enviadas += 1; return; }
      if (s && resolver(s) === false) malos += 1;
      poner(x, s, rep, rol);
    };
    if (uno && r) {   // un valor sobre varias celdas marcadas: se repite en todas (como Excel)
      for (let i = r.i0; i <= r.i1; i++) for (let j = r.j0; j <= r.j1; j++) if (visible(j)) aplicar(celda(i, j), bloque[0][0], roles?.[0]?.[0]);
    } else {          // un bloque: desde la celda de arriba a la izquierda (agrega filas si faltan)
      const i0 = r ? r.i0 : p.i; const j0 = r ? r.j0 : p.j;
      while (i0 + bloque.length > filasN) { agregarFilaTabla(); filasN += 1; }
      const destino = []; for (let j = j0; j < cols.length; j++) if (visible(j)) destino.push(j);   // los días plegados se saltan
      bloque.forEach((fila, a) => fila.forEach((v, b) => { if (b < destino.length) aplicar(celda(i0 + a, destino[b]), v, roles?.[a]?.[b]); }));
      sel.a = { i: i0, j: j0 }; sel.b = { i: i0 + bloque.length - 1, j: destino[Math.min(destino.length, Math.max(...bloque.map((f) => f.length))) - 1] ?? j0 }; pintarSel();
    }
    asegurarFilaLibre();
    const notas = [malos ? `${malos} nombre${malos === 1 ? '' : 's'} no calza${malos === 1 ? '' : 'n'} con un trabajador (quedan en rojo, sin guardar)` : '',
      rep.n ? `${rep.n} ya estaba${rep.n === 1 ? '' : 'n'} en esa faena` : '', enviadas ? `${enviadas} celda${enviadas === 1 ? '' : 's'} de faenas enviadas no se tocaron` : ''].filter(Boolean);
    avisar(notas.length ? `Pegado. ${notas.join('; ')}.` : 'Pegado.', malos ? 'error' : 'ok');
  });

  // Cuadrito de relleno: copia a la persona de la celda activa hacia el lado (otros días) o hacia abajo
  asa.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0 || !sel.b) return;
    ev.preventDefault(); ev.stopPropagation();
    const o = { ...sel.b }; const origen = celda(o.i, o.j); const valor = textoDe(origen);
    let fin = { ...o };
    const destinos = () => {
      const lista = [];
      if (Math.abs(fin.j - o.j) >= Math.abs(fin.i - o.i)) { for (let j = Math.min(o.j, fin.j); j <= Math.max(o.j, fin.j); j++) if (j !== o.j) lista.push(celda(o.i, j)); }
      else for (let i = Math.min(o.i, fin.i); i <= Math.max(o.i, fin.i); i++) if (i !== o.i) lista.push(celda(i, o.j));
      return lista.filter((x) => x && visible(x.b.j));
    };
    const marcar = () => { cuerpo.querySelectorAll('.hs-relleno').forEach((n) => n.classList.remove('hs-relleno')); for (const x of destinos()) x.td.classList.add('hs-relleno'); };
    try { asa.setPointerCapture(ev.pointerId); } catch { /* */ }
    const mover = (e2) => { const td = document.elementFromPoint(e2.clientX, e2.clientY)?.closest('td.hs-c'); const p = posDe(td?.querySelector('.hs-persona')); if (p) { fin = p; marcar(); } };
    const terminar = () => {
      asa.removeEventListener('pointermove', mover); asa.removeEventListener('pointerup', terminar); asa.removeEventListener('pointercancel', terminar);
      const lista = destinos();
      cuerpo.querySelectorAll('.hs-relleno').forEach((n) => n.classList.remove('hs-relleno'));
      if (!lista.length || !valor) return;
      const rep = { n: 0 };
      for (const x of lista) if (!x.b.bloqueada) poner(x, valor, rep, origen.rol);
      if (rep.n) avisar(`${valor} ya estaba en ${rep.n === 1 ? 'una de esas faenas' : `${rep.n} de esas faenas`}: se saltó${rep.n === 1 ? '' : 'aron'}.`);
      sel.a = o; sel.b = fin; pintarSel();
    };
    asa.addEventListener('pointermove', mover); asa.addEventListener('pointerup', terminar); asa.addEventListener('pointercancel', terminar);
  });

  for (const fecha of dias) refrescarDia(fecha);
  const todo = el('button', { type: 'button', class: 'boton-enlace texto-chico', onclick: () => { for (const d of dias) if (delDia.get(d).length && plegado(d)) { elegidos[d] = false; aplicarPlegado(d); } guardarPlegados(elegidos); actualizarTodo(); } }, 'Desplegar todos los días');
  for (const fecha of dias) aplicarPlegado(fecha);
  actualizarTodo();

  return {
    nodo: el('div', { class: 'hs' },
      [...datalists.values()],
      cols.length
        ? el('div', { class: 'hs-contenedor' }, tabla)
        : el('p', { class: 'texto-suave' }, 'No hay faenas esta semana. Créalas en el Calendario.'),
      el('div', { class: 'hs-pie-info texto-suave texto-chico' },
        sinFaenas.length && cols.length ? el('span', {}, `Sin faenas: ${sinFaenas.map((d) => `${nombreDia(d)} ${Number(d.slice(8))}`).join(', ')}.`) : null,
        todo,
        el('details', { class: 'hs-atajos' }, el('summary', {}, 'Atajos'), el('p', { class: 'pl-ayuda' },
        el('kbd', {}, '↑↓←→'), ' moverse · ', el('kbd', {}, 'Enter'), ' elige y baja · ', el('kbd', {}, 'Tab'), ' elige y pasa a la faena siguiente · ', el('kbd', {}, 'Shift'), ' + flechas o arrastrar: marcar · ',
        el('kbd', {}, 'Ctrl'), ' + ', el('kbd', {}, 'C'), ' / ', el('kbd', {}, 'V'), ' copiar y pegar (también un bloque desde Excel) · ', el('kbd', {}, 'Supr'), ' quita a las marcadas · las dos rayitas mueven a la persona con su cargo (o todo lo marcado) a otra fila, faena o día; si hay alguien, se cambian · el cuadrito copia a la persona hacia el lado o hacia abajo · el cargo (Op, Cap, Sup, Prev) se cambia con un clic en él · clic en el día lo pliega · se guarda solo')))),
    huboCambios: () => cambios > 0,
    terminar: async () => { cerrarMenuRol(); document.activeElement?.blur?.(); document.removeEventListener('mouseup', soltar); await new Promise((r) => setTimeout(r, 200)); await Promise.all(cols.flatMap((b) => b.filas.map((x) => x.cola))); },
  };
}
