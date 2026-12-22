// Editor de una cotización: cliente, datos, grupos (vehículos) con líneas y secciones, costos internos,
// totales y acciones (PDF, enviar, aceptar, rechazar, reabrir, duplicar, dividir, pasar a orden de trabajo).
// Las líneas se editan como planilla: Enter y flechas, pegar desde Excel y arrastrar filas o secciones.
// Ruta: #/cotizaciones.editor?id=<id>
import { el } from '../../../core/ui/dom.js?v=49f505ca';
import { icono } from '../../../core/ui/iconos.js?v=49f505ca';
import { boton } from '../../../core/ui/tabla.js?v=49f505ca';
import { abrirFormulario } from '../../../core/ui/modal.js?v=49f505ca';
import { avisar } from '../../../core/ui/aviso.js?v=49f505ca';
import { dinero, fechaLarga } from '../../../core/ui/formato.js?v=49f505ca';
import {
  nombreEstado, CHIP_ESTADO, TALLAS, totales, totalLinea, costoLinea, numeroTexto, nombreTercero, verPatente, normalizarPatente,
  cargarCotizacion, cargarCatalogo, cargarConfig, datosCliente,
} from '../datos.js?v=49f505ca';
import { duplicar, dividir, pasarAOrden } from '../acciones.js?v=49f505ca';
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const mesTexto = (mes) => `${MESES[Number(mes.slice(5, 7)) - 1]} ${mes.slice(0, 4)}`;
import { pasosSeguimiento, chipEtapa, etapa } from '../seguimiento.js?v=49f505ca';
import { formEmitir } from '../emitir.js?v=49f505ca';
import { darPorPerdida } from '../seguir.js?v=49f505ca';
import { cargarPagos, seccionCobro } from '../pagos.js?v=49f505ca';
import { avance } from '../../taller/seguimiento.js?v=49f505ca';
import { tareaDe, resumenTareas } from '../../taller/tareas-avance.js?v=49f505ca';
import { soloCosto, costosDeGrupos, costoFuera, sinRepetir, sumaCostos, yaTraidos } from '../costos-orden.js?v=49f505ca';
import { nombreEstado as estadoOrden } from '../../taller/datos.js?v=49f505ca';
import { margenPct } from '../costos-linea.js?v=49f505ca';
import { verPdf, descargarPdf, descargarConHijas } from '../descargar.js?v=49f505ca';
const margenTexto = (venta, costo) => { const m = margenPct(venta, costo); return `${dinero(venta - costo)}${m == null ? '' : ` (${m.toLocaleString('es-CL', { maximumFractionDigits: 1 })} %)`}`; };

// Celda a enfocar después de recargar (ej.: la línea recién creada)
let foco = null;
// Número escrito en Chile o copiado de Excel: "$ 12.990", "1,5", "10 %" → número (null si no es)
function aNumero(s) {
  let x = String(s).replace(/[$%\s]/g, '');
  if (!x) return null;
  if (x.includes(',')) x = x.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(x)) x = x.replace(/\./g, '');
  const n = Number(x);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export default async function vista(ctx) {
  const c = await cargarCotizacion(ctx, ctx.params.id);
  const volver = el('a', { class: 'volver', href: ctx.ruta('cotizaciones.lista') }, icono('volver', { tam: 16 }), 'Cotizaciones');
  if (!c || c.deleted_at) return el('section', { class: 'listado' }, volver, el('h1', {}, 'Cotización no encontrada'));
  const [catalogo, clientes, cfg, revision, packs] = await Promise.all([
    cargarCatalogo(ctx, c.tercero_id),
    ctx.api.from('terceros').select('*').eq('empresa_id', ctx.empresa.id).is('deleted_at', null).contains('tipo', ['cliente']).order('razon_social'),
    cargarConfig(ctx),
    // Semáforo de ganancia por línea (Catálogo 1.4): solo con permiso de costos del catálogo
    ctx.puede('catalogo', 'aprobar') ? import('../../catalogo/revision.js?v=49f505ca').then(async (m) => ({ m, indice: await m.cargarIndice(ctx) })).catch(() => null) : null,
    // Packs del catálogo (Catálogo 008), solo en borrador
    c.estado === 'borrador' ? import('../pack.js?v=49f505ca').then((m) => m.cargarPacks(ctx)).catch(() => null) : null,
  ]);
  // Hija de una cotización del mes (Cotizaciones 009): congelada; se cambia, factura y cobra en la madre
  const editable = c.estado === 'borrador' && !c.madre_id && ctx.puede('cotizaciones', 'editar');
  // Seguimiento de OC, factura y cobro: por ahora solo clientes "siempre por cotizar" (Guillermo Morales)
  const conOC = !!(clientes.data ?? []).find((t) => t.id === c.tercero_id)?.por_cotizar;
  const conTaller = ctx.puede('taller', 'ver');
  const grupos = c.cot_grupos;
  const lineas = c.cot_lineas;

  // Avance desde el taller (como el OS): la orden ligada a cada grupo y el ítem en verde si su trabajo está hecho
  const idsOrden = grupos.map((g) => g.orden_id).filter(Boolean);
  const [ords, svs] = conTaller && idsOrden.length ? await Promise.all([
    ctx.api.from('tal_ordenes').select('id, numero, estado, cobrado, tareas, fecha_cita, ingreso_at, entregado_at, created_at, tal_orden_servicios(nombre, precio)').in('id', idsOrden),
    ctx.api.from('tal_servicios').select('nombre, tareas').eq('empresa_id', ctx.empresa.id),
  ]) : [{ data: [] }, { data: [] }];
  const ordenDe = new Map((ords.data ?? []).map((o) => [o.id, o]));
  const tareasDe = new Map((svs.data ?? []).map((x) => [x.nombre.trim().toLowerCase(), x.tareas ?? []]));
  const hecho = (g, l) => {
    const o = ordenDe.get(g.orden_id); if (!o || l.tipo === 'seccion') return false;
    // El trabajo marcado en la orden manda (2026-12-09): una orden terminada con algo sin marcar no lo da por hecho
    const t = tareaDe(o, l.descripcion); if (t) return t.ok;
    if (['terminado', 'entregado'].includes(o.estado)) return true;
    const suyas = tareasDe.get((l.descripcion ?? '').trim().toLowerCase()) ?? [];
    return o.estado === 'proceso' && suyas.length > 0 && suyas.every((t) => o.tareas.some((x) => x.t === t && x.ok));
  };
  // La orden y la cotización van al día solas (Cotizaciones 011); si difieren (cotización enviada, sin permiso del
  // taller u orden cobrada), se avisa con "Traer de la orden" / "Llevar a la orden"
  const firma = (pares) => pares.map(([n, p]) => `${n.trim().toLowerCase()}|${p}`).sort().join('#');
  const itemsCot = (g) => lineas.filter((l) => l.grupo_id === g.id && l.tipo === 'item' && (l.descripcion ?? '').trim())
    .map((l) => [`${l.descripcion.trim()}${Number(l.cantidad) !== 1 ? ` × ${Number(l.cantidad)}` : ''}`, totalLinea(l)]);
  const difiere = (g) => {
    const o = ordenDe.get(g.orden_id); if (!o || !o.tal_orden_servicios?.length || c.madre_id) return null;
    const cot = itemsCot(g); const ord = o.tal_orden_servicios.filter((x) => (x.nombre ?? '').trim()).map((x) => [x.nombre, x.precio]);
    if (firma(cot) === firma(ord)) return null;
    return { o, cot: cot.reduce((a, x) => a + x[1], 0), ord: ord.reduce((a, x) => a + x[1], 0) };
  };
  const alinear = async (g, sentido, b) => {
    b.disabled = true;
    const { error } = await ctx.api.rpc('cot_alinear_orden', { p_grupo: g.id, p_sentido: sentido });
    if (error) { avisar(error.message, 'error'); b.disabled = false; return; }
    avisar(sentido === 'traer' ? 'La cotización quedó con los servicios de la orden.' : 'La orden quedó con las líneas de la cotización.');
    ctx.refrescar();
  };
  const avisoOrden = (g) => {
    const d = difiere(g); if (!d) return null;
    return el('div', { class: 'aviso-bandeja' }, icono('alerta', { tam: 16 }),
      el('span', {}, `La orden N° ${d.o.numero} tiene otros servicios (${dinero(d.ord)}; aquí ${dinero(d.cot)}).`),
      editable ? boton('Traer de la orden', { icono: 'abajo', onclick: (ev) => alinear(g, 'traer', ev.currentTarget) }) : null,
      ctx.puede('cotizaciones', 'editar') && ctx.puede('taller', 'editar') && !d.o.cobrado && d.o.estado !== 'anulada' && d.cot > 0
        ? boton('Llevar a la orden', { icono: 'llave', onclick: (ev) => alinear(g, 'llevar', ev.currentTarget) }) : null,
      !editable && c.estado !== 'borrador' ? el('span', { class: 'texto-chico texto-suave' }, 'Para traerlos, reabre la cotización.') : null);
  };
  // Cotizaciones que nacieron de esta al dividirla (una por vehículo): a cuál pasó cada vehículo y en qué va (005)
  const { data: hijas } = await ctx.api.from('cot_cotizaciones').select('id, numero, estado, oc_numero, oc_fecha, factura_numero, cobro_fecha, cot_grupos(orden_id, patente)')
    .eq('origen_id', c.id).is('deleted_at', null).order('numero');
  const hijaDe = new Map();
  for (const h of hijas ?? []) for (const hg of h.cot_grupos) {
    const g = grupos.find((x) => !hijaDe.has(x.id) && ((hg.orden_id && x.orden_id === hg.orden_id) || (hg.patente && x.patente === hg.patente)));
    if (g) hijaDe.set(g.id, h);
  }
  const ligadas = [...ordenDe.values()];
  const avanceTotal = ligadas.length ? Math.round(ligadas.reduce((a, o) => a + avance(o), 0) / ligadas.length) : null;
  const barraAvance = (p, texto, extra = null) => el('div', { class: 'cot-avance' }, el('span', { class: 'seg-barra' }, el('i', { style: `width:${p}%` })), el('span', { class: 'texto-chico' }, texto, extra));
  // Costos de cada vehículo en Costos y gastos e insumos: cuentan en el margen aunque nadie los haya traído a las líneas
  const costosG = await costosDeGrupos(ctx, grupos, ordenDe);
  const vistos = new Set();
  const gastosDe = new Map(grupos.map((g) => [g.id, sinRepetir(costosG.get(g.id) ?? [], vistos)]));

  // ---- Totales (se actualizan en pantalla sin recargar)
  const caja = {};
  // Semáforo: cuánto deja la línea contra la ganancia que se quiere (costo anotado o, si no hay, el del catálogo)
  const costoEstimado = (g, l) => {
    if (!revision?.indice) return null;
    const m = revision.m.reconocer(revision.indice, l.descripcion, g.titulo ?? '');
    return m?.calc ? Math.round(m.calc.costo * (Number(l.cantidad) || 1)) : null;
  };
  const pintarSemaforo = (g, l) => {
    const sem = caja[`sem-${l.id}`];
    if (!sem || !revision?.indice) return;
    const match = revision.m.reconocer(revision.indice, l.descripcion, g.titulo ?? '');
    const r = Number(l.precio) > 0 && (match || costoLinea(l)) ? revision.m.revisarLinea(l, match, revision.indice.objetivo) : null;
    sem.hidden = !r || r.margen == null;
    if (sem.hidden) return;
    const estado = r.margen < 0 ? 'mal' : r.objetivo != null && r.margen < r.objetivo - 0.05 ? 'bajo' : 'bien';
    sem.className = `cot-sem cot-sem-${estado}${r.fuente === 'catalogo' ? ' cot-sem-estimado' : ''}`;
    sem.textContent = `${Math.round(r.margen)} %`;
    const partes = [
      `Ganas ${dinero(r.venta - r.costo)} (${Math.round(r.margen)} %)${r.objetivo != null ? `; quieres ${r.objetivo} %` : ''}.`,
      r.fuente === 'catalogo' ? `Costo del catálogo (${match.p.nombre}): ${dinero(r.costo)} con envío e instalación. Anótalo con el botón Costo.` : null,
      r.faltas.includes('descuento') ? `El descuento de ${Number(l.desc_pct)} % la deja bajo lo que quieres.` : null,
      r.faltas.includes('sin_envio') ? 'Falta el envío en el costo.' : null,
      r.faltas.includes('sin_inst') ? 'Falta la instalación en el costo.' : null,
      r.faltas.includes('compartido') ? 'El costo es más que la venta: si es un material de todo el vehículo, anótalo repartido.' : null,
      estado !== 'bien' && r.debio != null ? `Para ganar ${r.objetivo} %: ${dinero(r.debio)}.` : null,
    ].filter(Boolean);
    sem.title = partes.join(' ');
    sem.setAttribute('aria-label', partes.join(' '));
  };
  const pintarTotales = () => {
    const t = totales(c, grupos, lineas);
    const traidos = yaTraidos(lineas);
    let fueraTotal = 0;
    let ventaCon = 0; let costoEst = 0; let sinCosto = 0; let ventaSin = 0;
    for (const g of grupos) {
      if (caja[`g-${g.id}`]) caja[`g-${g.id}`].textContent = dinero(t.porGrupo.get(g.id) ?? 0);
      // Costo y margen del vehículo (subtotal menos sus costos internos y los gastos que no están en las líneas)
      const delG = lineas.filter((l) => l.grupo_id === g.id);
      const { extra } = costoFuera(delG, gastosDe.get(g.id) ?? [], traidos);
      fueraTotal += extra;
      const cg = delG.reduce((s2, l) => s2 + costoLinea(l), 0) + extra;
      // Para el margen total solo cuenta lo que tiene costo: la línea con costo, las líneas de una sección con costo,
      // todo el vehículo si tiene gastos en Costos, o el costo del catálogo (estimado). Lo demás se avisa aparte.
      let secConCosto = false;
      for (const l of [...delG].sort((a, b) => a.orden - b.orden)) {
        if (l.tipo === 'seccion') { secConCosto = costoLinea(l) > 0; continue; }
        const venta = totalLinea(l);
        if (!venta) continue;
        if (costoLinea(l) > 0 || secConCosto || extra > 0) { ventaCon += venta; continue; }
        const est = costoEstimado(g, l);
        if (est != null) { ventaCon += venta; costoEst += est; } else { sinCosto++; ventaSin += venta; }
      }
      if (caja[`m-${g.id}`]) caja[`m-${g.id}`].textContent = cg ? ` · costo ${dinero(cg)} · margen ${dinero((t.porGrupo.get(g.id) ?? 0) - cg)}` : '';
    }
    // Subtotal de cada sección (como el OS: "Precio $…" en el título), de la sección hasta la siguiente
    for (const g of grupos) {
      let s = null;
      for (const l of lineas.filter((x) => x.grupo_id === g.id).sort((a, b) => a.orden - b.orden)) {
        if (l.tipo === 'seccion') { s = caja[`s-${l.id}`]; if (s) { s.total = 0; s.costo = costoLinea(l); s.textContent = dinero(0); } continue; }
        if (s) { s.total += totalLinea(l); s.costo += costoLinea(l); s.textContent = dinero(s.total); }
        // margen de la línea en el título del botón de costo
        pintarSemaforo(g, l);
        const bl = caja[`lm-${l.id}`];
        if (bl) bl.title = costoLinea(l) ? `Costo ${dinero(costoLinea(l))} · margen ${margenTexto(totalLinea(l), costoLinea(l))}. Interno: no sale en el PDF.` : 'Costos internos (lo que nos cotizaron; no salen en el PDF)';
      }
      // costo y margen de cada sección (sus costos y los de sus líneas)
      for (const l of lineas.filter((x) => x.grupo_id === g.id && x.tipo === 'seccion')) {
        const sx = caja[`s-${l.id}`]; const m = caja[`sm-${l.id}`];
        if (sx && m) m.textContent = sx.costo ? `· costo ${dinero(sx.costo)} · margen ${margenTexto(sx.total, sx.costo)}` : '';
      }
    }
    caja.sub.textContent = dinero(t.sub);
    caja.desc.textContent = `− ${dinero(t.desc)}`;
    caja.neto.textContent = dinero(t.neto);
    caja.iva.textContent = dinero(t.iva);
    caja.filaIva.hidden = !c.con_iva;
    caja.total.textContent = dinero(t.total);
    // Descuento adicional repartido en proporción; margen sobre lo que tiene costo (no sobre todo el neto)
    const factor = t.sub ? t.neto / t.sub : 1;
    const base = Math.round(ventaCon * factor);
    const margen = base - (t.costo + fueraTotal + costoEst);
    caja.costo.textContent = dinero(t.costo + fueraTotal);
    caja.costoFuera.textContent = dinero(fueraTotal);
    caja.filaFuera.hidden = !fueraTotal;
    caja.margen.textContent = base ? `${dinero(margen)} (${Math.round((margen / base) * 100)} %)` : 'Sin costos';
    caja.margenNota.hidden = !sinCosto && !costoEst;
    caja.margenNota.textContent = [
      costoEst ? `Incluye ${dinero(costoEst)} de costo estimado del catálogo.` : null,
      sinCosto ? `${sinCosto} línea${sinCosto === 1 ? '' : 's'} sin costo (${dinero(Math.round(ventaSin * factor))}) no ${sinCosto === 1 ? 'cuenta' : 'cuentan'}: anota su costo para saber si ${sinCosto === 1 ? 'gana' : 'ganan'}.` : null,
    ].filter(Boolean).join(' ');
    caja.margen.classList.toggle('texto-error', margen < 0);
  };

  const guardarCot = async (cambios, aviso = null) => {
    const { error } = await ctx.api.from('cot_cotizaciones').update(cambios).eq('id', c.id);
    if (error) { avisar(error.message, 'error'); return false; }
    Object.assign(c, cambios); if (aviso) avisar(aviso); return true;
  };
  const campoCot = (id, etiqueta, { tipo = 'text', refrescar = false } = {}) => {
    const ctl = tipo === 'checkbox'
      ? el('input', { type: 'checkbox', id: `c-${id}`, checked: !!c[id], disabled: !editable })
      : tipo === 'textarea'
        ? Object.assign(el('textarea', { class: 'campo', id: `c-${id}`, rows: 2, disabled: !(ctx.puede('cotizaciones', 'editar')) }), { value: c[id] ?? '' })
        : el('input', { class: 'campo', id: `c-${id}`, type: tipo, value: c[id] ?? '', disabled: !editable, min: tipo === 'number' ? 0 : null });
    ctl.addEventListener('change', async () => {
      let v = tipo === 'checkbox' ? ctl.checked : ctl.value.trim();
      if (tipo === 'number') v = Math.max(0, Number(v) || 0);
      else if (v === '') v = null;
      if (await guardarCot({ [id]: v })) { if (refrescar) ctx.refrescar(); else pintarTotales(); }
    });
    if (tipo === 'checkbox') return el('label', { class: 'casilla' }, ctl, etiqueta);
    return el('div', { class: 'form-fila' }, el('label', { for: `c-${id}` }, etiqueta), ctl);
  };

  // Agrupar las secciones en el PDF (como el OS, en cada cotización; sin elegir, la opción de Diseño)
  const campoAgrupar = () => {
    const ctl = el('input', { type: 'checkbox', checked: c.agrupar_secciones ?? !!cfg.agrupar_secciones, disabled: !editable });
    ctl.addEventListener('change', () => guardarCot({ agrupar_secciones: ctl.checked }));
    return el('label', { class: 'casilla', title: 'Cada sección sale en una línea con su total; "Extras" se detalla' }, ctl, 'Agrupar las secciones en el PDF');
  };

  // Validez con atajos de 7, 15 y 30 días (como el OS)
  const campoValidez = () => {
    const nodo = campoCot('validez_dias', 'Validez (días)', { tipo: 'number' });
    const ctl = nodo.querySelector('input');
    if (editable) nodo.append(el('div', { class: 'segmento segmento-chico', role: 'group', 'aria-label': 'Vigencia' }, [7, 15, 30].map((d) => el('button', {
      type: 'button', 'aria-pressed': String(Number(c.validez_dias) === d), onclick: async (ev) => {
        const b = ev.currentTarget;
        if (!(await guardarCot({ validez_dias: d }))) return;
        ctl.value = d; b.parentElement.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      } }, `${d} días`))));
    return nodo;
  };

  // ---- Cliente
  const selCliente = el('select', { class: 'campo', disabled: !editable, 'aria-label': 'Cliente' },
    el('option', { value: '' }, 'Sin cliente del maestro'), (clientes.data ?? []).map((t) => el('option', { value: t.id, selected: t.id === c.tercero_id }, nombreTercero(t))));
  selCliente.addEventListener('change', async () => {
    const t = (clientes.data ?? []).find((x) => x.id === selCliente.value) ?? null;
    if (await guardarCot(datosCliente(t), 'Cliente actualizado.')) ctx.refrescar();
  });

  // ---- Líneas (planilla: Enter y flechas para moverse, pegar desde Excel, arrastrar filas y secciones)
  const datalist = el('datalist', { id: 'cot-catalogo' }, catalogo.nombres.map((n) => el('option', { value: n, label: catalogo.ayuda?.get(n) ?? null })));
  const pendientes = new Set();   // guardados en curso: se esperan antes de recargar
  const guardarLinea = (l, cambios) => {
    const p = (async () => {
      const { error } = await ctx.api.from('cot_lineas').update(cambios).eq('id', l.id);
      if (error) { avisar(error.message, 'error'); return false; }
      Object.assign(l, cambios); pintarTotales(); return true;
    })();
    pendientes.add(p); p.finally(() => pendientes.delete(p));
    return p;
  };
  const delGrupo = (g) => lineas.filter((x) => x.grupo_id === g.id);
  // Deja las líneas del grupo en el orden indicado (solo actualiza las que cambian; las que vienen de otro grupo se pasan a este)
  const reordenar = async (g, orden) => {
    await Promise.all(pendientes);
    const cambios = orden.map((l, i) => [l, i + 1]).filter(([l, n]) => l.orden !== n || l.grupo_id !== g.id);
    const res = await Promise.all(cambios.map(([l, n]) => ctx.api.from('cot_lineas').update(l.grupo_id === g.id ? { orden: n } : { orden: n, grupo_id: g.id }).eq('id', l.id)));
    const err = res.find((r) => r.error);
    if (err) avisar(err.error.message, 'error');
    ctx.refrescar();
  };
  // Bloque que se mueve: la línea, o la sección con sus líneas hasta la siguiente sección
  const bloque = (g, l) => {
    const del = delGrupo(g); const i = del.indexOf(l);
    if (l.tipo !== 'seccion') return [l];
    const fin = del.findIndex((x, j) => j > i && x.tipo === 'seccion');
    return del.slice(i, fin < 0 ? del.length : fin);
  };
  // Mueve el bloque de l (del grupo g) junto a destino en el grupo gd (el mismo u otro vehículo);
  // sin destino, al final de gd
  const mover = (g, l, destino, despues, gd = g) => {
    const mov = bloque(g, l);
    if (destino && mov.includes(destino)) return;
    const resto = delGrupo(gd).filter((x) => !mov.includes(x));
    const j = destino ? resto.indexOf(destino) + (despues ? 1 : 0) : resto.length;
    reordenar(gd, [...resto.slice(0, j), ...mov, ...resto.slice(j)]);
  };
  const subirBajar = (g, l, dir) => {
    const del = delGrupo(g); const otra = del[del.indexOf(l) + dir];
    if (otra) mover(g, l, otra, dir > 0);
  };
  // Costos internos de una línea o una sección (lo que nos cotizó el proveedor) con margen y precio (costos-linea.js).
  // Los costos traídos de la orden conservan su registro_id (para no volver a traerlos).
  let proveedores = null;
  const costos = async (g, l) => {
    const { abrirCostos } = await import('../costos-linea.js?v=49f505ca');
    if (!proveedores) {
      const { data } = await ctx.api.from('terceros').select('*').eq('empresa_id', ctx.empresa.id).is('deleted_at', null).contains('tipo', ['proveedor']).order('razon_social');
      const usados = lineas.flatMap((x) => (x.costos ?? []).map((k) => k.proveedor)).filter(Boolean);
      proveedores = [...new Set([...usados, ...(data ?? []).map(nombreTercero)])];
    }
    const items = l.tipo === 'seccion' ? bloque(g, l).filter((x) => x.tipo === 'item') : [l];
    abrirCostos({
      ctx, linea: l, items, proveedores, editable, grupoId: g.id,
      costoItems: l.tipo === 'seccion' ? items.reduce((s, x) => s + costoLinea(x), 0) : 0,
      guardar: async (lista) => {
        await Promise.all(pendientes);
        if (!(await guardarLinea(l, { costos: lista }))) throw new Error('No se pudo guardar.');
      },
      aplicarPrecios: async (cambios) => {
        const res = await Promise.all(cambios.map(([x, precio]) => guardarLinea(x, { precio })));
        if (res.some((r) => !r)) throw new Error('No se pudieron poner todos los precios.');
      },
      alCerrar: (cambio) => { if (cambio) ctx.refrescar(); },
    });
  };
  // Costos de la orden ligada: trabajo de terceros, compras con la patente y los insumos, como ítems con costo y precio 0
  const traerCostos = async (g, btn) => {
    btn.disabled = true;
    try {
      await Promise.all(pendientes);
      const { costosDeOrdenes, lineasCosto, yaTraidos } = await import('../costos-orden.js?v=49f505ca');
      const o = ordenDe.get(g.orden_id);
      const nuevas = lineasCosto((await costosDeOrdenes(ctx, [{ ...o, patente: g.patente }])).get(o.id) ?? [], yaTraidos(delGrupo(g)));
      if (!nuevas.length) { avisar('No hay costos nuevos en la orden.'); return; }
      const max = Math.max(0, ...delGrupo(g).map((x) => x.orden));
      const { error } = await ctx.api.from('cot_lineas').insert(nuevas.map((x, k) => ({ ...x, grupo_id: g.id, cotizacion_id: c.id, empresa_id: ctx.empresa.id, orden: max + k + 1 })));
      if (error) throw new Error(error.message);
      avisar(`${nuevas.length} costo(s) traído(s). Ponles precio si se cobran; con precio 0 no salen en el PDF.`);
      ctx.refrescar();
    } catch (e) { avisar(e.message, 'error'); } finally { btn.disabled = false; }
  };
  let arrastre = null;   // { g, l } mientras se arrastra una fila
  const filaLinea = (g, l) => {
    const fila = el('div', { class: `cot-fila${l.tipo === 'seccion' ? ' cot-fila-seccion' : ''}${hecho(g, l) ? ' cot-hecho' : ''}`, 'data-linea': l.id, title: hecho(g, l) ? 'Trabajo hecho en el taller' : null });
    const asa = el('button', { type: 'button', class: 'boton-icono cot-asa', title: l.tipo === 'seccion' ? 'Arrastrar la sección con sus líneas' : 'Arrastrar', 'aria-label': 'Arrastrar' }, icono('arrastrar', { tam: 14 }));
    asa.addEventListener('mousedown', () => { fila.draggable = true; });
    asa.addEventListener('mouseup', () => { fila.draggable = false; });
    fila.addEventListener('dragstart', (ev) => { arrastre = { g, l }; ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setData('text/plain', l.id); fila.classList.add('cot-arrastrando'); });
    fila.addEventListener('dragend', () => { fila.draggable = false; arrastre = null; fila.classList.remove('cot-arrastrando'); });
    fila.addEventListener('dragover', (ev) => {
      if (!arrastre) return;
      ev.preventDefault(); ev.stopPropagation();
      const r = fila.getBoundingClientRect(); const despues = ev.clientY > r.top + r.height / 2;
      fila.classList.toggle('cot-soltar-antes', !despues); fila.classList.toggle('cot-soltar-despues', despues);
    });
    fila.addEventListener('dragleave', () => fila.classList.remove('cot-soltar-antes', 'cot-soltar-despues'));
    fila.addEventListener('drop', (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      const despues = fila.classList.contains('cot-soltar-despues');
      fila.classList.remove('cot-soltar-antes', 'cot-soltar-despues');
      if (arrastre && arrastre.l !== l) mover(arrastre.g, arrastre.l, l, despues, g);
    });
    const acciones = editable ? el('span', { class: 'cot-acc' }, asa,
      el('button', { type: 'button', class: 'boton-icono', title: 'Subir', 'aria-label': 'Subir línea', onclick: () => subirBajar(g, l, -1) }, icono('arriba', { tam: 14 })),
      el('button', { type: 'button', class: 'boton-icono', title: 'Bajar', 'aria-label': 'Bajar línea', onclick: () => subirBajar(g, l, 1) }, icono('abajo', { tam: 14 })),
      el('button', { type: 'button', class: 'boton-icono', title: 'Quitar', 'aria-label': 'Quitar línea', onclick: async () => {
        await Promise.all(pendientes);
        const { error } = await ctx.api.from('cot_lineas').delete().eq('id', l.id);
        if (error) avisar(error.message, 'error'); else ctx.refrescar();
      } }, icono('cerrar', { tam: 14 }))) : el('span');
    if (l.tipo === 'seccion') {
      const tit = el('input', { class: 'campo cot-seccion', value: l.descripcion, placeholder: 'Título de la sección (ej.: INSTALACIÓN DE PPF)', disabled: !editable, 'data-col': 0, 'aria-label': 'Título de la sección' });
      tit.addEventListener('change', () => guardarLinea(l, { descripcion: tit.value.trim() }));
      const suma = (caja[`s-${l.id}`] = el('span', { class: 'cot-seccion-suma' }));
      const otra = editable ? el('button', { type: 'button', class: 'boton boton-secundario boton-chico', title: 'Agregar una línea al final de esta sección', onclick: () => lineaEnSeccion(g, l) }, '+ línea') : null;
      const conCosto = costoLinea(l) > 0;
      const btnCostoSec = (editable || conCosto) ? el('button', { type: 'button', class: `boton boton-secundario boton-chico ${conCosto ? 'cot-con-costo' : ''}`, title: 'Costos internos de la sección (lo que nos cotizaron; no salen en el PDF)', onclick: () => costos(g, l) }, conCosto ? dinero(costoLinea(l)) : 'Costo') : null;
      fila.append(tit, el('span', { class: 'cot-seccion-pie' }, 'Precio ', suma, (caja[`sm-${l.id}`] = el('span', { class: 'cot-margen' })), btnCostoSec, otra), acciones);
      return fila;
    }
    const desc = el('input', { class: 'campo', value: l.descripcion, list: 'cot-catalogo', placeholder: 'Descripción o servicio', disabled: !editable, 'aria-label': 'Descripción', 'data-col': 0 });
    const cant = el('input', { class: 'campo campo-num', type: 'number', min: 0, step: 'any', value: l.cantidad, disabled: !editable, 'aria-label': 'Cantidad', 'data-col': 1 });
    const precio = el('input', { class: 'campo campo-num', type: 'number', min: 0, value: l.precio, disabled: !editable, 'aria-label': 'Precio', 'data-col': 2 });
    const dpct = el('input', { class: 'campo campo-num', type: 'number', min: 0, max: 100, step: 'any', value: l.desc_pct, disabled: !editable, 'aria-label': 'Descuento %', 'data-col': 3 });
    const totTxt = el('span', {}, dinero(totalLinea(l)));
    const tot = el('span', { class: 'cot-total' }, totTxt, (caja[`sem-${l.id}`] = el('span', { class: 'cot-sem', hidden: true, role: 'img' })));
    const btnCosto = el('button', { type: 'button', class: `boton boton-secundario boton-chico ${costoLinea(l) ? 'cot-con-costo' : ''}`, disabled: !editable && !costoLinea(l), title: 'Costos internos (lo que nos cotizaron; no salen en el PDF)' }, costoLinea(l) ? dinero(costoLinea(l)) : 'Costo');
    caja[`lm-${l.id}`] = btnCosto;
    btnCosto.addEventListener('click', () => costos(g, l));
    const recalcular = () => { totTxt.textContent = dinero(totalLinea(l)); };
    desc.addEventListener('change', async () => {
      const cambios = { descripcion: desc.value.trim() };
      const sugerido = catalogo.precio(cambios.descripcion, g.talla);
      if (sugerido != null && !Number(l.precio)) { cambios.precio = sugerido; precio.value = sugerido; }
      if (await guardarLinea(l, cambios)) recalcular();
    });
    for (const [inp, col] of [[cant, 'cantidad'], [precio, 'precio'], [dpct, 'desc_pct']]) {
      inp.addEventListener('change', async () => {
        const v = Math.max(0, Number(inp.value) || 0);
        if (await guardarLinea(l, { [col]: col === 'precio' ? Math.round(v) : Math.min(col === 'desc_pct' ? 100 : Infinity, v) })) recalcular();
      });
    }
    if (soloCosto(l)) { fila.classList.add('cot-solo-costo'); fila.title = 'Solo costo: no sale en el PDF; ponle precio si se cobra'; }
    fila.append(desc, cant, precio, dpct, tot, btnCosto, acciones);
    return fila;
  };

  // "+ línea" de una sección: la línea nueva queda al final de la sección (antes de la siguiente)
  const lineaEnSeccion = async (g, sec) => {
    await Promise.all(pendientes);
    const del = delGrupo(g).sort((a, b) => a.orden - b.orden);
    const ult = bloque(g, sec).at(-1);
    const { data, error } = await ctx.api.from('cot_lineas').insert({ grupo_id: g.id, cotizacion_id: c.id, empresa_id: ctx.empresa.id, orden: ult.orden + 1, tipo: 'item', descripcion: '' }).select('*').single();
    if (error) { avisar(error.message, 'error'); return; }
    const i = del.indexOf(ult) + 1;
    foco = { linea: data.id, col: 0 };
    await reordenar(g, [...del.slice(0, i), data, ...del.slice(i)]);
  };
  const agregarLinea = async (g, tipo) => {
    await Promise.all(pendientes);
    const max = Math.max(0, ...delGrupo(g).map((x) => x.orden));
    const { data, error } = await ctx.api.from('cot_lineas').insert({ grupo_id: g.id, cotizacion_id: c.id, empresa_id: ctx.empresa.id, orden: max + 1, tipo, descripcion: '' }).select('id').single();
    if (error) { avisar(error.message, 'error'); return; }
    foco = { linea: data.id, col: 0 };
    ctx.refrescar();
  };

  // Teclado: Enter baja (en la última fila crea una línea), Mayús+Enter sube; flechas arriba/abajo en
  // cantidades y precios (en la descripción quedan para elegir del catálogo); izquierda/derecha al borde del texto.
  const navegar = (g, hoja) => (ev) => {
    const t = ev.target;
    if (t.dataset?.col == null || ev.altKey || ev.ctrlKey || ev.metaKey) return;
    const filas = [...hoja.querySelectorAll('[data-linea]')];
    const fila = t.closest('[data-linea]'); const i = filas.indexOf(fila); const col = Number(t.dataset.col);
    const ir = (f, c) => { const x = f && (f.querySelector(`[data-col="${c}"]`) ?? f.querySelector('[data-col="0"]')); if (x) { x.focus(); x.select?.(); } return !!x; };
    const numero = t.type === 'number';
    const alBorde = (fin) => numero || (fin ? t.selectionStart === t.value.length : t.selectionEnd === 0);
    if (ev.key === 'Enter') {
      ev.preventDefault();
      if (ev.shiftKey) { ir(filas[i - 1], col); return; }
      if (!ir(filas[i + 1], col) && editable) { t.blur(); agregarLinea(g, 'item'); }
    } else if ((ev.key === 'ArrowDown' || ev.key === 'ArrowUp') && (numero || fila.classList.contains('cot-fila-seccion'))) {
      ev.preventDefault();
      ir(filas[i + (ev.key === 'ArrowDown' ? 1 : -1)], col);
    } else if (ev.key === 'ArrowLeft' && col > 0 && alBorde(false)) {
      ev.preventDefault(); ir(fila, col - 1);
    } else if (ev.key === 'ArrowRight' && alBorde(true)) {
      const sig = fila.querySelector(`[data-col="${col + 1}"]`);
      if (sig) { ev.preventDefault(); sig.focus(); sig.select?.(); }
    }
  };

  // Pegar desde Excel (varias celdas): columnas Descripción, Cant., Precio, Desc. % a partir de la celda
  // donde se pega; rellena hacia abajo las líneas existentes (salta secciones) y crea las que falten.
  // Una fila pegada solo con texto en MAYÚSCULAS se crea como sección.
  const pegar = (g) => async (ev) => {
    const t = ev.target;
    if (!editable || t.dataset?.col == null) return;
    const texto = ev.clipboardData?.getData('text/plain') ?? '';
    if (!/[\t\n]/.test(texto.trim())) return;   // una sola celda: pegado normal
    ev.preventDefault();
    await Promise.all(pendientes);
    const filasPeg = texto.replace(/\r/g, '').split('\n').filter((r) => r.trim()).map((r) => r.split('\t'));
    const col0 = Number(t.dataset.col);
    const del = delGrupo(g);
    const desde = del.findIndex((x) => x.id === t.closest('[data-linea]').dataset.linea);
    const destino = del.slice(desde).filter((x) => x.tipo === 'item');
    const valores = (celdas) => {
      const v = {};
      celdas.forEach((s, k) => {
        const col = col0 + k; const x = s.trim();
        if (col === 0) { if (x) v.descripcion = x; } else if (col <= 3) { const n = aNumero(x); if (n != null) v[['', 'cantidad', 'precio', 'desc_pct'][col]] = col === 2 ? Math.round(n) : col === 3 ? Math.min(100, n) : n; }
      });
      return v;
    };
    const conPrecio = (v, l) => {
      if (v.descripcion && v.precio == null && !Number(l?.precio)) { const p = catalogo.precio(v.descripcion, g.talla); if (p != null) v.precio = p; }
      return v;
    };
    try {
      const updates = []; const nuevas = [];
      const vacia = (l) => !l.descripcion.trim() && !Number(l.precio);
      filasPeg.forEach((celdas, k) => {
        const v = valores(celdas);
        if (!Object.keys(v).length) return;
        const seccion = col0 === 0 && celdas.slice(1).every((x) => !x.trim()) && /\p{L}/u.test(v.descripcion ?? '') && v.descripcion === v.descripcion.toUpperCase();
        if (k < destino.length) { updates.push([destino[k], seccion && vacia(destino[k]) ? { tipo: 'seccion', descripcion: v.descripcion } : conPrecio(v, destino[k])]); return; }
        // todas con las mismas columnas (en una inserción de varias filas, las que faltan quedarían nulas)
        nuevas.push(seccion ? { tipo: 'seccion', descripcion: v.descripcion, cantidad: 1, precio: 0, desc_pct: 0 }
          : { tipo: 'item', descripcion: '', cantidad: 1, precio: 0, desc_pct: 0, ...conPrecio(v) });
      });
      const max = Math.max(0, ...del.map((x) => x.orden));
      const res = await Promise.all([
        ...updates.map(([l, v]) => ctx.api.from('cot_lineas').update(v).eq('id', l.id)),
        nuevas.length ? ctx.api.from('cot_lineas').insert(nuevas.map((n, k) => ({ ...n, grupo_id: g.id, cotizacion_id: c.id, empresa_id: ctx.empresa.id, orden: max + k + 1 }))) : null,
      ].filter(Boolean));
      const err = res.find((r) => r.error);
      if (err) throw new Error(err.error.message);
      avisar(`Pegadas ${updates.length + nuevas.length} filas.`);
    } catch (e) { avisar(e.message, 'error'); }
    ctx.refrescar();
  };

  // Costos del vehículo: se ven aunque la cotización esté bloqueada y no salen en el PDF
  const panelCostos = (g) => {
    const items = gastosDe.get(g.id) ?? [];
    if (!items.length) return null;
    const traidos = yaTraidos(lineas);
    const { fuera, manual, extra } = costoFuera(delGrupo(g), items, traidos);
    return el('div', { class: 'cot-costos' },
      el('div', { class: 'cot-costos-cab' }, el('strong', {}, 'Costos de este vehículo'), el('span', { class: 'texto-chico texto-suave' }, 'Internos, en neto. No salen en el PDF.'), el('strong', { class: 'cot-costos-suma' }, dinero(sumaCostos(items)))),
      [...items].sort((a, b) => (a.fecha ?? '9').localeCompare(b.fecha ?? '9')).map((x) => {
        const k = x.costos[0]; const esRegistro = !String(k.registro_id).startsWith('insumos:');
        return el('div', { class: 'cot-costos-fila' },
          el('span', { class: 'texto-chico texto-suave' }, x.fecha ? fechaLarga(x.fecha) : ''),
          esRegistro ? el('a', { href: ctx.ruta('costos.registro', { id: k.registro_id }) }, k.desc) : el('span', {}, k.desc),
          traidos.has(k.registro_id) ? el('span', { class: 'chip chip-na' }, 'En las líneas') : el('span'),
          el('span', { class: 'cot-costos-monto' }, dinero(k.monto)));
      }),
      manual && fuera.length ? el('p', { class: 'texto-chico texto-suave' }, `Las líneas ya tienen ${dinero(manual)} en costos escritos a mano, que pueden ser estos mismos gastos. Para no contar doble, el margen usa el mayor de los dos${extra ? ` (suma ${dinero(extra)})` : ' (no suma nada)'}.`) : null,
      !g.orden_id || !ordenDe.get(g.orden_id) ? el('p', { class: 'texto-chico texto-suave' }, 'Sin orden ligada: son los gastos con esta patente que no pertenecen a otra visita.') : null);
  };

  // ---- Grupos
  const tarjetaGrupo = (g, n) => {
    const campoG = (id, etiqueta, opciones) => {
      const ctl = opciones
        ? el('select', { class: 'campo', disabled: !editable, 'aria-label': etiqueta }, opciones.map(([k, t]) => el('option', { value: k, selected: String(g[id] ?? '') === k }, t)))
        : el('input', { class: 'campo', value: id === 'patente' ? verPatente(g.patente) : g[id] ?? '', placeholder: etiqueta, disabled: !editable, 'aria-label': etiqueta, type: id === 'anio' ? 'number' : 'text' });
      ctl.addEventListener('change', async () => {
        let v = ctl.value.trim();
        if (id === 'patente') v = normalizarPatente(v);
        else if (id === 'anio') v = v ? Number(v) : null;
        else if (v === '') v = null;
        const { error } = await ctx.api.from('cot_grupos').update({ [id]: v }).eq('id', g.id);
        if (error) { avisar(error.message, 'error'); return; }
        g[id] = v;
        if (id === 'patente') ctl.value = verPatente(v);
      });
      return ctl;
    };
    const del = delGrupo(g);
    caja[`g-${g.id}`] = el('strong', {}, '');
    caja[`m-${g.id}`] = el('span', { class: 'texto-suave texto-chico' }, '');
    const hoja = el('div', { class: 'cot-hoja' }, del.length ? del.map((l) => filaLinea(g, l)) : el('p', { class: 'texto-suave' }, 'Sin líneas.'));
    hoja.addEventListener('keydown', navegar(g, hoja));
    hoja.addEventListener('paste', pegar(g));
    // Soltar en el vehículo (fuera de una fila, o si no tiene líneas): al final de sus líneas
    hoja.addEventListener('dragover', (ev) => { if (arrastre) { ev.preventDefault(); hoja.classList.add('cot-soltar-hoja'); } });
    hoja.addEventListener('dragleave', (ev) => { if (!hoja.contains(ev.relatedTarget)) hoja.classList.remove('cot-soltar-hoja'); });
    hoja.addEventListener('drop', (ev) => { ev.preventDefault(); hoja.classList.remove('cot-soltar-hoja'); if (arrastre) mover(arrastre.g, arrastre.l, null, true, g); });
    return el('div', { class: 'ficha doc-grupo cot-grupo' },
      el('div', { class: 'cot-grupo-cab' },
        el('strong', {}, `${n}.`),
        campoG('titulo', conTaller ? 'Vehículo (marca y modelo)' : 'Título del grupo'),
        conTaller ? campoG('patente', 'Patente') : null,
        conTaller ? campoG('anio', 'Año') : null,
        conTaller ? campoG('talla', 'Talla', [['', 'Talla'], ...TALLAS.map((t) => [t, t])]) : null,
        editable && grupos.length > 1 ? el('button', { type: 'button', class: 'boton-icono', title: 'Quitar grupo', 'aria-label': 'Quitar grupo', onclick: async () => {
          const { error } = await ctx.api.from('cot_grupos').delete().eq('id', g.id);
          if (error) avisar(error.message, 'error'); else ctx.refrescar();
        } }, icono('basura', { tam: 16 })) : null),
      g.orden_id ? (ordenDe.get(g.orden_id)
        ? barraAvance(avance(ordenDe.get(g.orden_id)), el('a', { href: ctx.ruta('taller.orden', { id: g.orden_id }) }, `Orden N° ${ordenDe.get(g.orden_id).numero} · ${estadoOrden[ordenDe.get(g.orden_id).estado]} · ${avance(ordenDe.get(g.orden_id))}%`),
          (() => { const r = resumenTareas(ordenDe.get(g.orden_id)); return r.total ? el('span', { class: 'texto-chico' }, ` · ${r.listas.length} de ${r.total} trabajos listos (en verde)`) : null; })())
        : el('p', { class: 'texto-chico' }, icono('check', { tam: 14 }), ' Ligado a una ', el('a', { href: ctx.ruta('taller.orden', { id: g.orden_id }) }, 'orden de trabajo'))) : null,
      g.orden_id ? avisoOrden(g) : null,
      hijaDe.get(g.id) ? el('p', { class: 'texto-chico cot-hija' }, 'Pasó a la ', el('a', { href: ctx.ruta('cotizaciones.editor', { id: hijaDe.get(g.id).id }) }, el('strong', {}, `N° ${numeroTexto(hijaDe.get(g.id).numero)}`)), ' ',
        el('span', { class: `chip ${CHIP_ESTADO[hijaDe.get(g.id).estado]}` }, nombreEstado[hijaDe.get(g.id).estado]), ' ', conOC && ['enviada', 'aceptada'].includes(hijaDe.get(g.id).estado) ? chipEtapa(hijaDe.get(g.id)) : null)
        : hijaDe.size ? el('p', { class: 'texto-chico texto-suave' }, 'Aún sin cotización propia.') : null,
      el('div', { class: 'cot-fila cot-fila-cab' }, el('span', {}, 'Descripción'), el('span', {}, 'Cant.'), el('span', {}, 'Precio'), el('span', {}, 'Desc. %'), el('span', {}, 'Total'), el('span', {}, 'Costo'), el('span')),
      hoja,
      panelCostos(g),
      el('div', { class: 'listado-cabecera' },
        editable ? el('div', { class: 'listado-acciones' },
          boton('Línea', { icono: 'mas', onclick: () => agregarLinea(g, 'item') }),
          boton('Sección', { icono: 'mas', onclick: () => agregarLinea(g, 'seccion') }),
          packs ? boton('Pack', { icono: 'caja', title: 'Agrega un pack del catálogo con el precio de este vehículo y su descuento', onclick: async () => {
            await Promise.all(pendientes);
            const { agregarPack } = await import('../pack.js?v=49f505ca');
            agregarPack({ ctx, c, g, packs, lineasDelGrupo: () => delGrupo(g), alTerminar: () => ctx.refrescar() });
          } }) : null,
          g.orden_id && ordenDe.get(g.orden_id) ? boton('Costos de la orden', { icono: 'dinero', title: 'Trae el trabajo de terceros, lo comprado con la patente y los insumos de la orden como ítems con costo', onclick: (ev) => traerCostos(g, ev.currentTarget) }) : null) : el('span'),
        el('span', {}, 'Subtotal ', caja[`g-${g.id}`], caja[`m-${g.id}`])));
  };

  // ---- Acciones según estado
  const acciones = [boton('Ver PDF', { icono: 'ojo', onclick: (ev) => verPdf(ctx, c, ev.currentTarget) }),
    boton('Descargar PDF', { icono: 'descargar', onclick: (ev) => descargarPdf(ctx, c, ev.currentTarget) })];
  // Como el OS (2026-10-22): siempre queda claro que se está editando esta cotización, y se puede empezar una nueva
  if (ctx.puede('cotizaciones', 'crear')) acciones.push(boton('Nueva cotización', { icono: 'mas', onclick: async () => { const { nueva } = await import('./lista.js?v=49f505ca'); nueva(ctx); } }));
  const puedeEditar = ctx.puede('cotizaciones', 'editar') && !c.madre_id;
  if (puedeEditar && c.estado === 'borrador') acciones.push(boton('Marcar enviada', { icono: 'check', tipo: 'primario', onclick: () => abrirFormulario({
    titulo: `Enviar cotización N° ${numeroTexto(c.numero)}`, mensaje: 'Queda bloqueada para cambios. Si hay que corregirla, se reabre.', campos: [], textoGuardar: 'Marcar enviada',
    alGuardar: async () => { if (!lineas.some((l) => l.tipo === 'item' && totalLinea(l))) throw new Error('La cotización no tiene líneas con valor.'); if (!(await guardarCot({ estado: 'enviada', enviada_at: new Date().toISOString() }, 'Cotización enviada.'))) throw new Error('No se pudo.'); ctx.refrescar(); },
  }) }));
  if (puedeEditar && c.estado === 'enviada') {
    acciones.push(boton('Aceptada', { icono: 'check', tipo: 'primario', onclick: async () => { if (await guardarCot({ estado: 'aceptada', respondida_at: new Date().toISOString() }, 'Cotización aceptada.')) ctx.refrescar(); } }));
    // Rechazada pide el motivo (Cotizaciones 018): la base no deja rechazar sin él
    acciones.push(boton('Rechazada', { icono: 'cerrar', onclick: () => darPorPerdida(ctx, c, () => ctx.refrescar(), { titulo: `Rechazada: N° ${numeroTexto(c.numero)}` }) }));
  }
  // Clientes sin Seguimiento (no son "siempre por cotizar"): la factura se emite desde aquí (2026-12-07, pedido de Enzo)
  if (puedeEditar && !conOC && conTaller && c.empresa_id === ctx.empresa.id && ctx.puede('cotizaciones', 'crear') && ['enviada', 'aceptada'].includes(c.estado) && !c.factura_numero) {
    acciones.push(boton('Emitir factura', { icono: 'documento', tipo: 'primario', onclick: () => formEmitir(ctx, { cotizacion: c, clientes: (clientes.data ?? []).filter((t) => t.id === c.tercero_id), alGuardar: () => ctx.refrescar() }) }));
  }
  if (puedeEditar && c.estado === 'aceptada' && conTaller && ctx.puede('taller', 'crear')) acciones.push(boton('Pasar a orden de trabajo', { icono: 'llave', tipo: 'primario', onclick: (ev) => pasarAOrden(ctx, c, ev.currentTarget) }));
  if (puedeEditar && c.estado !== 'borrador') acciones.push(boton('Reabrir', { icono: 'editar', onclick: async () => { if (await guardarCot({ estado: 'borrador', respondida_at: null }, 'Cotización reabierta.')) ctx.refrescar(); } }));
  if (ctx.puede('cotizaciones', 'crear')) acciones.push(boton('Duplicar', { icono: 'copiar', onclick: (ev) => duplicar(ctx, c, ev.currentTarget) }));
  if (ctx.puede('cotizaciones', 'crear') && grupos.length > 1 && !c.madre_id) acciones.push(boton('Dividir por vehículo', { onclick: () => dividir(ctx, c, hijaDe) }));
  if (ctx.puede('cotizaciones', 'eliminar') && !c.madre_id) acciones.push(boton('Eliminar', { icono: 'basura', onclick: () => abrirFormulario({
    titulo: 'Eliminar cotización', mensaje: 'Deja de aparecer en el listado (no se borra; el número no se reutiliza).', campos: [], textoGuardar: 'Eliminar',
    alGuardar: async () => { if (!(await guardarCot({ deleted_at: new Date().toISOString() }))) throw new Error('No se pudo.'); location.hash = ctx.ruta('cotizaciones.lista'); },
  }) }));

  const filaTot = (k, etiqueta, fuerte = false) => { caja[k] = el(fuerte ? 'strong' : 'span'); return el('div', {}, el(fuerte ? 'strong' : 'span', {}, etiqueta), caja[k]); };
  const resumen = el('div', { class: 'cobro-resumen' },
    filaTot('sub', 'Subtotal'), filaTot('desc', 'Descuento adicional'), filaTot('neto', 'Neto'),
    (caja.filaIva = filaTot('iva', 'IVA 19 %')), el('div', { class: 'cobro-saldo' }, el('strong', {}, 'Total'), (caja.total = el('strong'))),
    el('div', { class: 'texto-suave texto-chico' }, el('span', {}, 'Costo interno'), (caja.costo = el('span'))),
    (caja.filaFuera = el('div', { class: 'texto-suave texto-chico', hidden: true }, el('span', {}, 'Incluye Costos y gastos'), (caja.costoFuera = el('span')))),
    el('div', { class: 'texto-suave texto-chico' }, el('span', {}, 'Margen'), (caja.margen = el('span'))),
    (caja.margenNota = el('p', { class: 'texto-chico cot-margen-nota', hidden: true })));

  // De qué cotización nace (copiada o dividida), con enlace
  const origen = c.origen_id ? (await ctx.api.from('cot_cotizaciones').select('id, numero').eq('id', c.origen_id).maybeSingle()).data : null;
  const delCierre = ctx.puede('cierres', 'ver') ? (await ctx.api.from('cie_cierres').select('id, mes').eq('cotizacion_id', c.id).maybeSingle()).data : null;
  // Madre e hijas (Cotizaciones 009): la del mes junta las cotizaciones de cada vehículo
  const [madre, hijasMes] = await Promise.all([
    c.madre_id ? ctx.api.from('cot_cotizaciones').select('id, numero, notas').eq('id', c.madre_id).maybeSingle().then((r) => r.data) : null,
    ctx.api.from('cot_cotizaciones').select('id, numero, estado, cot_grupos(patente, titulo)').eq('madre_id', c.id).is('deleted_at', null).order('numero').then((r) => r.data ?? []),
  ]);
  // La del mes: descargar todo junto (2026-12-01)
  if (hijasMes.length) acciones.splice(2, 0, boton('Descargar con sus cotizaciones (ZIP)', { icono: 'descargar', onclick: (ev) => descargarConHijas(ctx, c, hijasMes, ev.currentTarget) }));
  // Abonos y cobro de la venta sin orden de trabajo (Cotizaciones 013): con orden, se cobra en la orden
  const sinOrden = !grupos.some((g) => g.orden_id);
  const pagos = ['enviada', 'aceptada'].includes(c.estado) && sinOrden && !c.madre_id && !hijasMes.length ? await cargarPagos(ctx, c.id).catch(() => null) : null;
  const enlaceCot = (q, texto) => el('a', { href: ctx.ruta('cotizaciones.editor', { id: q.id }) }, texto ?? `N° ${numeroTexto(q.numero)}`);
  const vista = el('section', { class: 'listado' },
    volver, datalist,
    el('header', { class: 'listado-cabecera' },
      el('div', {}, el('h1', {}, `Cotización N° ${numeroTexto(c.numero)}`),
        el('p', { class: 'texto-suave' }, [c.cliente_nombre, fechaLarga(c.fecha)].filter(Boolean).join(' · '),
          origen ? el('span', {}, ' · nace de la ', el('a', { href: ctx.ruta('cotizaciones.editor', { id: origen.id }) }, `N° ${numeroTexto(origen.numero)}`)) : null,
          delCierre ? el('span', {}, ' · ', el('a', { href: ctx.ruta('cierres.cierre', { id: delCierre.id }) }, `cierre de ${mesTexto(delCierre.mes)}`)) : null)),
      el('div', { class: 'listado-acciones' }, el('span', { class: `chip ${CHIP_ESTADO[c.estado]}` }, nombreEstado[c.estado]), acciones)),
    madre ? el('p', { class: 'aviso-bandeja' }, icono('alerta', { tam: 16 }), 'Es parte de la ', enlaceCot(madre, el('strong', {}, `N° ${numeroTexto(madre.numero)}`)),
      madre.notas ? ` (${madre.notas})` : '', ': se cambia, factura y cobra allá.')
    : c.estado !== 'borrador' ? el('p', { class: 'aviso-bandeja' }, icono('alerta', { tam: 16 }), `${nombreEstado[c.estado]}: bloqueada para cambios. Para corregirla, reábrela.`)
      : el('p', { class: 'aviso-bandeja cot-editando' }, icono('editar', { tam: 16 }), el('strong', {}, `Editando N° ${numeroTexto(c.numero)}`), ' · los cambios se guardan en esta cotización al escribir. Para otra, usa "Nueva cotización".'),
    // Seguimiento: en una cotización enviada, su OC, factura y cobro; en la del mes (dividida), cómo van sus vehículos
    hijasMes.length ? el('div', { class: 'ficha doc-grupo' }, el('h2', {}, 'Cotizaciones de cada vehículo'),
      el('p', { class: 'texto-suave texto-chico' }, 'Están dentro de esta: la OC, la factura y el cobro se registran aquí, y al cobrarla quedan cobradas sus órdenes.'),
      el('div', { class: 'resumen-chips' }, hijasMes.map((h) => el('span', { class: 'chip chip-na' }, enlaceCot(h),
        ` · ${h.cot_grupos.map((g) => verPatente(g.patente) || g.titulo).filter(Boolean).join(', ') || 'sin vehículo'}`)))) : null,
    // La cotización del mes (con hijas) siempre lleva su seguimiento: ahí se emite la factura del cierre
    (!conOC && !hijasMes.length) || madre ? (pagos && !madre ? seccionCobro(ctx, c, { total: totales(c, grupos, lineas).total, pagos, conFactura: !!c.factura_numero, alCambiar: () => ctx.refrescar() }) : null)
      : hijaDe.size ? resumenHijas(grupos, hijaDe)
      : ['enviada', 'aceptada'].includes(c.estado) ? pasosSeguimiento(ctx, c, totales(c, grupos, lineas).total, { pagos })
      : c.estado === 'borrador' ? el('p', { class: 'aviso-bandeja' }, icono('documento', { tam: 16 }),
        ' Factura: cuando la envíes al cliente (botón Enviar), aquí aparecen la OC, "Emitir factura" y el cobro.') : null,
    el('div', { class: 'plan-editor' },
      el('div', { class: 'ficha doc-grupo' },
        el('h2', {}, 'Cliente'),
        el('div', { class: 'form-fila' }, el('label', {}, 'Cliente del maestro'), selCliente),
        campoCot('cliente_nombre', 'Empresa o nombre'),
        el('div', { class: 'rejilla-campos' }, campoCot('cliente_rut', 'RUT'), campoCot('cliente_giro', 'Giro')),
        el('div', { class: 'rejilla-campos' }, campoCot('cliente_contacto', 'Persona de contacto'), campoCot('cliente_telefono', 'Teléfono')),
        campoCot('cliente_correo', 'Correo')),
      el('div', { class: 'ficha doc-grupo' },
        el('h2', {}, 'Datos'),
        el('div', { class: 'rejilla-campos' }, campoCot('fecha', 'Fecha', { tipo: 'date' }), campoCot('fecha_hasta', 'Hasta (si es un período)', { tipo: 'date' })),
        el('div', { class: 'rejilla-campos' }, campoValidez(), campoCot('desc_adic_pct', 'Descuento adicional %', { tipo: 'number' })),
        campoCot('con_iva', 'Con IVA (19 %)', { tipo: 'checkbox' }),
        campoCot('mostrar_valores', 'Mostrar el valor de cada ítem en el PDF', { tipo: 'checkbox' }),
        campoAgrupar(),
        campoCot('notas', 'Notas internas (no salen en el PDF)', { tipo: 'textarea' }),
        resumen)),
    avanceTotal != null ? el('div', { class: 'ficha doc-grupo' }, el('strong', {}, 'Avance en el taller'), barraAvance(avanceTotal, `${avanceTotal}% · ${ligadas.length} orden(es) de trabajo · los ítems hechos quedan en verde`)) : null,
    grupos.map((g, i) => tarjetaGrupo(g, i + 1)),
    editable ? boton(conTaller ? 'Agregar vehículo' : 'Agregar grupo', { icono: 'mas', onclick: async () => {
      const { error } = await ctx.api.from('cot_grupos').insert({ cotizacion_id: c.id, empresa_id: ctx.empresa.id, orden: Math.max(0, ...grupos.map((g) => g.orden)) + 1 });
      if (error) avisar(error.message, 'error'); else ctx.refrescar();
    } }) : null,
    // Traer los autos que el cliente tuvo en el taller en un mes (como "Traer de Cierre GM" del OS)
    editable && conTaller && c.tercero_id ? boton('Autos por cotizar', { icono: 'llave', title: 'Autos del cliente con servicio "Pendiente de cotización" que aún no están en una cotización', onclick: async () => { const { traerPorCotizar } = await import('../traer-mes.js?v=49f505ca'); traerPorCotizar(ctx, c, grupos); } }) : null,
    editable && conTaller && c.tercero_id ? boton('Traer autos del mes', { icono: 'llave', onclick: async () => { const { traerMes } = await import('../traer-mes.js?v=49f505ca'); traerMes(ctx, c, grupos); } }) : null,
    catalogo.tieneLista ? el('p', { class: 'texto-suave texto-chico' }, 'Este cliente tiene lista de precios: al escribir un servicio se usa su precio especial.') : null,
    editable ? el('p', { class: 'texto-suave texto-chico' }, 'Planilla: Enter baja de fila (en la última crea una línea), Mayús+Enter sube, flechas para moverse; se puede pegar un rango copiado de Excel (Descripción, Cant., Precio, Desc. %) y arrastrar filas o secciones desde el asa (también a otro vehículo).') : null,
  );
  pintarTotales();
  if (foco) {
    const f = foco; foco = null;
    let intentos = 0;
    const enfocar = () => { const x = document.querySelector(`[data-linea="${f.linea}"] [data-col="${f.col}"]`); if (x) x.focus(); else if (intentos++ < 20) setTimeout(enfocar, 25); };
    setTimeout(enfocar, 0);
  }
  return vista;
}

// Resumen de la cotización del mes ya dividida: cuántos vehículos pasaron a su cotización y en qué etapa van
function resumenHijas(grupos, hijaDe) {
  const hs = [...new Set(hijaDe.values())];
  const vivas = hs.filter((h) => ['enviada', 'aceptada'].includes(h.estado));
  const cuenta = (k) => vivas.filter((h) => etapa(h) === k).length;
  return el('div', { class: 'ficha doc-grupo' },
    el('h2', {}, 'Seguimiento por vehículo'),
    el('div', { class: 'resumen-chips' },
      el('span', { class: 'chip chip-pend' }, `${hijaDe.size} de ${grupos.length} vehículos con cotización propia`),
      hs.length - vivas.length ? el('span', { class: 'chip chip-na' }, `${hs.length - vivas.length} en borrador o rechazadas`) : null,
      el('span', { class: 'chip chip-prox' }, `${cuenta('sin_oc')} sin OC`),
      el('span', { class: 'chip chip-prox' }, `${cuenta('oc')} con OC sin facturar`),
      el('span', { class: 'chip chip-venc' }, `${cuenta('facturada')} facturadas por cobrar`),
      el('span', { class: 'chip chip-ok' }, `${cuenta('cobrada')} cobradas`)),
    el('p', { class: 'texto-suave texto-chico' }, 'La OC, la factura y el cobro se registran en la cotización de cada vehículo. Todas las facturas están en Cotizaciones → Facturas.'));
}

