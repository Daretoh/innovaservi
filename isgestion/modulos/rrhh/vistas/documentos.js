// Estado documental: por documento (desplegables con quién lo tiene y a quién le falta, como en InnovaGestión) o
// matriz persona × tipo de documento, con resumen y filtros.
import { el } from '../../../core/ui/dom.js?v=8ba11047';
import { icono } from '../../../core/ui/iconos.js?v=8ba11047';
import { asignadosConPendientes, DIAS_PROXIMAS } from '../proximas.js?v=8ba11047';
import { cargarRrhh, cumplimiento, estadoDoc, iconoEstado, nombreCompleto, nivel } from '../datos.js?v=8ba11047';
import { plegable } from '../../../core/ui/plegable.js?v=8ba11047';
import { porTipo as agruparTipos, tarjetasTipo, cuentaTipo, ponerCss } from '../orden.js?v=8ba11047';
import { avisosIA } from '../../../core/ui/avisos-ia.js?v=8ba11047';

const filtro = { tipo: null, problemas: false, modo: 'documento' };
const ORDEN = { venc: 0, pend: 1, prox: 2, ok: 3, na: 4 };
const CHIP_K = { ok: 'chip-ok', prox: 'chip-prox', venc: 'chip-venc', pend: 'chip-pend', na: '' };

export default async function vista(ctx) {
  // Todo a la vez: datos, faenas próximas y avisos de la IA
  const pDatos = cargarRrhh(ctx);
  const [datos, proximas, avisos] = await Promise.all([
    pDatos,
    asignadosConPendientes(ctx, pDatos).catch(() => null),
    avisosIA(ctx, { origen: 'rrhh' }), ponerCss(),
  ]);
  const activos = datos.vinculos.filter((v) => v.estado === 'activo');
  // Cédulas entregadas sin vencimiento (se pueden leer en lote)
  const sinFecha = activos.filter((v) => { const d = datos.doc(v.persona_id, 'cedula'); return d?.estado === 'entregado' && !d.vence && (d.archivo || d.archivo2); }).length;
  // Tarjetas por tipo de documento (las mismas de la ficha): cuántos están al día entre todas las personas activas
  const grupos = agruparTipos(datos.tiposActivos).map(([x, lista]) => {
    const exigidos = lista.filter(cuentaTipo); const mira = exigidos.length ? exigidos : lista;
    const est = activos.flatMap((v) => mira.map((t) => estadoDoc(t, datos.doc(v.persona_id, t.slug)).k)).filter((k) => k !== 'na');
    const ok = est.filter((k) => k === 'ok' || k === 'prox').length; const venc = est.filter((k) => k === 'venc').length; const pend = est.length - ok - venc;
    return { ...x, tipos: lista, ok, n: est.length, texto: exigidos.length
      ? [`${est.length ? Math.round((ok / est.length) * 100) : 100}% al día`, pend ? `faltan ${pend}` : null, venc ? `${venc} vencido${venc === 1 ? '' : 's'}` : null].filter(Boolean).join(' · ')
      : `${ok} de ${est.length} entregados` };
  });
  if (!grupos.some((g) => g.id === filtro.tipo)) filtro.tipo = null;
  const aVer = grupos.filter((g) => !filtro.tipo || g.id === filtro.tipo);
  const tipos = aVer.flatMap((g) => g.tipos);

  // Totales por tipo (para ver qué documento falta más) y por estado.
  const total = { ok: 0, prox: 0, venc: 0, pend: 0, na: 0 };
  const porTipo = new Map(tipos.map((t) => [t.slug, { ok: 0, n: 0 }]));
  const filas = activos.map((v) => {
    const celdas = tipos.map((t) => {
      const e = estadoDoc(t, datos.doc(v.persona_id, t.slug));
      if (t.cuenta) {
        total[e.k] += 1;
        const pt = porTipo.get(t.slug);
        if (e.k !== 'na') { pt.n += 1; if (e.k === 'ok' || e.k === 'prox') pt.ok += 1; }
      }
      return e;
    });
    return { v, celdas, c: cumplimiento(datos, v.persona_id) };
  }).filter((f) => !filtro.problemas || f.celdas.some((e) => e.k === 'venc' || e.k === 'prox' || e.k === 'pend'));

  const soloProblemas = el('label', { class: 'casilla' },
    el('input', { type: 'checkbox', class: 'interruptor', checked: filtro.problemas, onchange: (ev) => { filtro.problemas = ev.target.checked; ctx.refrescar(); } }),
    'Solo con pendientes o vencidos');

  const tabla = el('table', { class: 'tabla matriz-docs' },
    el('thead', {}, el('tr', {},
      el('th', {}, 'Persona'),
      el('th', { class: 'centro' }, '%'),
      tipos.map((t) => {
        const pt = porTipo.get(t.slug);
        const pct = pt.n ? Math.round((pt.ok / pt.n) * 100) : 100;
        return el('th', { class: 'centro', title: `${t.nombre} · ${pct}% al día` },
          el('span', { class: 'th-vertical' }, t.corto || t.nombre));
      }))),
    el('tbody', {}, filas.length
      ? filas.map(({ v, celdas, c }) => el('tr', {},
          el('td', {}, el('a', { href: ctx.ruta('rrhh.ficha', { p: v.persona_id }) }, nombreCompleto(v.personas))),
          el('td', { class: `centro pct-${nivel(c.pct)}` }, el('strong', {}, `${c.pct}%`)),
          celdas.map((e) => el('td', { class: 'centro' }, iconoEstado(e)))))
      : el('tr', {}, el('td', { colspan: tipos.length + 2, class: 'tabla-vacia' }, 'No hay personas con ese filtro.'))));

  // Por documento: un desplegable por tipo con su avance; adentro, cada persona con su estado (primero lo que falta)
  const porDocumento = () => {
    const bloque = (t, ico) => {
      const gente = activos.map((v) => ({ v, e: estadoDoc(t, datos.doc(v.persona_id, t.slug)) }))
        .filter((x) => !filtro.problemas || ['venc', 'prox', 'pend'].includes(x.e.k));
      const todos = activos.map((v) => estadoDoc(t, datos.doc(v.persona_id, t.slug)));
      const aplica = todos.filter((e) => e.k !== 'na').length; const ok = todos.filter((e) => e.k === 'ok' || e.k === 'prox').length;
      const venc = todos.filter((e) => e.k === 'venc').length; const pend = todos.filter((e) => e.k === 'pend').length;
      if (filtro.problemas && !gente.length) return null;
      gente.sort((a, b) => ORDEN[a.e.k] - ORDEN[b.e.k] || nombreCompleto(a.v.personas).localeCompare(nombreCompleto(b.v.personas)));
      return plegable({
        clave: `rrhh-doc-${t.slug}`, titulo: t.nombre, ico,
        meta: aplica ? `${ok} de ${aplica} al día${pend ? ` · faltan ${pend}` : ''}${t.vence ? ' · vence' : ''}` : 'No aplica a nadie',
        avance: aplica ? Math.round((ok / aplica) * 100) : null,
        chips: [venc ? el('span', { class: 'chip chip-venc' }, `${venc} vencido${venc === 1 ? '' : 's'}`) : null],
        cuerpo: gente.map(({ v, e }) => el('div', { class: 'doc-fila' },
          el('div', { class: 'doc-nombre' }, el('a', { href: ctx.ruta('rrhh.ficha', { p: v.persona_id }) }, nombreCompleto(v.personas))),
          datos.doc(v.persona_id, t.slug)?.desde_sst ? el('span', { class: 'chip chip-ok', title: datos.doc(v.persona_id, t.slug).nota }, icono('chat', { tam: 14 }), 'Firmado')
            : el('span', { class: `chip ${CHIP_K[e.k]}` }, e.k === 'pend' && t.fuente === 'buk' ? 'En Buk' : e.texto))),
      });
    };
    const bloques = aVer.map((g) => [g.titulo, g.tipos.map((t) => bloque(t, g.ico)).filter(Boolean)]).filter(([, b]) => b.length);
    return bloques.length ? el('div', { class: 'plegables' }, bloques.flatMap(([titulo, b]) => [el('h2', { class: 'plegables-grupo' }, titulo), ...b]))
      : el('p', { class: 'texto-suave' }, 'No hay documentos con ese filtro.');
  };
  const modo = el('div', { class: 'pestanas', role: 'tablist' }, [['documento', 'Por documento'], ['matriz', 'Matriz por persona']].map(([k, t]) =>
    el('button', { type: 'button', role: 'tab', 'aria-selected': String(filtro.modo === k), onclick: () => { filtro.modo = k; ctx.refrescar(); } }, t)));

  return el('section', { class: 'listado' },
    el('header', { class: 'listado-cabecera' },
      el('h1', {}, 'Estado documental'),
      el('div', { class: 'listado-acciones' }, soloProblemas)),
    avisos,
    el('div', { class: 'resumen-chips' },
      el('span', { class: 'chip chip-venc' }, icono('alerta', { tam: 14 }), `${total.venc} vencidos`),
      el('span', { class: 'chip chip-prox' }, icono('reloj', { tam: 14 }), `${total.prox} por vencer`),
      el('span', { class: 'chip chip-pend' }, icono('circulo', { tam: 14 }), `${total.pend} pendientes`),
      el('span', { class: 'chip chip-ok' }, icono('check', { tam: 14 }), `${total.ok} al día`),
      el('span', { class: 'texto-suave' }, `${activos.length} personas activas`)),
    sinFecha && ctx.puede('rrhh', 'editar') ? el('a', { class: 'aviso-bandeja', href: ctx.ruta('rrhh.lectura') }, icono('ojo', { tam: 16 }),
      `${sinFecha} cédula${sinFecha === 1 ? '' : 's'} sin fecha de vencimiento: leerlas en lote`, icono('derecha', { tam: 16 })) : null,
    proximas?.length ? el('a', { class: 'aviso-bandeja', href: ctx.ruta('rrhh.proximas') }, icono('calendario', { tam: 16 }),
      `${proximas.length} ${proximas.length === 1 ? 'persona asignada' : 'personas asignadas'} a faenas de los próximos ${DIAS_PROXIMAS} días con documentos vencidos o pendientes`, icono('derecha', { tam: 16 })) : null,
    tarjetasTipo(grupos, filtro.tipo, (id) => { filtro.tipo = id; ctx.refrescar(); }),
    modo,
    !tipos.length ? el('p', { class: 'texto-suave' }, 'No hay tipos de documento configurados.')
      : filtro.modo === 'documento' ? porDocumento() : el('div', { class: 'tabla-contenedor' }, tabla),
    el('p', { class: 'texto-suave texto-chico' }, filtro.modo === 'documento'
      ? 'Toca un documento para ver quién lo tiene y a quién le falta. Haz clic en un nombre para abrir su ficha.'
      : 'Pasa el cursor sobre una columna para ver el nombre completo y su % al día. Haz clic en un nombre para abrir su ficha.'),
  );
}
