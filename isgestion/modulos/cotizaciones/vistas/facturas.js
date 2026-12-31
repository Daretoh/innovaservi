// Cotizaciones → Facturas (007, 2026-11-03): registro de facturas como la planilla "Control de facturas" de IS
// Performance: N° de factura y su cotización al lado, emisión, pago estimado y real, ejecución, OC u orden de servicio,
// cliente, detalle, estado de pago, neto, IVA y total, y los respaldos (factura, OC, comprobante) con botón para subir
// lo que falta. Filtros por estado, cliente, año y "sin respaldo"; totales y Excel. La fila abre la factura.
// Busca también por patente y RUT. Arriba, los vehículos que pidieron factura y falta registrarla (008).
import { el } from '../../../core/ui/dom.js?v=d450de3c';
import { icono } from '../../../core/ui/iconos.js?v=d450de3c';
import { boton } from '../../../core/ui/tabla.js?v=d450de3c';
import { avisar } from '../../../core/ui/aviso.js?v=d450de3c';
import { dinero, fechaLarga, hoyISO, diaLocal, sumarDias } from '../../../core/ui/formato.js?v=d450de3c';
import { normalizar } from '../../../core/ui/combo.js?v=d450de3c';
import { urlFirmada } from '../../../core/adjuntos.js?v=d450de3c';
import { numeroTexto, nombreTercero, verPatente, IVA } from '../datos.js?v=d450de3c';
import { totales } from '../../taller/datos.js?v=d450de3c';
import { enTrozos } from '../costos-orden.js?v=d450de3c';
import { ordenesExternas } from '../../taller/vistas/cobros.js?v=d450de3c';
import { estadoPago, ESTADOS_PAGO, RESPALDOS, formFactura, formPago, anularPago, eliminarFactura, subirRespaldo } from '../facturas.js?v=d450de3c';
import { formEmitir, anularConNota } from '../emitir.js?v=d450de3c';
import { panelEmitidas, verEmitida, traerEmitidas } from '../emitidas.js?v=d450de3c';
import { NOMBRE_DTE } from '../../../core/dte.js?v=d450de3c';
import { nombreFactura, conNombre, verFactura } from '../descargar.js?v=d450de3c';

const filtro = { estado: 'todas', cliente: '', anio: '', sinRespaldo: false, buscar: '' };
const fecha = (d) => (d ? fechaLarga(d) : '');
const diasEntre = (a, b) => Math.round((new Date(`${b}T12:00`) - new Date(`${a}T12:00`)) / 864e5);
// N° como número para el orden correlativo (el N° se guarda como texto)
const nFolio = (n) => { const x = parseInt(String(n ?? '').replace(/\D/g, ''), 10); return Number.isFinite(x) ? x : -1; };

// Órdenes del taller que se pueden facturar: sin cobrar, sin anular, sin cierre ni cuenta corriente y sin cotización
const SELECT_OT = 'id, numero, estado, cobrado, doc_tipo, tipo_venta, descuento, abono, tercero_id, factura_tercero_id, termino_at, entregado_at, cobrado_at, modo_pago, tal_vehiculos(patente, marca, modelo), terceros(razon_social, nombre_fantasia), tal_orden_servicios(nombre, precio, orden)';
const sinSignos = (t) => normalizar(t).replace(/[^a-z0-9ñ ]/g, '');
const limpioRut = (r) => String(r ?? '').replace(/[^0-9kK]/g, '').toUpperCase();

export default async function vista(ctx) {
  const e = ctx.empresa.id;
  const hoy = hoyISO();
  const verTaller = ctx.puede('taller', 'ver');
  const crear = ctx.puede('cotizaciones', 'crear');
  // El SII (~6 s) se pide ya, mientras se cargan las tablas; el panel de abajo lo usa al armarse
  const siiPrevio = crear ? traerEmitidas(ctx) : null;
  const [rf, rc, rt, ro, rco, rd] = await Promise.all([
    ctx.api.from('cot_facturas').select('*').eq('empresa_id', e).is('deleted_at', null).order('fecha_emision', { ascending: false }).order('numero', { ascending: false }).limit(5000),
    // Cotizaciones enviadas o aceptadas (para ligar una factura nueva y mostrar su N°)
    ctx.api.from('cot_cotizaciones').select('*, cot_grupos(*), cot_lineas(*)').eq('empresa_id', e).is('deleted_at', null).is('madre_id', null).in('estado', ['enviada', 'aceptada'])
      .order('numero', { ascending: false }).limit(1000),
    ctx.api.from('terceros').select('id, razon_social, nombre_fantasia, rut, giro, direccion').eq('empresa_id', e).is('deleted_at', null).contains('tipo', ['cliente']).order('razon_social').limit(5000),
    verTaller ? ctx.api.from('tal_ordenes').select(SELECT_OT).eq('empresa_id', e).eq('cobrado', false).eq('tipo_venta', 'normal').in('estado', ['espera', 'proceso', 'terminado', 'entregado']).order('numero', { ascending: false }).limit(500) : Promise.resolve({ data: [] }),
    // Cobradas en el taller (último año): la factura de la TUU se trae del SII después del cobro (2026-11-18)
    verTaller ? ctx.api.from('tal_ordenes').select(SELECT_OT).eq('empresa_id', e).eq('cobrado', true).eq('tipo_venta', 'normal').neq('estado', 'anulada')
      .gte('cobrado_at', `${sumarDias(hoy, -365)}T00:00:00`).order('numero', { ascending: false }).limit(800) : Promise.resolve({ data: [] }),
    // Documentos emitidos desde ISgestión con OpenFactura (Núcleo 021): facturas, notas de crédito y pruebas
    ctx.api.from('dte_documentos').select('id, prueba, tipo, folio, estado, error, fecha, razon_social, total, pdf_ruta, xml_ruta, cot_factura_id, created_at')
      .eq('empresa_id', e).eq('sentido', 'emitido').eq('origen', 'isgestion').order('created_at', { ascending: false }).limit(500),
  ]);
  if (rf.error) throw rf.error;
  if (rc.error) throw rc.error;
  const dtes = rd.data;
  const dteDe = new Map((dtes ?? []).filter((d) => !d.prueba && [33, 34].includes(d.tipo) && d.cot_factura_id && d.estado !== 'anulado').map((d) => [d.cot_factura_id, d]));
  const sueltas = (dtes ?? []).filter((d) => !d.prueba && [33, 34].includes(d.tipo) && d.estado === 'emitido' && !d.cot_factura_id);
  // Las emisiones de prueba se muestran solo mientras la empresa no haya emitido facturas reales
  const yaEmite = (dtes ?? []).some((d) => !d.prueba && [33, 34].includes(d.tipo) && d.folio);
  const pruebas = yaEmite ? [] : (dtes ?? []).filter((d) => d.prueba && d.estado !== 'pendiente').slice(0, 8);
  const facturas = rf.data.map((f) => ({ ...f, estado: estadoPago(f, hoy) }));
  const cots = rc.data ?? [];
  const numCot = new Map(cots.map((c) => [c.id, c]));
  const clientes = rt.data ?? [];
  const conFactura = new Set(facturas.map((f) => f.cotizacion_id).filter(Boolean));
  const porFacturar = cots.filter((c) => !conFactura.has(c.id));
  const editar = ctx.puede('cotizaciones', 'editar');
  const refrescar = () => ctx.refrescar();
  // Del SII (lo trae el panel de arriba): anuladas con nota de crédito y por registrar, para mostrarlas en la misma
  // lista, en su lugar del correlativo (pedido de Enzo, 2026-12-04)
  let sii = { anuladas: [], pendientes: [] };

  // Órdenes ligadas a una factura (también las ya cobradas) y órdenes disponibles para facturar
  const idsLigadas = facturas.map((f) => f.orden_id).filter(Boolean);
  const [ligadas, externas] = await Promise.all([
    verTaller && idsLigadas.length ? enTrozos((t) => ctx.api.from('tal_ordenes').select(SELECT_OT).in('id', t), idsLigadas) : [],
    ctx.puede('cierres', 'ver') ? ordenesExternas(ctx, ro.data ?? []) : new Map(),
  ]);
  const ordenDe = new Map(ligadas.map((o) => [o.id, o]));
  const conCot = new Set(cots.flatMap((c) => c.cot_grupos.map((g) => g.orden_id)).filter(Boolean));
  const ligadasIds = new Set(idsLigadas);
  const armarOrden = (o) => {
    const v = o.tal_vehiculos; const t = totales(o, o.tal_orden_servicios);
    const auto = [v?.marca, v?.modelo].filter(Boolean).join(' ');
    return { id: o.id, numero: o.numero, neto: t.neto, total: t.neto + Math.round(t.neto * IVA), tercero: o.factura_tercero_id ?? o.tercero_id ?? '', pedida: !!o.factura_tercero_id, estado: o.estado,
      patente: v?.patente ?? '', auto, cliente: nombreTercero(clientes.find((c) => c.id === o.factura_tercero_id)) || nombreTercero(o.terceros),
      cobrado: !!o.cobrado, cobradoFecha: o.cobrado ? diaLocal(o.cobrado_at) : null, modo: o.modo_pago,
      servicios: [...(o.tal_orden_servicios ?? [])].sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0)).map((s) => ({ nombre: s.nombre, precio: Number(s.precio) || 0 })), bruto: t.bruto,
      fecha: diaLocal(o.termino_at ?? o.entregado_at) || '', detalle: [auto, verPatente(v?.patente)].filter(Boolean).join(' · '),
      texto: `${verPatente(v?.patente) || 'S/P'} · ${auto || 'Vehículo'} · N° ${o.numero} · ${nombreTercero(o.terceros) || 'Sin cliente'}` };
  };
  const ordenes = (ro.data ?? []).filter((o) => !ligadasIds.has(o.id) && !externas.has(o.id) && !conCot.has(o.id)).map(armarOrden);
  const pedidas = ordenes.filter((o) => o.pedida);
  // Para ligar una factura del SII: también las órdenes ya cobradas (sin factura ni cotización)
  const ligables = [...ordenes, ...(rco.data ?? []).filter((o) => !ligadasIds.has(o.id) && !conCot.has(o.id)).map(armarOrden)];
  const abrir = (f) => (editar ? formFactura(ctx, { f, cotizaciones: porFacturar, clientes, ordenes, alGuardar: refrescar }) : null);

  // Filtros
  const nombreCliente = (f) => f.cliente_nombre || nombreTercero(clientes.find((t) => t.id === f.tercero_id)) || '';
  const faltan = (f) => RESPALDOS.filter(([k]) => (k !== 'pago_archivo' || f.fecha_pago) && (k !== 'oc_archivo' || f.oc_numero) && !f[k]);
  const anios = [...new Set(facturas.map((f) => f.fecha_emision.slice(0, 4)))].sort().reverse();
  // Texto donde se busca: N°, OC, cliente, RUT, detalle, cotización y patentes (de la orden y de la cotización)
  const textoBusqueda = new Map(facturas.map((f) => {
    const c = numCot.get(f.cotizacion_id); const o = ordenDe.get(f.orden_id);
    return [f.id, sinSignos([f.numero, f.oc_numero, nombreCliente(f), clientes.find((t) => t.id === f.tercero_id)?.rut, f.detalle, c ? numeroTexto(c.numero) : '', o ? `${o.tal_vehiculos?.patente ?? ''} ${o.numero}` : '', ...(c?.cot_grupos ?? []).flatMap((g) => [g.patente, g.titulo])].filter(Boolean).join(' '))];
  }));
  const palabras = () => sinSignos(filtro.buscar).split(/\s+/).filter(Boolean);
  const coincide = (texto) => palabras().every((w) => texto.includes(w));
  const calcular = () => {
    const base = facturas.filter((f) => (!filtro.cliente || (f.tercero_id ?? `t:${f.cliente_nombre}`) === filtro.cliente)
      && (!filtro.anio || f.fecha_emision.startsWith(filtro.anio))
      && (!filtro.sinRespaldo || faltan(f).length)
      && coincide(textoBusqueda.get(f.id)));
    const filas = base.filter((f) => filtro.estado === 'todas' || (filtro.estado === 'por_cobrar' ? f.estado !== 'pagada' : f.estado === filtro.estado))
      .sort((a, b) => nFolio(b.numero) - nFolio(a.numero) || String(b.fecha_emision).localeCompare(String(a.fecha_emision)));
    // Las del SII que no están en Facturas: solo en "Todas" y con los mismos filtros (cliente por RUT)
    const rutCli = filtro.cliente && !filtro.cliente.startsWith('t:') ? limpioRut(clientes.find((t) => t.id === filtro.cliente)?.rut) : null;
    const delSii = filtro.estado !== 'todas' || filtro.sinRespaldo || (filtro.cliente && !rutCli) ? []
      : [...sii.anuladas.map((x) => ({ ...x, tipo: 'anulada' })), ...sii.pendientes.map((d) => ({ d, tipo: 'pendiente' }))]
        .filter(({ d, nc }) => (!rutCli || limpioRut(d.rut) === rutCli) && (!filtro.anio || String(d.fecha).startsWith(filtro.anio))
          && coincide(sinSignos([d.folio, d.razon, d.rut, nc ? `nc ${nc.folio}` : ''].filter(Boolean).join(' '))));
    return { base, filas, delSii };
  };
  const suma = (lista, k = 'total') => lista.reduce((s, f) => s + Number(f[k] || 0), 0);

  // Celdas
  const verArchivo = async (ruta, nombre = null) => { try { window.open(conNombre(await urlFirmada(ctx.api, ruta, 300), nombre), '_blank', 'noopener'); } catch (err) { avisar(err.message, 'error'); } };
  const nombreDe = (f, tipo, ruta) => nombreFactura(f, { cot: numCot.get(f.cotizacion_id), patente: ordenDe.get(f.orden_id)?.tal_vehiculos?.patente, tipo, ruta });
  const TIPO_RESPALDO = { archivo: 'factura', oc_archivo: 'oc', pago_archivo: 'pago' };
  const corto = (n) => (n === 'Comprobante de pago' ? 'Pago' : n === 'Factura' ? 'Fac.' : n);
  const respaldos = (f) => el('div', { class: 'fac-respaldos' }, RESPALDOS.map(([k, n]) => {
    if (f[k]) return el('button', { type: 'button', class: 'fac-respaldo fac-ok', title: `Ver ${n.toLowerCase()}`, onclick: (ev) => { ev.stopPropagation(); if (k === 'archivo' && dteDe.get(f.id)?.xml_ruta) verFactura(ctx, f, { cot: numCot.get(f.cotizacion_id), xmlRuta: dteDe.get(f.id).xml_ruta, nombre: nombreDe(f, 'factura', f[k]) }); else verArchivo(f[k], nombreDe(f, TIPO_RESPALDO[k], f[k])); } }, corto(n));
    const falta = (k !== 'pago_archivo' || f.fecha_pago) && (k !== 'oc_archivo' || f.oc_numero);
    if (!falta || !editar) return null;
    return el('button', { type: 'button', class: 'fac-respaldo fac-falta', title: `Subir ${n.toLowerCase()}`, onclick: (ev) => { ev.stopPropagation(); subirRespaldo(ctx, f, k, { alGuardar: refrescar }); } }, icono('mas', { tam: 12 }), corto(n));
  }));
  const estado = (f) => {
    const [, n, chip] = ESTADOS_PAGO.find(([k]) => k === f.estado);
    const atraso = f.estado === 'vencida' ? diasEntre(f.fecha_pago_estimada, hoy) : null;
    return el('div', { class: 'fac-estado' }, el('span', { class: `chip ${chip}` }, n, atraso ? ` · ${atraso} d` : ''),
      editar && f.estado !== 'pagada' ? boton('Pagar', { icono: 'dinero', class: 'boton boton-secundario boton-chico', onclick: (ev) => { ev.stopPropagation(); formPago(ctx, f, { alGuardar: refrescar }); } }) : null);
  };
  const cot = (f) => {
    const c = numCot.get(f.cotizacion_id);
    if (!f.cotizacion_id) return el('span', { class: 'texto-suave' }, '—');
    return el('a', { href: ctx.ruta('cotizaciones.editor', { id: f.cotizacion_id }), onclick: (ev) => ev.stopPropagation() }, c ? numeroTexto(c.numero) : 'Ver');
  };
  const num = (n) => el('td', { class: 'num' }, dinero(n));
  const celdaCliente = (f) => {
    const o = ordenDe.get(f.orden_id);
    return el('td', { class: 'fac-cliente' }, el('strong', {}, nombreCliente(f)),
      o ? el('a', { class: 'fac-orden', href: ctx.ruta('taller.orden', { id: o.id }), onclick: (ev) => ev.stopPropagation(), title: 'Ver la orden' }, `${verPatente(o.tal_vehiculos?.patente) || 'S/P'} · N° ${o.numero}`) : null,
      f.detalle ? el('span', { class: 'fac-detalle', title: f.detalle }, f.detalle) : null);
  };
  const celdaNumero = (f) => {
    const d = dteDe.get(f.id);
    return el('td', {}, el('strong', {}, f.numero),
      d ? el('span', { class: 'chip chip-ok fac-sii', title: 'Emitida en el SII desde ISgestión' }, 'SII') : null,
      d?.xml_ruta ? el('button', { type: 'button', class: 'fac-respaldo fac-ok', title: 'Ver el XML del SII', onclick: (ev) => { ev.stopPropagation(); verArchivo(d.xml_ruta, nombreDe(f, 'xml', d.xml_ruta)); } }, 'XML') : null,
      d?.xml_ruta && f.archivo ? el('button', { type: 'button', class: 'fac-respaldo fac-ok', title: 'Ver el PDF original de OpenFactura', onclick: (ev) => { ev.stopPropagation(); verArchivo(f.archivo, nombreDe(f, 'factura', f.archivo)); } }, 'Original') : null);
  };
  const fila = (f) => el('tr', { class: `fila-enlace fac-${f.estado}`, title: editar ? 'Abrir factura' : null, onclick: () => abrir(f) },
    celdaNumero(f), el('td', {}, cot(f)),
    el('td', { class: 'fac-fecha' }, fecha(f.fecha_emision)), el('td', { class: 'fac-fecha' }, fecha(f.fecha_pago_estimada)),
    el('td', { class: `fac-fecha${f.fecha_pago ? ' fac-pagado' : ''}` }, f.fecha_pago ? fecha(f.fecha_pago) : el('span', { class: 'texto-suave' }, '—')),
    el('td', { class: 'fac-fecha' }, fecha(f.fecha_ejecucion)),
    el('td', { class: 'fac-oc' }, f.oc_numero ?? el('span', { class: 'texto-suave' }, 'N/A')),
    celdaCliente(f),
    el('td', {}, estado(f)), num(f.neto), num(f.iva), el('td', { class: 'num' }, el('strong', {}, dinero(f.total))),
    el('td', {}, respaldos(f)));

  // Fila de una factura del SII que no está en Facturas: anulada (tachada, en rojo, con su nota) o por registrar (arriba)
  const vacia = () => el('td', { class: 'texto-suave' }, '—');
  const filaSii = ({ d, nc, tipo }) => {
    const anulada = tipo === 'anulada';
    const tachar = (t) => (anulada ? el('span', { class: 'emi-tachado' }, t) : t);
    const ver = (doc, t) => boton(t, { icono: 'ojo', class: 'boton boton-secundario boton-chico', onclick: (ev) => { ev.stopPropagation(); verEmitida(ctx, doc); } });
    return el('tr', { class: anulada ? 'emi-anulada' : 'emi-por-registrar' },
      el('td', {}, el('strong', { class: anulada ? 'emi-tachado' : null }, d.folio)),
      vacia(), el('td', { class: 'fac-fecha' }, fecha(d.fecha)), vacia(), vacia(), vacia(), vacia(),
      el('td', { class: 'fac-cliente' }, el('strong', {}, d.razon ?? 'Sin nombre'), el('span', { class: 'fac-detalle' }, d.rut ?? '')),
      el('td', {}, anulada
        ? el('div', { class: 'fac-estado' }, el('span', { class: 'chip emi-chip-nc', title: `Nota de crédito del ${fecha(nc.fecha)} por ${dinero(nc.total)}` }, `Anulada · NC N° ${nc.folio}`))
        : el('div', { class: 'fac-estado' }, el('span', { class: 'chip chip-pend', title: 'Está en el SII y falta registrarla: arriba, en Facturas emitidas en el SII' }, 'Por registrar'))),
      el('td', { class: 'num' }, tachar(dinero(d.neto + (d.exento ?? 0)))), el('td', { class: 'num' }, tachar(dinero(d.iva))),
      el('td', { class: 'num' }, el('strong', {}, tachar(dinero(d.total)))),
      el('td', {}, el('div', { class: 'ban-acciones-fila' }, ver(d, 'Factura'), anulada ? ver(nc, 'Nota') : null)));
  };

  const columnas = ['N° fac.', 'Cot.', 'Emisión', 'Pago est.', 'Pago real', 'Ejecución', 'OC', 'Cliente', 'Estado', 'Neto', 'IVA', 'Total', 'Respaldos'];
  // Todas en el correlativo: las de Facturas y las del SII que no están (anuladas y por registrar), por N° de mayor a menor
  const tablaDe = (filas, delSii = []) => el('div', { class: 'tabla-contenedor fac-tabla' },
    el('table', { class: 'tabla' },
      el('thead', {}, el('tr', {}, columnas.map((c, i) => el('th', { class: i >= 9 && i <= 11 ? 'num' : null }, c)))),
      el('tbody', {}, filas.length || delSii.length ? [...filas.map((f) => ({ n: nFolio(f.numero), tr: () => fila(f) })), ...delSii.map((x) => ({ n: x.d.folio, tr: () => filaSii(x) }))]
        .sort((a, b) => b.n - a.n).map((x) => x.tr()) : el('tr', {}, el('td', { colspan: columnas.length, class: 'tabla-vacia' }, icono('carpeta', { tam: 28 }),
        facturas.length ? 'Ninguna factura coincide con los filtros.' : 'Todavía no hay facturas. Registra la primera con "Nueva factura".'))),
      filas.length ? el('tfoot', {}, el('tr', {}, el('th', { colspan: 9 }, `Total (${filas.length}${delSii.some((x) => x.tipo === 'anulada') ? ', sin las anuladas' : ''})`), el('th', { class: 'num' }, dinero(suma(filas, 'neto'))),
        el('th', { class: 'num' }, dinero(suma(filas, 'iva'))), el('th', { class: 'num' }, dinero(suma(filas))), el('th', {}))) : null));

  // Vehículos que pidieron factura y todavía no la tienen
  const bandaPedidas = () => {
    const lista = pedidas.filter((o) => coincide(sinSignos(`${o.texto} ${o.cliente}`)));
    if (!lista.length) return null;
    return el('div', { class: 'ficha doc-grupo fac-por-facturar' },
      el('h2', {}, `Pidieron factura y falta registrarla (${lista.length})`),
      lista.map((o) => el('div', { class: 'doc-fila' },
        el('span', { class: 'doc-nombre' }, el('strong', {}, `${verPatente(o.patente) || 'S/P'} · ${o.auto || 'Vehículo'}`),
          el('span', { class: 'texto-suave texto-chico' }, `${o.cliente} · N° ${o.numero} · ${dinero(o.total)} con IVA · ${o.estado === 'entregado' ? 'Ya entregado' : 'No se entrega hasta el pago'}`)),
        crear ? el('div', { class: 'listado-acciones' },
          boton('Emitir factura', { icono: 'documento', tipo: 'primario', onclick: () => formEmitir(ctx, { orden: o, cotizaciones: porFacturar, clientes, ordenes, alGuardar: refrescar }) }),
          boton('Registrar a mano', { icono: 'mas', onclick: () => formFactura(ctx, { orden: o, cotizaciones: porFacturar, clientes, ordenes, alGuardar: refrescar }) })) : null)));
  };

  // Emitidas en el SII que no quedaron en Facturas (se cortó algo al registrar) y últimas pruebas
  const verDoc = (d) => (d.pdf_ruta ? boton('PDF', { icono: 'documento', class: 'boton boton-secundario boton-chico', onclick: () => verArchivo(d.pdf_ruta) }) : null);
  const bandaDte = () => [
    sueltas.length ? el('div', { class: 'ficha doc-grupo' },
      el('h2', {}, `Emitidas en el SII sin registrar en Facturas (${sueltas.length})`),
      el('p', { class: 'texto-suave texto-chico' }, 'Regístralas con "Registrar a mano" usando el mismo número y sube el PDF.'),
      sueltas.map((d) => el('div', { class: 'doc-fila' }, el('span', { class: 'doc-nombre' }, el('strong', {}, `${NOMBRE_DTE[d.tipo]} N° ${d.folio}`),
        el('span', { class: 'texto-suave texto-chico' }, `${d.razon_social ?? ''} · ${fecha(d.fecha)} · ${dinero(d.total)}`)), verDoc(d)))) : null,
    pruebas.length ? el('details', { class: 'ficha doc-grupo dte-pruebas' },
      el('summary', {}, `Emisiones de prueba (ambiente de desarrollo de OpenFactura, ${pruebas.length})`),
      el('p', { class: 'texto-suave texto-chico' }, 'Timbre simulado: no valen en el SII y no están en Facturas.'),
      pruebas.map((d) => el('div', { class: 'doc-fila' }, el('span', { class: 'doc-nombre' }, el('strong', {}, `${NOMBRE_DTE[d.tipo] ?? d.tipo}${d.folio ? ` N° ${d.folio}` : ''}`),
        el('span', { class: 'texto-suave texto-chico' }, d.estado === 'error' ? `No se emitió: ${d.error ?? ''}` : `${d.razon_social ?? ''} · ${fecha(d.fecha)} · ${dinero(d.total)}${d.estado === 'anulado' ? ' · anulada' : ''}`)),
        el('div', { class: 'listado-acciones' }, verDoc(d),
          editar && [33, 34].includes(d.tipo) && d.estado === 'emitido' ? boton('Anular', { class: 'boton boton-secundario boton-chico', onclick: () => anularConNota(ctx, { numero: d.folio, total: d.total }, d, { alGuardar: refrescar }) }) : null)))) : null,
  ].filter(Boolean);

  // Lo que cambia con los filtros se repinta sin recargar ni perder el cursor del buscador
  const zona = el('div', { class: 'fac-zona' });
  const segmentoDe = (base) => el('div', { class: 'segmento', role: 'group', 'aria-label': 'Estado de pago' },
    [['todas', 'Todas'], ['por_cobrar', 'Por cobrar'], ['vencida', 'Vencidas'], ['pagada', 'Pagadas']].map(([k, n]) => {
      const lista = k === 'todas' ? base : k === 'por_cobrar' ? base.filter((f) => f.estado !== 'pagada') : base.filter((f) => f.estado === k);
      return el('button', { type: 'button', 'aria-pressed': String(filtro.estado === k), onclick: () => { filtro.estado = k; pintar(); } }, `${n} (${lista.length})`);
    }));
  const resumenDe = (base) => {
    const porCobrar = base.filter((f) => f.estado !== 'pagada');
    const vencidas = base.filter((f) => f.estado === 'vencida');
    const pagadas = base.filter((f) => f.estado === 'pagada');
    const sinResp = base.filter((f) => faltan(f).length).length;
    const ocSinFactura = porFacturar.filter((c) => c.oc_numero || c.oc_fecha).length;
    return el('div', { class: 'resumen-chips' },
      el('span', { class: 'chip chip-prox' }, `Por cobrar: ${dinero(suma(porCobrar))} (${porCobrar.length})`),
      vencidas.length ? el('span', { class: 'chip chip-venc' }, `Vencido: ${dinero(suma(vencidas))} (${vencidas.length})`) : null,
      el('span', { class: 'chip chip-ok' }, `Pagado: ${dinero(suma(pagadas, 'pago_monto'))} (${pagadas.length})`),
      sinResp ? el('span', { class: 'chip chip-pend' }, `Respaldos por subir: ${sinResp}`) : null,
      ocSinFactura ? el('span', { class: 'chip chip-pend' }, `Cotizaciones con OC sin factura: ${ocSinFactura}`) : null);
  };
  function pintar() {
    const { base, filas, delSii } = calcular();
    zona.replaceChildren(...[bandaPedidas(), ...bandaDte(), el('div', { class: 'fac-estados' }, segmentoDe(base), resumenDe(base)), tablaDe(filas, delSii)].filter(Boolean));
  }

  const sel = (opciones, valor, etiqueta, al) => { const s = el('select', { class: 'campo campo-filtro', 'aria-label': etiqueta }, opciones.map(([v, t]) => el('option', { value: v, selected: v === valor }, t))); s.addEventListener('change', () => al(s.value)); return s; };
  const opcionesCliente = [...new Map(facturas.map((f) => [f.tercero_id ?? `t:${f.cliente_nombre}`, nombreCliente(f)])).entries()].sort((a, c) => a[1].localeCompare(c[1]));
  const buscador = el('input', { class: 'campo campo-filtro', type: 'search', placeholder: 'Patente, N° factura, OC, cotización, cliente, RUT…', value: filtro.buscar, 'aria-label': 'Buscar' });
  buscador.addEventListener('input', () => { filtro.buscar = buscador.value; clearTimeout(buscador.t); buscador.t = setTimeout(pintar, 150); });

  const excel = async (ev) => {
    const btn = ev.currentTarget; btn.disabled = true;
    const { filas } = calcular();
    try {
      const { exportarExcel } = await import('../../../core/excel.js?v=d450de3c');
      await exportarExcel(ctx, {
        titulo: 'Control de facturas', subtitulo: [filtro.anio || 'Todos los años', `${filas.length} facturas`].join(' · '), nombre: 'control-facturas',
        columnas: ['N° factura', 'Cotización', { t: 'Emisión', tipo: 'fecha' }, { t: 'Pago estimado', tipo: 'fecha' }, { t: 'Pago real', tipo: 'fecha' }, { t: 'Ejecución', tipo: 'fecha' },
          'OC / orden de servicio', 'Cliente', 'Vehículo', 'Detalle de trabajos', 'Estado de pago', { t: 'Neto', tipo: 'dinero' }, { t: 'IVA', tipo: 'dinero' }, { t: 'Total', tipo: 'dinero' }, { t: 'Pagado', tipo: 'dinero' }],
        filas: filas.map((f) => [f.numero, numCot.get(f.cotizacion_id) ? numeroTexto(numCot.get(f.cotizacion_id).numero) : '', f.fecha_emision, f.fecha_pago_estimada ?? '', f.fecha_pago ?? '',
          f.fecha_ejecucion ?? '', f.oc_numero ?? 'N/A', nombreCliente(f), verPatente(ordenDe.get(f.orden_id)?.tal_vehiculos?.patente), f.detalle ?? '', ESTADOS_PAGO.find(([k]) => k === f.estado)[1],
          Number(f.neto), Number(f.iva), Number(f.total), f.pago_monto ? Number(f.pago_monto) : null]),
        total: ['TOTAL', '', '', '', '', '', '', '', '', '', '', suma(filas, 'neto'), suma(filas, 'iva'), suma(filas), suma(filas, 'pago_monto')],
      });
    } catch (err) { avisar(err.message, 'error'); } finally { btn.disabled = false; }
  };

  pintar();
  return el('section', { class: 'listado' },
    el('header', { class: 'listado-cabecera' }, el('h1', {}, 'Facturas'),
      el('div', { class: 'listado-acciones' },
        ctx.puede('cotizaciones', 'exportar') && facturas.length ? boton('Excel', { icono: 'descargar', onclick: excel }) : null,
        crear ? boton('Registrar a mano', { icono: 'mas', onclick: () => formFactura(ctx, { cotizaciones: porFacturar, clientes, ordenes, alGuardar: refrescar }) }) : null,
        // Emitir desde ISgestión: para los cierres (las demás las hace la máquina y se traen del SII)
        crear ? boton('Emitir factura (cierres)', { icono: 'documento', onclick: () => formEmitir(ctx, { cotizaciones: porFacturar, clientes, ordenes, alGuardar: refrescar }) }) : null)),
    crear ? panelEmitidas(ctx, { cotizaciones: porFacturar, clientes, ordenes: ligables, alGuardar: refrescar, alSii: (x) => { sii = x; pintar(); }, previa: siiPrevio }) : null,
    el('div', { class: 'listado-acciones fac-filtros' },
      el('label', { class: 'buscador' }, icono('buscar', { tam: 16 }), buscador),
      sel([['', 'Todos los clientes'], ...opcionesCliente], filtro.cliente, 'Cliente', (v) => { filtro.cliente = v; pintar(); }),
      sel([['', 'Todos los años'], ...anios.map((a) => [a, a])], filtro.anio, 'Año', (v) => { filtro.anio = v; pintar(); }),
      el('label', { class: 'casilla' }, el('input', { type: 'checkbox', checked: filtro.sinRespaldo, onchange: (ev) => { filtro.sinRespaldo = ev.target.checked; pintar(); } }), 'Solo con respaldos por subir')),
    zona,
    editar ? el('p', { class: 'texto-suave texto-chico' }, 'Toca una factura para editarla. En Respaldos, lo verde se abre y lo gris con + se sube (la OC solo si tiene número; el comprobante, cuando está pagada).') : null,
    editar ? el('div', { class: 'listado-acciones' }, ...accionesFila(ctx, facturas, refrescar, dteDe)) : null);
}

// Anular pago y eliminar quedan en un menú aparte (poco frecuentes): se elige la factura por número
function accionesFila(ctx, facturas, refrescar, dteDe) {
  const pagadas = facturas.filter((f) => f.fecha_pago);
  const elegir = (titulo, lista, accion) => import('../../../core/ui/modal.js?v=d450de3c').then(({ abrirFormulario }) => abrirFormulario({
    titulo, textoGuardar: 'Seguir', campos: [{ id: 'f', etiqueta: 'Factura', requerido: true, opciones: [['', 'Elegir…'], ...lista.map((f) => [f.id, `N° ${f.numero} · ${f.cliente_nombre ?? ''} · ${dinero(f.total)}`])] }],
    alGuardar: (v) => { const f = lista.find((x) => x.id === v.f); if (f) setTimeout(() => accion(ctx, f, { alGuardar: refrescar }), 50); },
  }));
  return [
    pagadas.length ? boton('Anular un pago', { onclick: () => elegir('Anular un pago', pagadas, anularPago) }) : null,
    ctx.puede('cotizaciones', 'eliminar') && facturas.length ? boton('Eliminar una factura', { icono: 'basura', onclick: () => elegir('Eliminar una factura', facturas.filter((f) => !f.fecha_pago && !dteDe.has(f.id)), eliminarFactura) }) : null,
    // Emitidas en el SII: se anulan con nota de crédito (Cotizaciones 010 impide eliminarlas)
    facturas.some((f) => dteDe.has(f.id) && !f.fecha_pago) ? boton('Anular con nota de crédito', { icono: 'documento', onclick: () => elegir('Anular con nota de crédito', facturas.filter((f) => dteDe.has(f.id) && !f.fecha_pago), (c, f, o) => anularConNota(c, f, dteDe.get(f.id), o)) }) : null,
  ];
}
