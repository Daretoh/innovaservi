// Cuenta corriente: cotizaciones aceptadas del cliente, abonos con saldo corriente, OC y factura,
// cerrar o reabrir, estado de cuenta en PDF, texto para el correo e historial. Resumen (2026-12-09, pedido de Enzo): por
// cotización, abonos, saldo y qué trabajos están listos o pendientes en su orden del taller.
// Ruta: #/cierres.cuenta?id=<id>
import { el } from '../../../core/ui/dom.js?v=53b87a42';
import { icono } from '../../../core/ui/iconos.js?v=53b87a42';
import { boton } from '../../../core/ui/tabla.js?v=53b87a42';
import { abrirFormulario } from '../../../core/ui/modal.js?v=53b87a42';
import { avisar } from '../../../core/ui/aviso.js?v=53b87a42';
import { subirArchivo, urlFirmada } from '../../../core/adjuntos.js?v=53b87a42';
import { dinero, fechaLarga, hoyISO } from '../../../core/ui/formato.js?v=53b87a42';
import { nombreTercero, MEDIOS, nombreMedio, ARCHIVOS, verPatente, numeroTexto, totalesCuenta, estadoCuenta, totalCotizacion, verHistorial, archivoSeguro } from '../datos.js?v=53b87a42';
import { SELECT_CUENTA } from './cuentas.js?v=53b87a42';
import { resumenTareas, marcarTarea } from '../../taller/tareas-avance.js?v=53b87a42';
import { mover, textoAvance, puedeVolver } from '../../taller/acciones.js?v=53b87a42';

const ESTADOS_ORDEN = ['agendado', 'espera', 'proceso', 'terminado', 'entregado'];
const ESTADO_ORDEN = { agendado: 'Agendado', espera: 'En espera', proceso: 'En proceso', terminado: 'Terminado', entregado: 'Entregado', anulada: 'Anulada' };

export default async function vista(ctx) {
  cargarCssResumen();
  const volver = el('a', { class: 'volver', href: ctx.ruta('cierres.cuentas') }, icono('volver', { tam: 16 }), 'Cuentas corrientes');
  const { data: k, error } = await ctx.api.from('cie_cuentas').select(SELECT_CUENTA).eq('id', ctx.params.id).maybeSingle();
  if (error) throw error;
  if (!k) return el('section', { class: 'listado' }, volver, el('h1', {}, 'Cuenta no encontrada'));
  const items = [...k.cie_cuenta_cotizaciones].sort((a, b) => (a.cot_cotizaciones?.numero ?? 0) - (b.cot_cotizaciones?.numero ?? 0));
  const abonos = [...k.cie_abonos].sort((a, b) => (a.fecha ?? '9999').localeCompare(b.fecha ?? '9999') || (a.created_at ?? '').localeCompare(b.created_at ?? ''));
  const fechaAbono = (a) => (a.fecha ? fechaLarga(a.fecha) : 'Sin fecha');
  const vivos = abonos.filter((a) => !a.deleted_at);
  const t = totalesCuenta(items, abonos);
  const [estadoTxt, estadoChip] = estadoCuenta(k, t);
  const abierta = k.estado === 'abierta';
  const editar = ctx.puede('cierres', 'editar') && abierta;
  const conTaller = ctx.puede('taller', 'ver');

  // Estado de las órdenes ligadas a las cotizaciones (avance del trabajo)
  const ordenIds = items.flatMap((i) => (i.cot_cotizaciones?.cot_grupos ?? []).map((g) => g.orden_id)).filter(Boolean);
  const ordenes = conTaller && ordenIds.length
    ? new Map(((await ctx.api.from('tal_ordenes').select('*').in('id', ordenIds)).data ?? []).map((o) => [o.id, o])) : new Map();
  // Secciones de la cotización para agrupar los trabajos de cada orden (Pintura, PPF, Varios…)
  if (ordenes.size) {
    const grupos = items.flatMap((i) => i.cot_cotizaciones?.cot_grupos ?? []).filter((g) => g.orden_id && ordenes.has(g.orden_id));
    const { data: lineas } = await ctx.api.from('cot_lineas').select('grupo_id, tipo, descripcion, orden').in('grupo_id', grupos.map((g) => g.id));
    for (const g of grupos) {
      const o = ordenes.get(g.orden_id);
      o._lineas = [...(o._lineas ?? []), ...(lineas ?? []).filter((l) => l.grupo_id === g.id).sort((a, b) => a.orden - b.orden)];
    }
  }

  const subir = async (archivo, registroId) => (archivo?.size ? (await subirArchivo(ctx.api, { empresaId: k.empresa_id, modulo: 'cierres', archivo, tabla: 'cie_cuentas', registroId, tipos: ARCHIVOS })).ruta : null);
  const verArchivo = (ruta, texto) => (ruta ? boton(texto, { icono: 'ojo', onclick: async () => { try { window.open(await urlFirmada(ctx.api, ruta, 300), '_blank', 'noopener'); } catch (e) { avisar(e.message, 'error'); } } }) : null);

  // ---- Cotizaciones
  const agregarCot = async () => {
    const [{ data: cots }, { data: tomadas }] = await Promise.all([
      ctx.api.from('cot_cotizaciones').select('id, numero, fecha, con_iva, desc_adic_pct, cot_grupos(titulo, patente), cot_lineas(tipo, cantidad, precio, desc_pct)')
        .eq('empresa_id', k.empresa_id).eq('tercero_id', k.tercero_id).eq('estado', 'aceptada').is('deleted_at', null).order('numero', { ascending: false }),
      ctx.api.from('cie_cuenta_cotizaciones').select('cotizacion_id').eq('empresa_id', k.empresa_id),
    ]);
    const libres = (cots ?? []).filter((c) => !(tomadas ?? []).some((x) => x.cotizacion_id === c.id));
    if (!libres.length) { avisar('No hay cotizaciones aceptadas de este cliente fuera de una cuenta.'); return; }
    abrirFormulario({
      titulo: 'Agregar cotización', mensaje: 'Solo cotizaciones aceptadas del cliente que no estén en otra cuenta.',
      campos: [{ id: 'cot', etiqueta: 'Cotización', opciones: libres.map((c) => [c.id, `N° ${numeroTexto(c.numero)} · ${fechaLarga(c.fecha)} · ${c.cot_grupos.map((g) => g.titulo).filter(Boolean).join(', ') || 'sin detalle'} · ${dinero(totalCotizacion(c))}`]) }],
      textoGuardar: 'Agregar',
      alGuardar: async (v) => {
        const { error: e } = await ctx.api.from('cie_cuenta_cotizaciones').insert({ cuenta_id: k.id, empresa_id: k.empresa_id, cotizacion_id: v.cot });
        if (e) throw new Error(e.message);
        avisar('Cotización agregada.'); ctx.refrescar();
      },
    });
  };
  const filaCot = (i) => {
    const c = i.cot_cotizaciones;
    const x = t.porCot.get(i.cotizacion_id);
    const grupos = c?.cot_grupos ?? [];
    const avances = grupos.map((g) => g.orden_id && ordenes.get(g.orden_id)).filter(Boolean);
    // Plegable (2026-12-09): la flecha (o tocar la fila) abre debajo el avance de su orden: lo listo y lo pendiente
    const detalle = avances.length ? el('tr', { class: 'cie-res-detalle', hidden: true }, el('td', { colspan: 8 }, avanceOrdenes(ctx, avances.map((o) => ({ o, r: resumenTareas(o) })), { editable: ctx.puede('taller', 'editar') }))) : null;
    const plegar = (fila) => { const abrir = detalle.hidden; detalle.hidden = !abrir; fila.classList.toggle('abierta', abrir); fila.querySelector('.cie-res-flecha')?.setAttribute('aria-expanded', String(abrir)); };
    return [el('tr', { class: avances.length ? 'cie-res-fila' : '', title: avances.length ? 'Ver el avance: lo hecho y lo pendiente' : null,
      onclick: (ev) => { if (!detalle || ev.target.closest('a, button:not(.cie-res-flecha), input')) return; plegar(ev.currentTarget); } },
      el('td', { class: 'cie-col-flecha' }, avances.length ? el('button', { type: 'button', class: 'boton-icono cie-res-flecha', 'aria-label': 'Ver el avance', 'aria-expanded': 'false' }, icono('abajo', { tam: 16 })) : null),
      el('td', {}, c ? (ctx.puede('cotizaciones', 'ver') ? el('a', { href: ctx.ruta('cotizaciones.editor', { id: c.id }) }, el('strong', {}, `N° ${numeroTexto(c.numero)}`)) : el('strong', {}, `N° ${numeroTexto(c.numero)}`)) : '—',
        el('div', { class: 'texto-suave texto-chico' }, c ? fechaLarga(c.fecha) : '')),
      el('td', {}, grupos.map((g) => [g.titulo, verPatente(g.patente)].filter(Boolean).join(' ')).join(', ') || '—',
        i.nota ? el('div', { class: 'texto-suave texto-chico' }, i.nota) : null),
      el('td', {}, avances.length ? avances.map((o) => el('a', { class: 'chip chip-prox', 'data-orden-chip': o.id, href: ctx.ruta('taller.orden', { id: o.id }) }, `N° ${o.numero} · ${ESTADO_ORDEN[o.estado] ?? o.estado}${resumenTareas(o).total ? ` · ${resumenTareas(o).listas.length}/${resumenTareas(o).total}` : ''}`))
        : el('span', { class: 'texto-suave texto-chico' }, 'sin orden')),
      el('td', { class: 'num' }, dinero(x.total), i.monto != null ? el('div', { class: 'texto-suave texto-chico' }, 'monto ajustado') : null),
      el('td', { class: 'num pct-bien' }, dinero(x.abonado)),
      el('td', { class: 'num' }, x.saldo <= 0 && x.total > 0 ? el('span', { class: 'chip chip-ok' }, 'Pagada') : el('strong', {}, dinero(x.saldo))),
      el('td', {}, editar ? el('div', { class: 'cot-acc' },
        el('button', { type: 'button', class: 'boton-icono', title: 'Ajustar monto o nota', 'aria-label': 'Ajustar', onclick: () => abrirFormulario({
          titulo: `Cotización N° ${numeroTexto(c?.numero)}`,
          campos: [{ id: 'monto', etiqueta: 'Monto en la cuenta ($, vacío = total de la cotización)', tipo: 'number', valor: i.monto ?? '' }, { id: 'nota', etiqueta: 'Nota', valor: i.nota ?? '' }],
          alGuardar: async (v) => {
            const { error: e } = await ctx.api.from('cie_cuenta_cotizaciones').update({ monto: v.monto === '' ? null : Math.max(0, Math.round(Number(v.monto))), nota: v.nota.trim() || null }).eq('id', i.id);
            if (e) throw new Error(e.message);
            ctx.refrescar();
          },
        }) }, icono('editar', { tam: 16 })),
        el('button', { type: 'button', class: 'boton-icono', title: 'Quitar de la cuenta', 'aria-label': 'Quitar de la cuenta', onclick: () => abrirFormulario({
          titulo: 'Quitar cotización', mensaje: 'La cotización no se borra; solo sale de esta cuenta. Sus abonos quedan como generales.', campos: [], textoGuardar: 'Quitar',
          alGuardar: async () => {
            for (const a of vivos.filter((a) => a.cotizacion_id === i.cotizacion_id)) await ctx.api.from('cie_abonos').update({ cotizacion_id: null }).eq('id', a.id);
            const { error: e } = await ctx.api.from('cie_cuenta_cotizaciones').delete().eq('id', i.id);
            if (e) throw new Error(e.message);
            ctx.refrescar();
          },
        }) }, icono('basura', { tam: 16 }))) : null)), detalle];
  };

  // ---- Abonos
  const opcionesCot = [['', 'General (sin asignar)'], ...items.map((i) => [i.cotizacion_id, `N° ${numeroTexto(i.cot_cotizaciones?.numero)}`])];
  const abonar = () => abrirFormulario({
    titulo: 'Registrar abono',
    campos: [
      { id: 'fecha', etiqueta: 'Fecha', tipo: 'date', requerido: true, valor: hoyISO() },
      { id: 'monto', etiqueta: 'Monto ($)', tipo: 'number', requerido: true },
      { id: 'cot', etiqueta: 'Asignar a', opciones: opcionesCot, valor: '' },
      { id: 'medio', etiqueta: 'Medio', opciones: MEDIOS, valor: 'transferencia' },
      { id: 'ref', etiqueta: 'Referencia o N° de comprobante' },
      { id: 'nota', etiqueta: 'Nota' },
      { id: 'archivo', etiqueta: 'Comprobante (opcional)', tipo: 'file', accept: ARCHIVOS.join(',') },
    ],
    textoGuardar: 'Registrar',
    alGuardar: async (v) => {
      const monto = Math.round(Number(v.monto));
      if (!(monto > 0)) throw new Error('El monto debe ser mayor a cero.');
      const ruta = await subir(v.archivo, k.id);
      const { error: e } = await ctx.api.from('cie_abonos').insert({ cuenta_id: k.id, empresa_id: k.empresa_id, fecha: v.fecha, monto, medio: v.medio,
        referencia: v.ref.trim() || null, cotizacion_id: v.cot || null, nota: v.nota.trim() || null, archivo: ruta });
      if (e) throw new Error(e.message);
      avisar(`Abono de ${dinero(monto)} registrado.`); ctx.refrescar();
    },
  });
  // Sin columna de saldo por abono (2026-12-10, decisión de Enzo: confundía; el saldo de cada cotización está arriba)
  const filasAbono = vivos.map((a) => {
    const c = items.find((i) => i.cotizacion_id === a.cotizacion_id)?.cot_cotizaciones;
    return el('tr', {},
      el('td', {}, fechaAbono(a)),
      el('td', { class: 'num' }, el('strong', {}, dinero(a.monto))),
      el('td', {}, c ? `N° ${numeroTexto(c.numero)}` : 'General'),
      el('td', {}, nombreMedio[a.medio] ?? a.medio),
      el('td', {}, [a.referencia, a.nota].filter(Boolean).join(' · ')),
      el('td', {}, el('div', { class: 'cot-acc' },
        a.archivo ? el('button', { type: 'button', class: 'boton-icono', title: 'Ver comprobante', 'aria-label': 'Ver comprobante', onclick: async () => { try { window.open(await urlFirmada(ctx.api, a.archivo, 300), '_blank', 'noopener'); } catch (e) { avisar(e.message, 'error'); } } }, icono('ojo', { tam: 16 })) : null,
        editar ? el('button', { type: 'button', class: 'boton-icono', title: 'Anular abono', 'aria-label': 'Anular abono', onclick: () => abrirFormulario({
          titulo: 'Anular abono', mensaje: `${dinero(a.monto)} (${fechaAbono(a)}). Sale del saldo y del Estado de resultados; queda en el historial.`, campos: [], textoGuardar: 'Anular',
          alGuardar: async () => {
            const { error: e } = await ctx.api.from('cie_abonos').update({ deleted_at: new Date().toISOString() }).eq('id', a.id);
            if (e) throw new Error(e.message);
            ctx.refrescar();
          },
        }) }, icono('basura', { tam: 16 })) : null)));
  });

  // ---- OC, factura, cerrar
  const documento = (tipo) => abrirFormulario({
    titulo: tipo === 'oc' ? 'Orden de compra' : 'Factura',
    campos: [{ id: 'numero', etiqueta: 'N°', requerido: true, valor: k[`${tipo}_numero`] ?? '' }, { id: 'fecha', etiqueta: 'Fecha', tipo: 'date', requerido: true, valor: k[`${tipo}_fecha`] ?? hoyISO() },
      { id: 'archivo', etiqueta: 'Archivo (opcional)', tipo: 'file', accept: ARCHIVOS.join(',') }],
    alGuardar: async (v) => {
      const ruta = await subir(v.archivo, k.id);
      const { error: e } = await ctx.api.from('cie_cuentas').update({ [`${tipo}_numero`]: v.numero.trim(), [`${tipo}_fecha`]: v.fecha, ...(ruta ? { [`${tipo}_archivo`]: ruta } : {}) }).eq('id', k.id);
      if (e) throw new Error(e.message);
      ctx.refrescar();
    },
  });
  const cerrar = () => abrirFormulario({
    titulo: abierta ? 'Cerrar cuenta' : 'Reabrir cuenta',
    mensaje: abierta ? (t.saldo > 0 ? `Aún queda saldo de ${dinero(t.saldo)}. Al cerrarla sale de Por cobrar y no admite cambios.` : 'La cuenta queda archivada y no admite cambios.') : 'Vuelve a admitir abonos y cotizaciones.',
    campos: [], textoGuardar: abierta ? 'Cerrar cuenta' : 'Reabrir',
    alGuardar: async () => {
      const { error: e } = await ctx.api.from('cie_cuentas').update({ estado: abierta ? 'cerrada' : 'abierta' }).eq('id', k.id);
      if (e) throw new Error(e.message);
      ctx.refrescar();
    },
  });
  const pdf = async (b) => {
    b.disabled = true;
    try {
      const { pdfCuenta } = await import('../documentos.js?v=53b87a42');
      const doc = await pdfCuenta(ctx, k, items, abonos, t, k.terceros, ordenes, ESTADO_ORDEN);
      doc.save(`estado-de-cuenta-${archivoSeguro(k.nombre)}.pdf`);
    } catch (e) { avisar(e.message, 'error'); } finally { b.disabled = false; }
  };
  const correo = () => {
    const txt = textoCorreo(ctx, k, items, t);
    abrirFormulario({ titulo: 'Texto para el correo', mensaje: 'Revísalo, cópialo y adjunta el PDF del estado de cuenta. La app no envía el correo.',
      campos: [{ id: 'texto', etiqueta: 'Texto', tipo: 'textarea', filas: 14, valor: txt }], textoGuardar: 'Copiar',
      alGuardar: async (v) => { await navigator.clipboard.writeText(v.texto); avisar('Texto copiado.'); } });
  };

  const pct = t.total ? Math.min(100, Math.round((t.abonado / t.total) * 100)) : 0;
  const tarjeta = (titulo, valor, clase = '') => el('div', { class: `ficha doc-grupo fin-tarjeta ${clase}` }, el('span', { class: 'texto-suave texto-chico' }, titulo), el('strong', {}, valor));
  return el('section', { class: 'listado' },
    volver,
    el('header', { class: 'listado-cabecera' },
      el('div', {}, el('h1', {}, k.nombre), el('p', { class: 'texto-suave' }, nombreTercero(k.terceros))),
      el('div', { class: 'listado-acciones' }, el('span', { class: `chip ${estadoChip}` }, estadoTxt),
        boton('Resumen', { icono: 'documento', tipo: 'primario', onclick: () => verResumen(ctx, { k, items, vivos, t, ordenes }) }),
        boton('Estado de cuenta', { icono: 'descargar', onclick: (ev) => pdf(ev.currentTarget) }),
        boton('Texto para correo', { icono: 'copiar', onclick: correo }),
        boton('Historial', { icono: 'reloj', onclick: () => verHistorial(ctx, k.id, k.nombre) }),
        ctx.puede('cierres', 'editar') ? boton(abierta ? 'Cerrar cuenta' : 'Reabrir', { icono: abierta ? 'check' : 'editar', onclick: cerrar }) : null)),
    el('div', { class: 'fin-tarjetas' },
      tarjeta('Total aprobado', dinero(t.total)), tarjeta('− Abonos', dinero(t.abonado), 'fin-bien'),
      t.saldo < 0 ? tarjeta('Saldo a favor', dinero(-t.saldo), 'fin-bien') : tarjeta('Total a pagar', dinero(t.saldo), t.saldo > 0 ? 'fin-alerta' : '')),
    el('div', { class: 'cie-barra', title: `${pct}% pagado` }, el('i', { style: `width:${pct}%` })),
    el('div', { class: 'ficha doc-grupo' },
      el('div', { class: 'listado-cabecera' }, el('h2', {}, `Cotizaciones (${items.length})`), editar ? boton('Agregar cotización', { icono: 'mas', onclick: agregarCot }) : null),
      el('div', { class: 'tabla-contenedor' }, el('table', { class: 'tabla' },
        el('thead', {}, el('tr', {}, ['', 'Cotización', 'Vehículos o trabajo', 'Avance', 'Total', 'Abonado', 'Saldo', ''].map((x, n) => el('th', { class: n >= 4 && n <= 6 ? 'num' : '' }, x)))),
        el('tbody', {}, items.length ? items.flatMap(filaCot) : el('tr', {}, el('td', { colspan: 8, class: 'tabla-vacia' }, 'Sin cotizaciones.')))))),
    el('div', { class: 'ficha doc-grupo' },
      el('div', { class: 'listado-cabecera' }, el('h2', {}, `Abonos (${vivos.length})`), editar ? boton('Registrar abono', { icono: 'dinero', tipo: 'primario', onclick: abonar }) : null),
      el('div', { class: 'tabla-contenedor' }, el('table', { class: 'tabla' },
        el('thead', {}, el('tr', {}, ['Fecha', 'Monto', 'Asignado a', 'Medio', 'Referencia', ''].map((x, n) => el('th', { class: n === 1 ? 'num' : '' }, x)))),
        el('tbody', {}, filasAbono.length ? filasAbono : el('tr', {}, el('td', { colspan: 6, class: 'tabla-vacia' }, 'Sin abonos.'))))),
      t.general ? el('p', { class: 'texto-suave texto-chico' }, `${dinero(t.general)} en abonos generales (sin asignar a una cotización).`) : null),
    el('div', { class: 'ficha doc-grupo' },
      el('h2', {}, 'Orden de compra y factura'),
      el('div', { class: 'doc-fila' }, el('div', { class: 'doc-nombre' }, el('strong', {}, 'Orden de compra'),
        el('span', { class: 'texto-suave texto-chico' }, k.oc_numero ? `N° ${k.oc_numero} · ${fechaLarga(k.oc_fecha)}` : 'Sin registrar')),
        verArchivo(k.oc_archivo, 'Ver'), editar ? boton(k.oc_numero ? 'Cambiar' : 'Registrar', { onclick: () => documento('oc') }) : null),
      el('div', { class: 'doc-fila' }, el('div', { class: 'doc-nombre' }, el('strong', {}, 'Factura'),
        el('span', { class: 'texto-suave texto-chico' }, k.factura_numero ? `N° ${k.factura_numero} · ${fechaLarga(k.factura_fecha)}` : 'Sin registrar')),
        verArchivo(k.factura_archivo, 'Ver'), editar ? boton(k.factura_numero ? 'Cambiar' : 'Registrar', { onclick: () => documento('factura') }) : null)),
    el('p', { class: 'texto-suave texto-chico' }, 'Los abonos suman al Estado de resultados en su fecha (neto). Las órdenes de estas cotizaciones no se cobran solas en Taller.'));
}

function textoCorreo(ctx, k, items, t) {
  const L = [`Estimado/a ${nombreTercero(k.terceros)}:`, '', 'Le compartimos el estado de cuenta de los trabajos aprobados:', ''];
  for (const i of items) {
    const c = i.cot_cotizaciones, x = t.porCot.get(i.cotizacion_id);
    const det = (c?.cot_grupos ?? []).map((g) => [g.titulo, verPatente(g.patente)].filter(Boolean).join(' ')).join(', ');
    L.push(`- Cotización N° ${numeroTexto(c?.numero)}${det ? ` (${det})` : ''}: total ${dinero(x.total)}, abonado ${dinero(x.abonado)}, saldo ${dinero(x.saldo)}`);
  }
  L.push('', `Total aprobado: ${dinero(t.total)}`, `Abonos: -${dinero(t.abonado)}`, t.saldo < 0 ? `Saldo a favor: ${dinero(-t.saldo)}` : `Total a pagar: ${dinero(t.saldo)}`, '',
    'Adjuntamos el estado de cuenta en PDF.', '', 'Saludos,', ctx.usuario?.nombre || ctx.empresa.nombre_fantasia || ctx.empresa.razon_social);
  return L.join('\n');
}

// Avance de las órdenes de una cotización: barra y tabla de trabajos (pendientes primero) con Listo o Pendiente.
// Lo usan la tabla de la cuenta (plegable por vehículo) y el Resumen. Con editable (plegable de la cuenta, quien edita el
// taller) cada trabajo tiene su casilla y la orden sus botones Volver y Avanzar, como en la orden (2026-12-09).
function avanceOrdenes(ctx, ords, { editable = false } = {}) {
  const pct = (r) => (r.total ? Math.round((r.listas.length / r.total) * 100) : 0);
  if (!ords.length) return el('p', { class: 'texto-suave texto-chico' }, 'Sin orden de trabajo: no hay avance que mostrar.');
  return ords.map(({ o, r }) => el('div', { class: 'cie-res-orden' },
    el('div', { class: 'cie-res-orden-cab' },
      el('a', { href: ctx.ruta('taller.orden', { id: o.id }) }, `Orden N° ${o.numero}`), el('span', {}, ESTADO_ORDEN[o.estado] ?? o.estado),
      r.total ? el('strong', { class: 'cie-res-cuenta' }, `${r.listas.length} de ${r.total} listos · ${pct(r)}%`) : el('span', { class: 'texto-suave' }, 'sin trabajos para marcar'),
      editable && o.estado !== 'anulada' ? el('span', { class: 'cie-res-estado' },
        ESTADOS_ORDEN.indexOf(o.estado) > 0 && puedeVolver(ctx, o) ? boton('Volver', { icono: 'volver', onclick: async () => { if (await mover(ctx, o, -1)) ctx.refrescar(); } }) : null,
        textoAvance(ctx, o) ? boton(textoAvance(ctx, o), { icono: 'derecha', tipo: 'primario', onclick: async () => { if (await mover(ctx, o, 1)) ctx.refrescar(); } }) : null) : null),
    r.total ? el('div', { class: 'cie-barra' }, el('i', { style: `width:${pct(r)}%` })) : null,
    r.total ? el('table', { class: 'tabla cie-res-trabajos' },
      el('thead', {}, el('tr', {}, el('th', {}, editable && o.estado !== 'anulada' ? 'Hecho' : '#'), el('th', {}, 'Trabajo'), el('th', {}, 'Estado'))),
      el('tbody', {}, r.secciones.flatMap((sec) => [
        sec.titulo ? el('tr', { class: 'cie-res-sec' }, el('td', { colspan: 3 }, el('strong', {}, sec.titulo), ' ',
          el('span', { class: 'cie-res-sec-cuenta texto-suave texto-chico' }, `${sec.items.filter((x) => x.ok).length}/${sec.items.length}`))) : null,
        ...sec.items.map((x, n) => {
        const chip = el('span', { class: `chip ${x.ok ? 'chip-ok' : 'chip-prox'}` }, x.ok ? 'Listo' : 'Pendiente');
        const caja = editable && o.estado !== 'anulada' ? el('input', { type: 'checkbox', class: 'cie-res-caja', checked: x.ok, 'aria-label': `Hecho: ${x.t}`,
          onchange: async (ev) => {
            const c = ev.target; c.disabled = true;
            const tareas = marcarTarea(o, x.t, c.checked);
            const { error } = await ctx.api.from('tal_ordenes').update({ tareas }).eq('id', o.id);
            if (error) { c.checked = !c.checked; c.disabled = false; avisar(error.message, 'error'); return; }
            o.tareas = tareas; x.ok = c.checked; c.disabled = false;
            chip.className = `chip ${x.ok ? 'chip-ok' : 'chip-prox'}`; chip.textContent = x.ok ? 'Listo' : 'Pendiente';
            const nr = resumenTareas(o);
            const caja2 = c.closest('.cie-res-orden');
            caja2.querySelector('.cie-res-cuenta').textContent = `${nr.listas.length} de ${nr.total} listos · ${pct(nr)}%`;
            caja2.querySelector('.cie-barra i').style.width = `${pct(nr)}%`;
            const filaSec = c.closest('tr').parentNode;
            let cab = c.closest('tr').previousElementSibling;
            while (cab && !cab.classList.contains('cie-res-sec')) cab = cab.previousElementSibling;
            if (cab && filaSec) cab.querySelector('.cie-res-sec-cuenta').textContent = `${sec.items.filter((y) => y.ok).length}/${sec.items.length}`;
            const chipFila = document.querySelector(`[data-orden-chip="${o.id}"]`);
            if (chipFila) chipFila.textContent = `N° ${o.numero} · ${ESTADO_ORDEN[o.estado] ?? o.estado} · ${nr.listas.length}/${nr.total}`;
          } }) : null;
        return el('tr', {}, el('td', { class: caja ? '' : 'texto-suave' }, caja ?? String(n + 1)), el('td', {}, x.t), el('td', {}, chip));
      })]))) : null));
}
function cargarCssResumen() {
  if (!document.getElementById('cie-resumen-css')) document.head.append(el('link', { id: 'cie-resumen-css', rel: 'stylesheet', href: new URL('../resumen.css?v=53b87a42', import.meta.url).href }));
}

// Resumen (pedido de Enzo, 2026-12-09): tabla con una fila por cotización (vehículo, orden, avance, total, abonado y
// saldo); cada fila se despliega con la barra de avance y la tabla de trabajos (listo o pendiente) de su orden.
// Abajo los abonos. Se eligen qué cotizaciones entran; "Descargar PDF" y "Copiar texto" usan esa misma selección.
function verResumen(ctx, { k, items, vivos, t, ordenes }) {
  cargarCssResumen();
  const filas = items.map((i) => {
    const c = i.cot_cotizaciones; const x = t.porCot.get(i.cotizacion_id);
    const grupos = c?.cot_grupos ?? [];
    const ords = grupos.map((g) => g.orden_id && ordenes.get(g.orden_id)).filter(Boolean).map((o) => ({ o, r: resumenTareas(o) }));
    return { i, c, x, ords, vehiculo: grupos.map((g) => [g.titulo, verPatente(g.patente)].filter(Boolean).join(' ')).join(', ') || 'sin detalle',
      abonos: vivos.filter((a) => a.cotizacion_id === i.cotizacion_id) };
  });
  const elegidas = new Set(filas.map((f) => f.i.cotizacion_id));
  const abiertas = new Set();
  const cuerpo = el('div', { class: 'cie-resumen' });
  const pct = (r) => (r.total ? Math.round((r.listas.length / r.total) * 100) : 0);
  const textoAvance = (f) => (f.ords.length ? f.ords.map(({ o, r }) => `N° ${o.numero} · ${ESTADO_ORDEN[o.estado] ?? o.estado}${r.total ? ` · ${r.listas.length}/${r.total}` : ''}`).join(', ') : 'sin orden');
  const sel = () => filas.filter((f) => elegidas.has(f.i.cotizacion_id));
  const suma = (l) => l.reduce((a, f) => ({ total: a.total + f.x.total, abonado: a.abonado + f.x.abonado, saldo: a.saldo + f.x.saldo }), { total: 0, abonado: 0, saldo: 0 });

  const detalle = (f) => el('tr', { class: 'cie-res-detalle' }, el('td', { colspan: 7 }, avanceOrdenes(ctx, f.ords)));
  const pintar = () => {
    const l = sel(); const s = suma(l);
    const abonos = vivos.filter((a) => elegidas.has(a.cotizacion_id) || (!a.cotizacion_id && l.length === filas.length));
    cuerpo.replaceChildren(
      el('div', { class: 'cie-res-elegir' }, el('span', { class: 'texto-chico texto-suave' }, 'Incluir:'),
        filas.map((f) => el('label', { class: 'cie-res-check' },
          el('input', { type: 'checkbox', checked: elegidas.has(f.i.cotizacion_id), onchange: (ev) => { if (ev.target.checked) elegidas.add(f.i.cotizacion_id); else elegidas.delete(f.i.cotizacion_id); pintar(); } }),
          ` N° ${numeroTexto(f.c?.numero)} · ${f.vehiculo}`))),
      el('div', { class: 'tabla-contenedor' }, el('table', { class: 'tabla cie-res-tabla' },
        el('thead', {}, el('tr', {}, ['', 'Cotización', 'Vehículo', 'Avance', 'Total', 'Abonado', 'Saldo'].map((h, n) => el('th', { class: n >= 4 ? 'num' : '' }, h)))),
        el('tbody', {}, l.length ? l.flatMap((f) => {
          const id = f.i.cotizacion_id; const abierta = abiertas.has(id);
          const r = f.ords.reduce((a, { r }) => ({ listas: a.listas + r.listas.length, total: a.total + r.total }), { listas: 0, total: 0 });
          const fila = el('tr', { class: `cie-res-fila${abierta ? ' abierta' : ''}`, title: 'Ver el avance', onclick: (ev) => { if (ev.target.closest('a')) return; if (abierta) abiertas.delete(id); else abiertas.add(id); pintar(); } },
            el('td', {}, el('span', { class: 'cie-res-flecha' }, icono('abajo', { tam: 14 }))),
            el('td', {}, el('strong', {}, `N° ${numeroTexto(f.c?.numero)}`)),
            el('td', {}, f.vehiculo),
            el('td', {}, f.ords.length ? el('div', { class: 'cie-res-avance' },
              el('span', { class: 'texto-chico' }, textoAvance(f)),
              r.total ? el('div', { class: 'cie-barra' }, el('i', { style: `width:${Math.round((r.listas / r.total) * 100)}%` })) : null)
              : el('span', { class: 'texto-suave texto-chico' }, 'sin orden')),
            el('td', { class: 'num' }, dinero(f.x.total)),
            el('td', { class: 'num pct-bien' }, dinero(f.x.abonado)),
            el('td', { class: 'num' }, f.x.saldo <= 0 && f.x.total > 0 ? el('span', { class: 'chip chip-ok' }, 'Pagada') : el('strong', {}, dinero(f.x.saldo))));
          return abierta ? [fila, detalle(f)] : [fila];
        }) : el('tr', {}, el('td', { colspan: 7, class: 'tabla-vacia' }, 'Elige al menos una cotización.'))),
        l.length ? el('tfoot', {}, el('tr', {}, el('td', { colspan: 4 }, el('strong', {}, 'Total')),
          el('td', { class: 'num' }, el('strong', {}, dinero(s.total))), el('td', { class: 'num pct-bien' }, el('strong', {}, dinero(s.abonado))), el('td', { class: 'num' }, el('strong', {}, dinero(s.saldo))))) : null)),
      el('p', { class: 'texto-chico texto-suave' }, 'Toca un vehículo para ver su avance: lo hecho y lo que falta.'),
      el('h3', {}, `Abonos (${abonos.length})`),
      el('div', { class: 'tabla-contenedor' }, el('table', { class: 'tabla' },
        el('thead', {}, el('tr', {}, ['Fecha', 'Cotización', 'Detalle', 'Monto'].map((h, n) => el('th', { class: n === 3 ? 'num' : '' }, h)))),
        el('tbody', {}, abonos.length ? abonos.map((a) => el('tr', {},
          el('td', {}, a.fecha ? fechaLarga(a.fecha) : 'Sin fecha'),
          el('td', {}, a.cotizacion_id ? `N° ${numeroTexto(filas.find((f) => f.i.cotizacion_id === a.cotizacion_id)?.c?.numero)}` : 'General'),
          el('td', {}, [nombreMedio[a.medio] ?? a.medio, a.referencia, a.nota].filter(Boolean).join(' · ')),
          el('td', { class: 'num' }, el('strong', {}, dinero(a.monto)))))
          : el('tr', {}, el('td', { colspan: 4, class: 'tabla-vacia' }, 'Sin abonos.'))))),
      el('div', { class: 'cie-res-acciones' }, boton('Copiar texto', { icono: 'copiar', onclick: async () => { await navigator.clipboard.writeText(texto(l, abonos)); avisar('Resumen copiado.'); } })));
  };
  const texto = (l, abonos) => {
    const L = [`Resumen ${k.nombre}`, ''];
    for (const f of l) {
      L.push(`N° ${numeroTexto(f.c?.numero)} · ${f.vehiculo}`, `Total ${dinero(f.x.total)} · Abonado ${dinero(f.x.abonado)} · Saldo ${dinero(f.x.saldo)}`);
      for (const a of f.abonos) L.push(`  Abono ${a.fecha ? fechaLarga(a.fecha) : 'sin fecha'}: ${dinero(a.monto)}`);
      if (!f.ords.length) L.push('  Sin orden de trabajo');
      for (const { o, r } of f.ords) {
        L.push(`  Orden N° ${o.numero} · ${ESTADO_ORDEN[o.estado] ?? o.estado}${r.total ? ` · ${r.listas.length} de ${r.total} listos` : ''}`);
        for (const sec of r.secciones) {
          if (sec.titulo) L.push(`  ${sec.titulo} (${sec.items.filter((x) => x.ok).length}/${sec.items.length})`);
          L.push(...sec.items.map((x) => `   ${x.ok ? '[listo]' : '[pendiente]'} ${x.t}`));
        }
      }
      L.push('');
    }
    const s = suma(l);
    L.push(`Total ${dinero(s.total)} · Abonado ${dinero(s.abonado)} · Saldo ${dinero(s.saldo)}`);
    return L.join('\n');
  };
  pintar();
  abrirFormulario({
    titulo: 'Resumen: abonos, saldo y avance', mensaje: cuerpo, campos: [], textoGuardar: 'Descargar PDF',
    alGuardar: async () => {
      const l = sel();
      if (!l.length) throw new Error('Elige al menos una cotización.');
      const { pdfResumen } = await import('../documentos.js?v=53b87a42');
      const abonos = vivos.filter((a) => elegidas.has(a.cotizacion_id) || (!a.cotizacion_id && l.length === filas.length));
      const doc = await pdfResumen(ctx, k, l, abonos, suma(l), ESTADO_ORDEN);
      doc.save(`resumen-${archivoSeguro(k.nombre)}.pdf`);
    },
  });
}
