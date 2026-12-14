// Cierre de mes guiado (2026-12-14, pedido de Enzo para preparar la renta de abril 2027): los pasos que dejan un mes
// listo para la contadora, cada uno en verde o rojo con lo que falta y un enlace para resolverlo:
//   1. Bandeja de compras vacía · 2. Cuadre con el SII (compras y ventas) · 3. Recurrentes del mes cargados ·
//   4. Pagos al día (gastos hasta fin de mes sin pagar) · 5. Respaldo (gastos del mes sin archivo).
// Al final "Cerrar el mes" usa el mismo cierre de Resultados (fin_cierres, Costos 006): guarda la foto del Estado de
// resultados y bloquea montos, fechas y categorías del mes. Arriba, el año con cada mes cerrado o abierto, y un Excel
// del mes para la contadora. Cerrar y reabrir piden costos.aprobar; el cuadre del SII también.
import { el } from '../../../core/ui/dom.js?v=f1fd6ab';
import { icono } from '../../../core/ui/iconos.js?v=f1fd6ab';
import { boton } from '../../../core/ui/tabla.js?v=f1fd6ab';
import { avisar } from '../../../core/ui/aviso.js?v=f1fd6ab';
import { dinero, hoyISO, nombreMes, moverMes, fechaLarga, diaLocal, rangoMes } from '../../../core/ui/formato.js?v=f1fd6ab';
import { abrirFormulario } from '../../../core/ui/modal.js?v=f1fd6ab';
import { tocaEnMes, nombreDoc, nombreTercero } from '../datos.js?v=f1fd6ab';

const MES_CORTO = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
// A principio de mes se cierra el anterior (como el Cuadre SII)
const mesPorDefecto = () => { const h = hoyISO(); return Number(h.slice(8, 10)) <= 15 ? moverMes(h.slice(0, 7), -1) : h.slice(0, 7); };
const estado = { mes: mesPorDefecto() };
const cuantos = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

function cargarCss() {
  if (document.getElementById('costos-cierre-css')) return;
  document.head.append(el('link', { id: 'costos-cierre-css', rel: 'stylesheet', href: new URL('../cierre.css?v=f1fd6ab', import.meta.url).href }));
}

export default async function vista(ctx) {
  cargarCss();
  const e = ctx.empresa.id;
  const mes = estado.mes;
  const { desde, hasta } = rangoMes(mes);
  const anio = mes.slice(0, 4);
  const aprueba = ctx.puede('costos', 'aprobar');

  const [cierres, bandeja, recs, delMes, porPagar, ters, cats] = await Promise.all([
    ctx.api.from('fin_cierres').select('*').eq('empresa_id', e).gte('periodo', `${anio}-01`).lte('periodo', `${anio}-12`),
    ctx.api.from('fin_bandeja').select('id, created_at').eq('empresa_id', e).eq('estado', 'pendiente'),
    ctx.api.from('fin_recurrentes').select('*').eq('empresa_id', e).eq('activo', true),
    ctx.api.from('fin_registros').select('id, tipo, fecha, concepto, categoria_id, tercero_id, doc_tipo, doc_numero, neto, iva, total, estado_pago, fecha_pago, vence, archivo, recurrente_id, periodo, remu_ref, declarable')
      .eq('empresa_id', e).is('deleted_at', null).gte('fecha', desde).lte('fecha', hasta).order('fecha'),
    // Por pagar hasta fin de mes: vence en el mes o antes; sin vencimiento, con fecha hasta fin de mes
    ctx.api.from('fin_registros').select('id, concepto, tercero_id, total, vence, fecha')
      .eq('empresa_id', e).eq('tipo', 'gasto').is('deleted_at', null).neq('estado_pago', 'pagado')
      .or(`vence.lte.${hasta},and(vence.is.null,fecha.lte.${hasta})`).order('vence', { nullsFirst: false }),
    ctx.api.from('terceros').select('id, rut, razon_social, nombre_fantasia').eq('empresa_id', e).is('deleted_at', null),
    ctx.api.from('fin_categorias').select('id, nombre').eq('empresa_id', e),
  ]);
  for (const r of [cierres, bandeja, recs, delMes, porPagar, ters, cats]) if (r.error) throw new Error(r.error.message);
  const tercero = new Map(ters.data.map((t) => [t.id, t]));
  const categoria = new Map(cats.data.map((c) => [c.id, c.nombre]));
  const cierreDe = new Map(cierres.data.map((c) => [c.periodo, c]));
  const cierre = cierreDe.get(mes);
  const gastos = delMes.data.filter((r) => r.tipo === 'gasto');

  // ---- Pasos
  // Los automáticos en $0 (capas gratis: Supabase, GitHub, Cloudflare) no se exigen
  const recFaltan = recs.data.filter((r) => tocaEnMes(r, mes) && !(r.autopago && !Number(r.monto)) && !delMes.data.some((g) => g.recurrente_id === r.id && g.periodo === mes));
  // Sin archivo: los gastos de sueldos (remu_ref) tienen su comprobante en Remuneraciones (Remuneraciones 023)
  const sinArchivo = gastos.filter((g) => !g.archivo && !g.remu_ref);
  const sinDocTrib = gastos.filter((g) => !g.remu_ref && (g.doc_tipo === 'sin' || g.doc_tipo === 'otro') && !g.declarable);
  const totalPorPagar = porPagar.data.reduce((s, r) => s + Number(r.total), 0);

  const lineaGasto = (r) => el('li', {}, el('a', { href: ctx.ruta('costos.registro', { id: r.id }) }, r.concepto),
    el('span', { class: 'texto-suave' }, ` · ${nombreTercero(tercero.get(r.tercero_id)) || 'sin proveedor'} · ${dinero(r.total)}${r.vence ? ` · vence ${fechaLarga(r.vence)}` : ''}`));
  const lista = (items, linea, max = 8) => items.length ? el('ul', { class: 'cie-lista' }, items.slice(0, max).map(linea),
    items.length > max ? el('li', { class: 'texto-suave' }, `y ${items.length - max} más`) : null) : null;

  const paso = (n, titulo, ok, resumen, { detalle = null, accion = null, estado: est = ok ? 'ok' : 'mal' } = {}) => el('li', { class: `cie-paso cie-${est}` },
    el('span', { class: 'cie-marca', 'aria-hidden': 'true' }, est === 'ok' ? icono('check', { tam: 16 }) : est === 'espera' ? icono('reloj', { tam: 16 }) : String(n)),
    el('div', { class: 'cie-cuerpo' },
      el('div', { class: 'cie-titulo' }, el('strong', {}, titulo), el('span', { class: `chip ${est === 'ok' ? 'chip-ok' : est === 'espera' ? 'chip-prox' : 'chip-venc'}` }, est === 'ok' ? 'Listo' : est === 'espera' ? 'No se puede revisar' : 'Falta')),
      el('p', { class: 'texto-chico' }, resumen), detalle, accion));

  const pasoSii = el('li', { class: 'cie-paso cie-espera' }, el('span', { class: 'cie-marca' }, icono('reloj', { tam: 16 })),
    el('div', { class: 'cie-cuerpo' }, el('div', { class: 'cie-titulo' }, el('strong', {}, 'Compras y ventas cuadradas con el SII')), el('p', { class: 'texto-chico texto-suave' }, 'Consultando el SII…')));
  const pasos = [
    paso(1, 'Bandeja de compras vacía', !bandeja.data.length,
      bandeja.data.length ? `${cuantos(bandeja.data.length, 'documento espera', 'documentos esperan')} en la Bandeja para cargarse o descartarse.` : 'No hay documentos esperando.',
      { accion: bandeja.data.length ? el('a', { class: 'boton boton-secundario boton-chico', href: ctx.ruta('costos.bandeja') }, 'Ir a la Bandeja') : null }),
    pasoSii,
    paso(3, 'Recurrentes del mes cargados', !recFaltan.length,
      recFaltan.length ? `${cuantos(recFaltan.length, 'gasto que se repite no está', 'gastos que se repiten no están')} cargado${recFaltan.length === 1 ? '' : 's'} en ${nombreMes(mes)}.` : `Todos los que tocan en ${nombreMes(mes)} están cargados.`,
      { detalle: lista(recFaltan, (r) => el('li', {}, r.concepto, r.autopago ? el('span', { class: 'texto-suave' }, ' · pago automático: falta el documento') : null)),
        accion: recFaltan.length ? el('a', { class: 'boton boton-secundario boton-chico', href: ctx.ruta('costos.recurrentes') }, 'Ir a Recurrentes') : null }),
    paso(4, 'Pagos al día', !porPagar.data.length,
      porPagar.data.length ? `${cuantos(porPagar.data.length, 'gasto sin marcar pagado', 'gastos sin marcar pagados')} hasta el ${fechaLarga(hasta)}, por ${dinero(totalPorPagar)}. Si ya se pagaron, márcalos (con la cartola del banco).` : 'Todo lo que vencía hasta fin de mes está pagado.',
      { detalle: lista(porPagar.data, lineaGasto), accion: porPagar.data.length ? el('a', { class: 'boton boton-secundario boton-chico', href: ctx.ruta('costos.pagos') }, 'Ir a Proveedores') : null }),
    paso(5, 'Respaldo de cada gasto', !sinArchivo.length,
      sinArchivo.length ? `${cuantos(sinArchivo.length, 'gasto del mes no tiene', 'gastos del mes no tienen')} la foto o PDF del documento.` : `Los ${gastos.length} gastos del mes tienen su documento adjunto.`,
      { detalle: el('div', {}, lista(sinArchivo, lineaGasto),
          sinDocTrib.length ? el('p', { class: 'texto-chico cie-nota' }, icono('alerta', { tam: 14 }), ` Para la renta: ${cuantos(sinDocTrib.length, 'gasto', 'gastos')} por ${dinero(sinDocTrib.reduce((s, g) => s + Number(g.total), 0))} sin factura ni boleta (comprobante u otro). Sin documento tributario no se aceptan como gasto: pide boleta o factura, o emite una boleta de prestación de servicios de terceros en el SII.`) : null),
        accion: sinArchivo.length ? el('a', { class: 'boton boton-secundario boton-chico', href: `${ctx.ruta('costos.registros')}` }, 'Ir a Gastos') : null }),
  ];
  // ---- Cierre
  const zonaCierre = el('div', { class: 'ficha doc-grupo cie-cerrar' });
  const futuro = mes >= hoyISO().slice(0, 7);
  let siiOk = null, cargandoSii = true;
  function actualizarCierre() {
    const faltan = pasos.filter((p) => p.classList.contains('cie-mal')).map((p) => p.querySelector('.cie-titulo strong').textContent);
    const espera = cargandoSii;
    if (cierre) {
      zonaCierre.replaceChildren(el('div', { class: 'cie-titulo' }, el('strong', {}, icono('candado', { tam: 16 }), ` ${nombreMes(mes)} está cerrado`),
        el('span', { class: 'texto-suave texto-chico' }, `el ${fechaLarga(diaLocal(cierre.cerrado_at))}`)),
        el('p', { class: 'texto-chico' }, 'Los gastos e ingresos del mes no cambian de monto, fecha ni categoría (marcar pagado sí se puede). Lo nuevo con fecha de este mes no se puede cargar: va al mes siguiente.'),
        aprueba ? boton('Reabrir el mes', { icono: 'editar', onclick: () => reabrir() }) : null);
      return;
    }
    zonaCierre.replaceChildren(
      el('div', { class: 'cie-titulo' }, el('strong', {}, futuro ? `${nombreMes(mes)} todavía no termina` : faltan.length ? `Faltan ${cuantos(faltan.length, 'paso', 'pasos')} para cerrar ${nombreMes(mes)}` : `${nombreMes(mes)} está listo para cerrar`)),
      el('p', { class: 'texto-chico' }, futuro ? 'Se cierra cuando termine el mes y estén todos los pasos.'
        : 'Al cerrar se guarda el Estado de resultados del mes y quedan fijos montos, fechas y categorías. Después, descarga el Excel y mándaselo a la contadora.'),
      aprueba && !futuro ? boton(faltan.length ? 'Cerrar igual' : 'Cerrar el mes', { icono: 'candado', class: faltan.length ? 'boton boton-secundario' : 'boton', disabled: espera, onclick: () => cerrar(faltan) }) : null,
      !aprueba ? el('p', { class: 'texto-suave texto-chico' }, 'Cerrar el mes lo hace quien aprueba en Costos.') : null);
  }
  const cerrar = (faltan) => abrirFormulario({
    titulo: `Cerrar ${nombreMes(mes)}`,
    mensaje: faltan.length ? `Todavía falta: ${faltan.join(', ').toLowerCase()}. Si cierras igual, lo que falte de este mes no se podrá cargar con su fecha (se reabre si hace falta).`
      : 'Quedan fijos los montos, fechas y categorías de los gastos e ingresos del mes. Marcar pagado sí se puede.',
    campos: [], textoGuardar: 'Cerrar el mes',
    alGuardar: async () => {
      let resultado = { origen: 'costos.cierre', pasos: faltan.length ? { faltaba: faltan } : 'completos' };
      // Foto del Estado de resultados, si la empresa usa Resultados (igual que el cierre de esa pantalla)
      if (ctx.puede('resultados', 'ver')) {
        try {
          const r = await import('../../resultados/datos.js?v=f1fd6ab');
          const est = await r.cargarEstado(ctx, [mes]);
          const t = r.sumarTotales(est, [mes]);
          resultado = { ...resultado, ...t, puntoEquilibrio: r.puntoEquilibrio(t) };
        } catch { /* sin la foto: el cierre igual bloquea el mes */ }
      }
      const { error } = await ctx.api.from('fin_cierres').insert({ empresa_id: e, periodo: mes, resultado });
      if (error) throw new Error(error.message);
      avisar(`${nombreMes(mes)} cerrado.`); ctx.refrescar();
    },
  });
  const reabrir = () => abrirFormulario({
    titulo: `Reabrir ${nombreMes(mes)}`, mensaje: 'Se podrán volver a cambiar montos, fechas y categorías de los gastos e ingresos del mes. El cierre se borra.',
    campos: [], textoGuardar: 'Reabrir',
    alGuardar: async () => { const { error } = await ctx.api.from('fin_cierres').delete().eq('id', cierre.id); if (error) throw new Error(error.message); avisar('Mes reabierto.'); ctx.refrescar(); },
  });
  actualizarCierre();

  // Paso 2: el cuadre del SII (OpenFactura) se consulta aparte porque tarda
  const pintarSii = (p) => { cargandoSii = false; pasoSii.replaceWith(p); pasos[1] = p; actualizarCierre(); };
  (async () => {
    if (!aprueba) { siiOk = null; return pintarSii(paso(2, 'Compras y ventas cuadradas con el SII', false, 'Lo revisa quien aprueba en Costos.', { estado: 'espera' })); }
    try {
      const { estadoDte, llamarDte } = await import('../../../core/dte.js?v=f1fd6ab');
      const est = await estadoDte(ctx);
      if (!est.conectado || est.prueba) {
        siiOk = null;
        return pintarSii(paso(2, 'Compras y ventas cuadradas con el SII', false, 'Esta empresa todavía no está conectada al SII: falta la clave de producción de OpenFactura. Mientras tanto, revisa las compras a mano en el SII.', { estado: 'espera' }));
      }
      const r = await llamarDte(ctx, 'cuadre', { periodo: Number(mes.replace('-', '')) });
      const pend = r.compras.solo_sii.filter((d) => !d.en_bandeja).length;
      const compras = pend + r.compras.distinto.length + r.compras.solo_isg.length;
      const ventas = r.ventas.solo_sii.length + r.ventas.distinto.length + r.ventas.solo_isg.length + r.ventas.sin_numero.length;
      siiOk = !compras && !ventas;
      pintarSii(paso(2, 'Compras y ventas cuadradas con el SII', siiOk,
        siiOk ? 'Todo lo del SII está en ISgestión, con el mismo monto.'
          : [compras ? `${cuantos(compras, 'compra', 'compras')} por revisar` : null, ventas ? `${cuantos(ventas, 'venta', 'ventas')} por revisar` : null].filter(Boolean).join(' y ') + ' (están en el SII y no en ISgestión, o con otro monto).',
        { accion: siiOk ? null : el('a', { class: 'boton boton-secundario boton-chico', href: ctx.ruta('costos.sii') }, 'Ir al Cuadre SII') }));
    } catch (err) {
      siiOk = null;
      pintarSii(paso(2, 'Compras y ventas cuadradas con el SII', false, `No se pudo consultar el SII: ${err.message}`, { estado: 'espera' }));
    }
  })();

  // ---- Excel del mes para la contadora
  const excel = async (b) => {
    b.disabled = true;
    try {
      const { nuevoExcel } = await import('../../../core/excel.js?v=f1fd6ab');
      const x = await nuevoExcel(ctx, { titulo: `Compras y gastos de ${nombreMes(mes)}`, subtitulo: `${gastos.length} gastos · ${dinero(gastos.reduce((s, g) => s + Number(g.total), 0))}${cierre ? ' · mes cerrado' : ' · mes abierto'}` });
      x.tabla({ hoja: 'Gastos', columnas: ['Fecha', 'Proveedor', 'RUT', 'Documento', 'N°', 'Concepto', 'Categoría', 'Estado', 'Pagado el', 'Respaldo'].map((t) => ({ t, tipo: 'texto' }))
        .concat([{ t: 'Neto', tipo: 'dinero' }, { t: 'IVA', tipo: 'dinero' }, { t: 'Total', tipo: 'dinero' }]),
        filas: gastos.map((g) => { const t = tercero.get(g.tercero_id); return [fechaLarga(g.fecha), nombreTercero(t), t?.rut ?? '', nombreDoc[g.doc_tipo] ?? g.doc_tipo, g.doc_numero ?? '', g.concepto,
          categoria.get(g.categoria_id) ?? '', g.estado_pago === 'pagado' ? 'Pagado' : 'Por pagar', g.fecha_pago ? fechaLarga(g.fecha_pago) : '', g.remu_ref ? 'En Remuneraciones' : g.archivo ? 'Adjunto' : 'Falta', g.neto, g.iva, g.total]; }),
        total: ['Total', '', '', '', '', '', '', '', '', '', gastos.reduce((s, g) => s + Number(g.neto), 0), gastos.reduce((s, g) => s + Number(g.iva), 0), gastos.reduce((s, g) => s + Number(g.total), 0)] });
      const ingresos = delMes.data.filter((r) => r.tipo === 'ingreso');
      if (ingresos.length) x.tabla({ hoja: 'Otros ingresos', columnas: ['Fecha', 'Cliente', 'Documento', 'N°', 'Concepto'].map((t) => ({ t, tipo: 'texto' })).concat([{ t: 'Neto', tipo: 'dinero' }, { t: 'IVA', tipo: 'dinero' }, { t: 'Total', tipo: 'dinero' }]),
        filas: ingresos.map((g) => [fechaLarga(g.fecha), nombreTercero(tercero.get(g.tercero_id)), nombreDoc[g.doc_tipo] ?? g.doc_tipo, g.doc_numero ?? '', g.concepto, g.neto, g.iva, g.total]) });
      if (sinDocTrib.length) x.tabla({ hoja: 'Sin documento tributario', columnas: ['Fecha', 'Proveedor', 'Concepto', 'Documento'].map((t) => ({ t, tipo: 'texto' })).concat([{ t: 'Total', tipo: 'dinero' }]),
        filas: sinDocTrib.map((g) => [fechaLarga(g.fecha), nombreTercero(tercero.get(g.tercero_id)), g.concepto, nombreDoc[g.doc_tipo] ?? g.doc_tipo, g.total]) });
      await x.guardar(`gastos-${mes}`);
    } catch (err) { avisar(err.message, 'error'); } finally { b.disabled = false; }
  };

  // ---- Año: cada mes cerrado o abierto
  const hoyMes = hoyISO().slice(0, 7);
  const anioBarra = el('div', { class: 'cie-anio', role: 'group', 'aria-label': `Meses de ${anio}` },
    MES_CORTO.map((n, i) => {
      const m = `${anio}-${String(i + 1).padStart(2, '0')}`;
      const c = cierreDe.get(m);
      return el('button', { type: 'button', class: `cie-mes${m === mes ? ' cie-mes-actual' : ''}${c ? ' cie-mes-cerrado' : m < hoyMes ? ' cie-mes-abierto' : ''}`,
        'aria-pressed': String(m === mes), 'aria-label': `${nombreMes(m)}: ${c ? 'cerrado' : m < hoyMes ? 'abierto' : 'todavía no termina'}`, title: c ? `Cerrado el ${fechaLarga(diaLocal(c.cerrado_at))}` : m < hoyMes ? 'Abierto' : 'Todavía no termina',
        onclick: () => { estado.mes = m; ctx.refrescar(); } }, c ? icono('candado', { tam: 12 }) : null, n);
    }));
  const mover = (n) => { estado.mes = moverMes(estado.mes, n); ctx.refrescar(); };
  const cerradosAnio = MES_CORTO.filter((_, i) => cierreDe.has(`${anio}-${String(i + 1).padStart(2, '0')}`)).length;

  return el('section', { class: 'listado' },
    el('header', { class: 'listado-cabecera' },
      el('div', {}, el('h1', {}, 'Cierre de mes'),
        el('p', { class: 'texto-suave' }, 'Los pasos para dejar el mes listo para la contadora. Hazlo antes del día 10, para que alcance a preparar el F29.')),
      el('div', { class: 'listado-acciones' },
        el('div', { class: 'nav-periodo' },
          el('button', { type: 'button', class: 'boton-icono', 'aria-label': 'Mes anterior', onclick: () => mover(-1) }, icono('volver')),
          el('strong', {}, nombreMes(mes)),
          el('button', { type: 'button', class: 'boton-icono', 'aria-label': 'Mes siguiente', onclick: () => mover(1) }, icono('derecha'))),
        ctx.puede('costos', 'exportar') ? boton('Excel para la contadora', { icono: 'descargar', onclick: (ev) => excel(ev.currentTarget) }) : null)),
    el('div', { class: 'ficha doc-grupo' },
      el('div', { class: 'cie-titulo' }, el('strong', {}, `Año ${anio}`), el('span', { class: 'texto-suave texto-chico' }, `${cerradosAnio} de 12 meses cerrados`)),
      anioBarra),
    el('ol', { class: 'cie-pasos' }, pasos),
    zonaCierre);
}
