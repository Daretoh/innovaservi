// Finanzas → Ventas y cobros → Por cobrar (Cotizaciones 019, 2026-12-21, pedido de Enzo para IS Performance):
// todo el trabajo hecho que falta cobrar, en cuatro columnas con cuántos y el monto:
//   Sin cobrar: órdenes del taller terminadas o entregadas sin cobrar ni factura, y cotizaciones aceptadas sin orden,
//     factura ni cobro (las que pidieron factura llevan su etiqueta). Las de cierre mensual o cuenta
//     corriente van juntas en una tarjeta plegable por cierre o cuenta, sin contar días de atraso (agrupar-cobro.js).
//   Facturada, por vencer y Vencida: facturas sin pagar (vista cot_por_cobrar) con responsable, próximo paso y aviso.
//   Cobrada (del periodo): facturas pagadas y órdenes cobradas, separando las que no tienen boleta ni factura.
// Una boleta se paga en el momento: la orden pasa de "Sin cobrar" a "Cobrada" al registrar el cobro con su boleta.
// Las boletas de la TUU sin ligar (Bandeja) se avisan arriba y en Cobrada, con enlace para ligarlas.
import { el } from '../../../core/ui/dom.js?v=d450de3c';
import { icono } from '../../../core/ui/iconos.js?v=d450de3c';
import { boton } from '../../../core/ui/tabla.js?v=d450de3c';
import { avisar } from '../../../core/ui/aviso.js?v=d450de3c';
import { abrirFormulario } from '../../../core/ui/modal.js?v=d450de3c';
import { dinero, fechaCorta, hoyISO, diaLocal, sumarDias } from '../../../core/ui/formato.js?v=d450de3c';
import { SELECT_COT, totales as totalesCot, numeroTexto, nombreTercero, verPatente } from '../datos.js?v=d450de3c';
import { totales as totalesOrden, nombreVehiculo } from '../../taller/datos.js?v=d450de3c';
import { ordenesExternas } from '../../taller/vistas/cobros.js?v=d450de3c';
import { formPago } from '../facturas.js?v=d450de3c';
import { cargarResponsables } from '../seguir.js?v=d450de3c';
import { agruparOrdenes, agruparFacturas } from '../agrupar-cobro.js?v=d450de3c';
import { enTrozos } from '../costos-orden.js?v=d450de3c';
import { pedirBoletas, claveBoletas } from './boletas.js?v=d450de3c';

const PERIODOS = [['30', 'Últimos 30 días'], ['90', 'Últimos 90 días'], ['365', 'Último año']];
const VISIBLES = 8;
const filtro = { responsable: '', periodo: '90', abiertas: new Set() };
const SELECT_OT = 'id, numero, estado, cobrado, cobrado_at, doc_tipo, tipo_venta, descuento, abono, tercero_id, factura_tercero_id, termino_at, entregado_at, boleta_ruta, tal_vehiculos(patente, marca, modelo), terceros(razon_social, nombre_fantasia), tal_orden_servicios(precio)';
const diasEntre = (a, b) => Math.round((new Date(`${b}T12:00:00`) - new Date(`${a}T12:00:00`)) / 864e5);
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

function cargarCss() {
  if (document.getElementById('cot-embudo-css')) return;
  document.head.append(el('link', { id: 'cot-embudo-css', rel: 'stylesheet', href: new URL('../embudo.css?v=d450de3c', import.meta.url).href }));
}

export default async function vista(ctx) {
  cargarCss();
  const hoy = hoyISO();
  const desde = sumarDias(hoy, -Number(filtro.periodo));
  const e = ctx.empresa.id;
  const verTaller = ctx.puede('taller', 'ver');
  const [fac, pend, ots, cots, resp, grp, anot] = await Promise.all([
    ctx.api.from('cot_facturas').select('*').eq('empresa_id', e).is('deleted_at', null).or(`fecha_pago.is.null,fecha_pago.gte.${desde}`).limit(5000),
    ctx.api.from('cot_por_cobrar').select('*').eq('empresa_id', e),
    verTaller ? ctx.api.from('tal_ordenes').select(SELECT_OT).eq('empresa_id', e).neq('estado', 'anulada').eq('tipo_venta', 'normal')
      .or(`and(cobrado.eq.false,estado.in.(terminado,entregado)),and(cobrado.eq.true,cobrado_at.gte.${desde}T00:00:00)`).limit(3000) : { data: [] },
    ctx.api.from('cot_cotizaciones').select(`${SELECT_COT}, terceros(razon_social, nombre_fantasia), cot_pagos(tipo, monto, deleted_at)`).eq('empresa_id', e).is('deleted_at', null).is('madre_id', null)
      .eq('estado', 'aceptada').is('factura_numero', null).is('cobro_fecha', null).limit(1000),
    cargarResponsables(ctx),
    ctx.api.from('cot_grupos').select('orden_id, cotizacion_id, cot_cotizaciones!inner(factura_numero, empresa_id)').eq('cot_cotizaciones.empresa_id', e).not('orden_id', 'is', null).limit(5000),
    ctx.api.from('cot_cobro_seguimiento').select('factura_id, fecha').eq('empresa_id', e).limit(5000),
  ]);
  for (const r of [fac, ots, cots]) if (r.error) throw r.error;
  const con019 = !pend.error;
  const nombre = new Map(resp.map((u) => [u.user_id, u.nombre]));
  const seg = new Map((pend.data ?? []).map((s) => [s.factura_id, s]));
  const anotada = new Map((anot.data ?? []).filter((a) => a.fecha).map((a) => [a.factura_id, a.fecha]));
  const facturas = fac.data ?? [];

  // Órdenes que ya tienen factura (ligada a la orden o a su cotización): la factura las representa
  const ordenConFactura = new Set(facturas.filter((f) => f.orden_id).map((f) => f.orden_id));
  for (const g of grp.data ?? []) if (g.cot_cotizaciones?.factura_numero) ordenConFactura.add(g.orden_id);
  const ordenDeCot = new Set((grp.data ?? []).map((g) => g.cotizacion_id));
  const ordenes = (ots.data ?? []).map((o) => ({ ...o, t: totalesOrden(o, o.tal_orden_servicios ?? []) }));
  const externas = verTaller && ctx.puede('cierres', 'ver') ? await ordenesExternas(ctx, ordenes) : new Map();

  const pendientes = ordenes.filter((o) => !o.cobrado && !ordenConFactura.has(o.id) && externas.get(o.id) !== 'cobrada');
  const { grupos, sueltas } = externas.size ? await agruparOrdenes(ctx, pendientes, externas) : { grupos: [], sueltas: [] };

  // ---- Sin cobrar
  const sinCobrar = [
    ...pendientes.filter((o) => !externas.has(o.id) || sueltas.includes(o)).map((o) => ({
      tipo: 'orden', id: o.id, desde: diaLocal(o.entregado_at ?? o.termino_at), monto: o.t.saldo,
      titulo: `OT ${o.numero}${o.tal_vehiculos?.patente ? ` · ${verPatente(o.tal_vehiculos.patente)}` : ''}`,
      cliente: nombreTercero(o.terceros) || 'Particular', detalle: nombreVehiculo(o.tal_vehiculos),
      etiqueta: externas.get(o.id) ?? (o.factura_tercero_id ? 'Pide factura' : null), href: ctx.ruta('taller.orden', { id: o.id }),
      estado: o.estado === 'entregado' ? 'Entregada' : 'Terminada' })),
    ...(cots.data ?? []).filter((c) => !ordenDeCot.has(c.id)).map((c) => ({
      // Lo que falta: el total menos los abonos recibidos (cot_pagos)
      tipo: 'cotizacion', id: c.id, desde: diaLocal(c.respondida_at) || c.fecha,
      monto: Math.max(0, totalesCot(c, c.cot_grupos, c.cot_lineas).total - (c.cot_pagos ?? []).filter((p) => !p.deleted_at).reduce((s, p) => s + Number(p.monto || 0), 0)),
      titulo: `Cotización N° ${numeroTexto(c.numero)}`, cliente: c.cliente_nombre || nombreTercero(c.terceros) || 'Sin cliente',
      detalle: c.cot_grupos.map((g) => [g.titulo, verPatente(g.patente)].filter(Boolean).join(' ')).filter(Boolean).join(', '),
      etiqueta: null, href: ctx.ruta('cotizaciones.editor', { id: c.id }), estado: 'Aceptada' })),
  ];

  // ---- Facturas sin pagar (con el seguimiento de la vista; sin 019, lo básico)
  const sinPagar = facturas.filter((f) => !f.fecha_pago && (!con019 || seg.has(f.id))).map((f) => {
    const s = seg.get(f.id) ?? {};
    const vencida = f.fecha_pago_estimada && f.fecha_pago_estimada < hoy;
    // fecha_anotada: solo la que alguien anotó con Anotar (la vista pone el vencimiento si no hay nada)
    return { ...f, s: { ...s, fecha_anotada: anotada.get(f.id) ?? null }, vencida, responsable: s.responsable ?? f.created_by ?? null };
  }).filter((f) => !filtro.responsable || f.responsable === filtro.responsable);
  const ordenDeCotizacion = new Map((grp.data ?? []).map((g) => [g.cotizacion_id, g.orden_id]));
  // Lo que falta de cada factura: su total menos los abonos recibidos sin factura propia (de la orden o la cotización)
  const ordenesDeFactura = (f) => [...new Set([f.orden_id, ...(grp.data ?? []).filter((g) => f.cotizacion_id && g.cotizacion_id === f.cotizacion_id).map((g) => g.orden_id)].filter(Boolean))];
  const idsOrden = [...new Set(sinPagar.flatMap(ordenesDeFactura))]; const idsCot = [...new Set(sinPagar.map((f) => f.cotizacion_id).filter(Boolean))];
  const [aboOrden, aboCot] = await Promise.all([
    verTaller && idsOrden.length ? enTrozos((x) => ctx.api.from('tal_abonos').select('orden_id, monto, factura_id').in('orden_id', x).is('deleted_at', null).is('factura_id', null), idsOrden) : [],
    idsCot.length ? enTrozos((x) => ctx.api.from('cot_pagos').select('cotizacion_id, monto, factura_id').in('cotizacion_id', x).eq('tipo', 'abono').is('deleted_at', null).is('factura_id', null), idsCot) : [],
  ]);
  for (const f of sinPagar) {
    const suyas = ordenesDeFactura(f);
    f.abonado = [...aboOrden.filter((a) => suyas.includes(a.orden_id)), ...aboCot.filter((a) => a.cotizacion_id === f.cotizacion_id)].reduce((s, a) => s + Number(a.monto || 0), 0);
    f.falta = Math.max(0, Number(f.total || 0) - f.abonado);
  }
  const porVencer = sinPagar.filter((f) => !f.vencida);
  const vencidas = sinPagar.filter((f) => f.vencida);
  const [porVencerG, vencidasG] = await Promise.all([porVencer, vencidas].map((l) => agruparFacturas(ctx, l, ordenDeCotizacion)));

  // ---- Cobrado del periodo: facturas pagadas + órdenes cobradas (con boleta, en cierre, o sin documento)
  const pagadas = facturas.filter((f) => f.fecha_pago && f.fecha_pago >= desde);
  const cobradas = ordenes.filter((o) => o.cobrado && !ordenConFactura.has(o.id)).map((o) => ({
    ...o, doc: o.boleta_ruta ? 'boleta' : externas.get(o.id) && externas.get(o.id) !== 'Cuenta corriente' ? 'cierre' : externas.get(o.id) === 'Cuenta corriente' ? 'cuenta' : 'sin' }));
  const sinDoc = cobradas.filter((o) => o.doc === 'sin');

  const editar = ctx.puede('cotizaciones', 'editar');
  const suma = (l, k = 'monto') => l.reduce((s, x) => s + Number(x[k] || 0), 0);

  // ---- Tarjetas
  const chip = (texto, clase) => el('span', { class: `chip ${clase}` }, texto);
  const tarjetaTrabajo = (x) => {
    const d = x.desde ? diasEntre(x.desde, hoy) : null;
    return el('div', { class: 'emb-tarjeta' },
      el('a', { class: 'emb-titulo', href: x.href }, el('strong', {}, x.titulo), el('strong', {}, dinero(x.monto))),
      el('span', {}, x.cliente),
      x.detalle ? el('span', { class: 'texto-chico texto-suave' }, x.detalle.length > 60 ? `${x.detalle.slice(0, 60)}…` : x.detalle) : null,
      el('span', { class: 'emb-botones' },
        d != null ? chip(`${x.estado} hace ${plural(d, 'día', 'días')}`, d > 15 ? 'chip-venc' : d > 7 ? 'chip-prox' : 'chip-pend') : null,
        x.etiqueta ? chip(x.etiqueta, 'chip-ok') : null));
  };
  const tarjetaFactura = (f) => {
    const d = f.fecha_pago_estimada ? diasEntre(hoy, f.fecha_pago_estimada) : null;
    // Próximo contacto anotado (si es antes del vencimiento o ya pasó, se muestra; si no, basta el vencimiento)
    const prox = f.s.fecha_anotada ? diasEntre(hoy, f.s.fecha_anotada) : null;
    // La factura lleva a lo que cobra: su cotización o su orden; si no tiene, a Facturas
    const href = f.cotizacion_id ? ctx.ruta('cotizaciones.editor', { id: f.cotizacion_id }) : f.orden_id ? ctx.ruta('taller.orden', { id: f.orden_id }) : ctx.ruta('cotizaciones.oc');
    return el('div', { class: `emb-tarjeta${f.vencida || (prox != null && prox < 0) ? ' emb-atrasada' : ''}` },
      el('a', { class: 'emb-titulo', href }, el('strong', {}, `Factura ${f.numero}`), el('strong', {}, dinero(f.falta))),
      f.abonado ? el('span', { class: 'texto-chico texto-suave' }, `Total ${dinero(f.total)}, abonado ${dinero(f.abonado)}`) : null,
      el('span', {}, f.cliente_nombre || '—'),
      el('span', { class: 'texto-chico emb-paso' }, icono('flecha', { tam: 12 }), f.s.paso ?? (f.vencida ? 'Llamar para cobrar' : 'Confirmar fecha de pago')),
      f.s.nota ? el('span', { class: 'texto-chico texto-suave' }, f.s.nota) : null,
      el('span', { class: 'texto-chico texto-suave' }, nombre.get(f.responsable) ?? 'Sin responsable', ' · emitida ', fechaCorta(f.fecha_emision)),
      el('span', { class: 'emb-botones' },
        d == null ? chip('Sin fecha de pago', 'chip-pend') : d < 0 ? chip(`Vencida hace ${plural(-d, 'día', 'días')}`, 'chip-venc') : chip(d === 0 ? 'Vence hoy' : `Vence en ${plural(d, 'día', 'días')}`, d <= 3 ? 'chip-prox' : 'chip-pend'),
        prox == null ? null : prox < 0 ? chip(`Seguir: atrasado ${plural(-prox, 'día', 'días')}`, 'chip-venc') : chip(prox === 0 ? 'Seguir hoy' : `Seguir el ${fechaCorta(f.s.fecha_anotada)}`, prox === 0 ? 'chip-prox' : 'chip-pend')),
      editar ? el('span', { class: 'emb-botones' },
        con019 ? boton('Anotar', { class: 'boton boton-secundario boton-chico', onclick: () => anotar(f) }) : null,
        boton('Pagada', { class: 'boton boton-secundario boton-chico', onclick: () => formPago(ctx, f, { alGuardar: () => ctx.refrescar() }) })) : null);
  };
  // Tarjeta plegable: un cierre, una cuenta corriente o las facturas de un cierre (2026-12-22, pedido de Enzo)
  const plegable = (g, monto, chips, cuerpo) => {
    const k = `g:${g.clave}`;
    return el('details', { class: `emb-tarjeta emb-grupo${g.vencida ? ' emb-atrasada' : ''}`, open: filtro.abiertas.has(k), ontoggle: (ev) => { if (ev.target.open) filtro.abiertas.add(k); else filtro.abiertas.delete(k); } },
      el('summary', {},
        el('span', { class: 'emb-grupo-titulo' }, el('strong', {}, g.cliente || '—'), el('strong', {}, dinero(monto))),
        el('span', {}, g.titulo),
        el('span', { class: 'texto-chico texto-suave' }, g.sub),
        el('span', { class: 'emb-botones' }, chips.map(([t, c]) => chip(t, c)), el('span', { class: 'emb-grupo-ver' }, icono('abajo', { tam: 14 })))),
      el('div', { class: 'emb-grupo-cuerpo' }, cuerpo, g.href ? el('a', { class: 'texto-chico', href: g.href }, g.grupo === 'cuenta' ? 'Abrir la cuenta corriente' : 'Abrir el cierre') : null));
  };
  const tarjetaGrupo = (g) => plegable(g, g.monto, g.chips, g.items.map(({ orden: o, monto, texto }) => el('div', { class: 'emb-grupo-fila' },
    el('a', { href: ctx.ruta('taller.orden', { id: o.id }) }, `OT ${o.numero}${o.tal_vehiculos?.patente ? ` · ${verPatente(o.tal_vehiculos.patente)}` : ''}`),
    monto == null ? null : el('strong', {}, dinero(monto)),
    el('span', { class: 'texto-chico texto-suave' }, `${nombreVehiculo(o.tal_vehiculos)} · ${texto}`))));
  const chipVence = (d) => (d == null ? ['Sin fecha de pago', 'chip-pend'] : d < 0 ? [`Vencida hace ${plural(-d, 'día', 'días')}`, 'chip-venc'] : [d === 0 ? 'Vence hoy' : `Vence en ${plural(d, 'día', 'días')}`, d <= 3 ? 'chip-prox' : 'chip-pend']);
  const tarjetaFacturas = (x) => (x.grupo !== 'facturas' ? tarjetaFactura(x)
    : plegable({ ...x, sub: `${x.facturas.length} facturas: ${x.facturas.map((f) => f.numero).sort((a, b) => a.localeCompare(b, 'es', { numeric: true })).join(', ')}` }, x.total,
      [chipVence(x.fecha_pago_estimada ? diasEntre(hoy, x.fecha_pago_estimada) : null)], x.facturas.map(tarjetaFactura)));
  const tarjetaSinDoc = (o) => el('div', { class: 'emb-tarjeta' },
    el('a', { class: 'emb-titulo', href: ctx.ruta('taller.orden', { id: o.id }) }, el('strong', {}, `OT ${o.numero}${o.tal_vehiculos?.patente ? ` · ${verPatente(o.tal_vehiculos.patente)}` : ''}`), el('strong', {}, dinero(o.t.total))),
    el('span', {}, nombreTercero(o.terceros) || 'Particular'),
    el('span', { class: 'texto-chico texto-suave' }, `Cobrada el ${fechaCorta(diaLocal(o.cobrado_at))} · sin boleta ni factura`),
    el('a', { class: 'texto-chico', href: ctx.ruta('taller.orden', { id: o.id }) }, 'Adjuntar la boleta en la orden'));

  const lista = (k, items, tarjeta) => {
    const todas = filtro.abiertas.has(k);
    return [
      items.length ? (todas ? items : items.slice(0, VISIBLES)).map(tarjeta) : el('p', { class: 'texto-chico texto-suave' }, 'Nada aquí'),
      items.length > VISIBLES ? el('button', { type: 'button', class: 'emb-mas', onclick: () => { todas ? filtro.abiertas.delete(k) : filtro.abiertas.add(k); ctx.refrescar(); } },
        todas ? 'Ver menos' : `Ver ${items.length - VISIBLES} más`) : null];
  };
  const columna = (k, titulo, sub, monto, extra, cuerpo) => el('div', { class: `emb-columna emb-col-${k}` },
    el('header', { class: 'emb-cab' }, el('strong', {}, titulo), el('span', { class: 'emb-cab-monto' }, dinero(monto)), el('span', { class: 'texto-chico texto-suave' }, sub)),
    extra, cuerpo);

  // Lo más antiguo primero; en facturas, lo que vence antes
  sinCobrar.sort((a, b) => (a.desde ?? '9').localeCompare(b.desde ?? '9'));
  const porFecha = (a, b) => (a.s.proximo ?? a.fecha_pago_estimada ?? '9').localeCompare(b.s.proximo ?? b.fecha_pago_estimada ?? '9');
  porVencerG.sort(porFecha); vencidasG.sort(porFecha);

  // Días que demora en pagar cada cliente (facturas pagadas del periodo)
  const demora = new Map();
  // Por cliente (el mismo cliente puede venir escrito distinto en cada factura: se junta por su ficha o por el nombre sin
  // mayúsculas, puntos ni "Limitada"/"SpA")
  const claveCliente = (f) => f.tercero_id ?? (f.cliente_nombre ?? '—').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f.,]/g, '').replace(/\b(limitada|ltda|spa|s a|sa)\b/g, '').replace(/\s+/g, ' ').trim();
  for (const f of pagadas) {
    const k = claveCliente(f); const d = demora.get(k) ?? { nombre: f.cliente_nombre || '—', dias: [] };
    d.dias.push(diasEntre(f.fecha_emision, f.fecha_pago)); demora.set(k, d);
  }
  const demoraTop = [...demora.values()].map((d) => [d.nombre, Math.round(d.dias.reduce((s, n) => s + n, 0) / d.dias.length), d.dias.length]).sort((a, b) => b[2] - a[2]).slice(0, 5);
  // Las órdenes de un cierre o cuenta corriente se cobran con la factura del cierre: no se suman dos veces
  const cobrado = suma(pagadas, 'total') + cobradas.filter((o) => o.doc === 'boleta' || o.doc === 'sin').reduce((s, o) => s + o.t.total, 0);
  const resumenCobrado = el('div', { class: 'emb-motivos texto-chico' },
    el('strong', {}, 'Cómo se cobró'),
    el('span', {}, el('span', {}, 'Con factura'), el('strong', {}, String(pagadas.length))),
    el('span', {}, el('span', {}, 'Con boleta'), el('strong', {}, String(cobradas.filter((o) => o.doc === 'boleta').length))),
    el('span', {}, el('span', {}, 'En cierre o cuenta'), el('strong', {}, String(cobradas.filter((o) => o.doc === 'cierre' || o.doc === 'cuenta').length))),
    el('span', {}, el('span', {}, 'Sin boleta ni factura'), el('strong', {}, String(sinDoc.length))),
    demoraTop.length ? el('strong', { class: 'emb-sub' }, 'Cuánto demora en pagar cada cliente') : null,
    demoraTop.length ? el('span', { class: 'texto-suave' }, 'Días promedio desde la factura hasta el pago') : null,
    demoraTop.map(([c, d]) => el('span', {}, el('span', {}, c), el('strong', {}, `${d} d`))));

  const selResp = el('select', { class: 'campo', 'aria-label': 'Responsable', onchange: (ev) => { filtro.responsable = ev.target.value; ctx.refrescar(); } },
    el('option', { value: '' }, 'Facturas a cargo de: todos'), resp.map((u) => el('option', { value: u.user_id, selected: filtro.responsable === u.user_id }, u.nombre)));
  const selPer = el('select', { class: 'campo', 'aria-label': 'Periodo de lo cobrado', onchange: (ev) => { filtro.periodo = ev.target.value; ctx.refrescar(); } },
    PERIODOS.map(([k, n]) => el('option', { value: k, selected: filtro.periodo === k }, n)));

  // Boletas de la TUU sin ligar (las mismas de la Bandeja, últimos 60 días): ya se cobraron, pero no están en ninguna
  // orden ni cotización, y esa orden puede seguir en "Sin cobrar". Se consultan al SII después de mostrar la pantalla.
  const zonaBoletas = el('div', {});
  const chipBoletas = el('span', {});
  if (ctx.puede('cotizaciones', 'ver') && ctx.hayVista?.('cotizaciones.boletas')) {
    const d = sumarDias(hoy, -60);
    const mostrar = ({ todas }) => {
      const libres = (todas ?? []).filter((b) => !b.uso && !b.anulada);
      if (!libres.length) { zonaBoletas.replaceChildren(); chipBoletas.replaceChildren(); return; }
      const monto = libres.reduce((s, b) => s + Number(b.total || 0), 0);
      const enlace = el('a', { href: ctx.ruta('cotizaciones.boletas') }, 'Ligarlas en la Bandeja');
      zonaBoletas.replaceChildren(el('div', { class: 'emb-aviso texto-chico' },
        el('strong', {}, `${plural(libres.length, 'boleta', 'boletas')} de la TUU sin ligar · ${dinero(monto)}`),
        el('span', { class: 'texto-suave' }, 'Ya se cobraron, pero no están en ninguna orden ni cotización: esa orden puede seguir en "Sin cobrar".'), enlace));
      chipBoletas.replaceChildren(el('a', { class: 'chip chip-prox', href: ctx.ruta('cotizaciones.boletas') }, `${plural(libres.length, 'boleta', 'boletas')} sin ligar: ${dinero(monto)}`));
    };
    try { const c = sessionStorage.getItem(claveBoletas(e, d, hoy)); if (c) mostrar(JSON.parse(c)); } catch { /* sin caché */ }
    pedirBoletas(ctx, d, hoy).then(mostrar).catch(() => {});   // sin OpenFactura conectado no se muestra nada
  }

  return el('section', { class: 'listado' },
    el('header', { class: 'listado-cabecera' }, el('h1', {}, 'Por cobrar'), el('div', { class: 'emb-filtros' }, selResp, selPer)),
    con019 ? null : el('p', { class: 'emb-previa texto-chico' }, el('strong', {}, 'Falta instalar Cotizaciones 019. '), 'Sin ella las facturas no tienen responsable, próximo paso ni avisos.'),
    el('div', { class: 'resumen-chips' },
      el('span', { class: 'chip chip-prox' }, `Sin facturar ni cobrar: ${dinero(suma(sinCobrar) + suma(grupos))}`),
      el('span', { class: 'chip chip-pend' }, `Facturado sin pagar: ${dinero(suma(sinPagar, 'falta'))}`),
      vencidas.length ? el('span', { class: 'chip chip-venc' }, `${plural(vencidas.length, 'vencida', 'vencidas')}: ${dinero(suma(vencidas, 'falta'))}`) : null,
      chipBoletas),
    el('div', { class: 'emb-tablero emb-cobros' },
      columna('borrador', 'Sin cobrar', [plural(sinCobrar.length, 'trabajo', 'trabajos'), grupos.length ? `${grupos.length} en cierre o cuenta` : null].filter(Boolean).join(' · '), suma(sinCobrar) + suma(grupos), null,
        [sinCobrar.length || !grupos.length ? lista('sin', sinCobrar, tarjetaTrabajo) : null, grupos.length ? el('p', { class: 'texto-chico emb-separador' }, el('strong', {}, 'Se cobran por cierre o cuenta')) : null, grupos.map(tarjetaGrupo)]),
      columna('enviada', 'Facturada, por vencer', plural(porVencer.length, 'factura', 'facturas'), suma(porVencer, 'falta'), null, lista('vencer', porVencerG, tarjetaFacturas)),
      columna('perdida', 'Vencida', plural(vencidas.length, 'factura', 'facturas'), suma(vencidas, 'falta'), null, lista('vencida', vencidasG, tarjetaFacturas)),
      columna('ganada', 'Cobrada', PERIODOS.find(([k]) => k === filtro.periodo)[1], cobrado, [zonaBoletas, resumenCobrado],
        sinDoc.length ? [el('p', { class: 'texto-chico' }, el('strong', {}, 'Falta la boleta'), el('br'), el('span', { class: 'texto-suave' }, 'Se cobraron sin boleta ni factura: súbela en la orden.')), lista('sindoc', sinDoc, tarjetaSinDoc)] : null)));

  // Anotar el seguimiento de una factura: próximo paso, cuándo, responsable y nota
  function anotar(f) {
    const actual = f.responsable ?? '';
    const ops = resp.map((u) => [u.user_id, u.nombre]);
    if (!ops.some(([id]) => id === actual)) ops.unshift(['', 'Sin responsable']);
    abrirFormulario({
      titulo: `Cobro de la factura ${f.numero}`,
      mensaje: `${f.cliente_nombre ?? ''} · ${dinero(f.total)}${f.fecha_pago_estimada ? ` · vence el ${fechaCorta(f.fecha_pago_estimada)}` : ''}${f.s.fecha_anotada ? ` · seguir el ${fechaCorta(f.s.fecha_anotada)}` : ''}`,
      campos: [
        { id: 'paso', etiqueta: 'Próximo paso', valor: f.s.paso ?? '', sugerencias: ['Confirmar fecha de pago', 'Llamar para cobrar', 'Mandar la factura de nuevo', 'Pedir comprobante de pago', 'Hablar con el encargado de pagos'] },
        { id: 'cuando', etiqueta: 'Cuándo', opciones: [['1', 'Mañana'], ['3', 'En 3 días'], ['7', 'En una semana'], ['15', 'En 15 días'], ['30', 'En un mes']], valor: '3' },
        { id: 'responsable', etiqueta: 'Responsable', opciones: ops, valor: ops.some(([id]) => id === actual) ? actual : '' },
        { id: 'nota', etiqueta: 'Nota (opcional)', tipo: 'textarea', valor: f.s.nota ?? '', ayuda: 'Ej.: dijo que paga el viernes.' },
      ],
      textoGuardar: 'Anotar',
      alGuardar: async (v) => {
        if (!v.paso?.trim()) throw new Error('Escribe el próximo paso.');
        const fila = { factura_id: f.id, empresa_id: e, paso: v.paso.trim(), fecha: sumarDias(hoyISO(), Number(v.cuando)), responsable: v.responsable || null, nota: v.nota?.trim() || null };
        const { error } = await ctx.api.from('cot_cobro_seguimiento').upsert(fila, { onConflict: 'factura_id' });
        if (error) throw new Error(error.message);
        avisar('Anotado.');
        ctx.refrescar();
      },
    });
  }
}
