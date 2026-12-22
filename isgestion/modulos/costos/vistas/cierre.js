// Cierre de mes guiado (2026-12-14, pedido de Enzo para preparar la renta de abril 2027): los pasos que dejan un mes
// listo para la contadora, cada uno en verde o rojo con lo que falta, y se resuelve ahí mismo:
//   1. Bandeja de compras vacía · 2. Cuadre con el SII ("Todas a la Bandeja") · 3. Recurrentes del mes cargados
//   ("No hubo este mes", Costos 021) · 4. Pagos del mes al día (marcar varios pagados; lo atrasado de meses anteriores
//   aparte, no bloquea este mes) · 5. Respaldo ("Subir" en cada gasto sin archivo).
// "Cerrar el mes" usa el mismo cierre de Resultados (fin_cierres, Costos 006). Arriba, el año con cada mes cerrado o
// abierto, y un Excel del mes para la contadora. `revisarMes` también la usa Grupo → Cierre de mes (las empresas juntas).
// Cerrar, reabrir y el cuadre del SII piden costos.aprobar; marcar, subir y "No hubo" piden costos.editar.
import { el } from '../../../core/ui/dom.js?v=53b87a42';
import { icono } from '../../../core/ui/iconos.js?v=53b87a42';
import { boton } from '../../../core/ui/tabla.js?v=53b87a42';
import { avisar } from '../../../core/ui/aviso.js?v=53b87a42';
import { dinero, hoyISO, nombreMes, moverMes, fechaLarga, diaLocal, rangoMes } from '../../../core/ui/formato.js?v=53b87a42';
import { abrirFormulario } from '../../../core/ui/modal.js?v=53b87a42';
import { tocaEnMes, nombreDoc, nombreTercero, MEDIOS, unirPartes, juntarPartes } from '../datos.js?v=53b87a42';

const MES_CORTO = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const ARCHIVOS = ['application/pdf', 'image/jpeg', 'image/png'];
// A principio de mes se cierra el anterior (como el Cuadre SII)
export const mesPorDefecto = () => { const h = hoyISO(); return Number(h.slice(8, 10)) <= 15 ? moverMes(h.slice(0, 7), -1) : h.slice(0, 7); };
const estado = { mes: mesPorDefecto() };
const cuantos = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
const suma = (l) => l.reduce((s, r) => s + Number(r.total), 0);

export function cargarCss() {
  if (document.getElementById('costos-cierre-css')) return;
  document.head.append(el('link', { id: 'costos-cierre-css', rel: 'stylesheet', href: new URL('../cierre.css?v=53b87a42', import.meta.url).href }));
}

// Todo lo que se revisa de un mes en una empresa (sin el SII, que va aparte porque tarda)
export async function revisarMes(ctx, mes) {
  const e = ctx.empresa.id;
  const { desde, hasta } = rangoMes(mes);
  const anio = mes.slice(0, 4);
  const [cierres, bandeja, recs, omit, delMes, porPagar, ters, cats, provs] = await Promise.all([
    ctx.api.from('fin_cierres').select('*').eq('empresa_id', e).gte('periodo', `${anio}-01`).lte('periodo', `${anio}-12`),
    ctx.api.from('fin_bandeja').select('id').eq('empresa_id', e).eq('estado', 'pendiente'),
    ctx.api.from('fin_recurrentes').select('*').eq('empresa_id', e).eq('activo', true),
    ctx.api.from('fin_rec_omitidos').select('recurrente_id, motivo').eq('empresa_id', e).eq('periodo', mes),
    ctx.api.from('fin_registros').select('id, tipo, fecha, concepto, categoria_id, tercero_id, doc_tipo, doc_numero, neto, iva, total, estado_pago, fecha_pago, vence, archivo, recurrente_id, periodo, remu_ref, declarable, parte_de')
      .eq('empresa_id', e).is('deleted_at', null).gte('fecha', desde).lte('fecha', hasta).order('fecha'),
    // Sin pagar hasta fin de mes: vence hasta ahí, o sin vencimiento con fecha hasta ahí
    ctx.api.from('fin_registros').select('id, concepto, tercero_id, total, vence, fecha, parte_de')
      .eq('empresa_id', e).eq('tipo', 'gasto').is('deleted_at', null).neq('estado_pago', 'pagado')
      .or(`vence.lte.${hasta},and(vence.is.null,fecha.lte.${hasta})`).order('vence', { nullsFirst: false }).order('fecha'),
    ctx.api.from('terceros').select('id, rut, razon_social, nombre_fantasia').eq('empresa_id', e).is('deleted_at', null),
    ctx.api.from('fin_categorias').select('id, nombre').eq('empresa_id', e),
    ctx.api.from('fin_proveedores').select('tercero_id').eq('empresa_id', e).eq('modalidad', 'cuenta'),
  ]);
  for (const r of [cierres, bandeja, recs, omit, delMes, porPagar, ters, cats, provs]) if (r.error) throw new Error(r.error.message);
  // Banco (Costos 022): solo quien aprueba ve la cartola
  let banco = null;
  if (ctx.puede('costos', 'aprobar')) {
    const [mv, ult] = await Promise.all([
      ctx.api.from('fin_movimientos').select('id, monto, estado').eq('empresa_id', e).gte('fecha', desde).lte('fecha', hasta),
      ctx.api.from('fin_movimientos').select('fecha').eq('empresa_id', e).order('fecha', { ascending: false }).limit(1),
    ]);
    if (!mv.error && !ult.error) {
      const pend = mv.data.filter((m) => m.estado === 'pendiente');
      banco = { movs: mv.data.length, cargos: pend.filter((m) => m.monto < 0), abonos: pend.filter((m) => m.monto > 0), hasta: ult.data[0]?.fecha ?? null };
    }
  }
  const omitido = new Map(omit.data.map((o) => [o.recurrente_id, o.motivo]));
  const gastos = delMes.data.filter((r) => r.tipo === 'gasto');
  // Recurrentes que tocan y no tienen gasto (los automáticos en $0, capas gratis, no se exigen)
  const tocan = recs.data.filter((r) => tocaEnMes(r, mes) && !(r.autopago && !Number(r.monto)) && !delMes.data.some((g) => g.recurrente_id === r.id && g.periodo === mes));
  const enMes = (r) => (r.vence ?? r.fecha) >= desde;
  // Proveedores con cuenta corriente (2026-12-15, pedido de Enzo por D&P): sus trabajos no se marcan pagados uno por uno,
  // se abona a su saldo. Van aparte y no bloquean, igual que en Gastos
  const conCuenta = new Set(provs.data.map((p) => p.tercero_id));
  const deudas = juntarPartes(porPagar.data); const documentos = juntarPartes(gastos);   // una factura repartida es una sola línea
  const directos = deudas.filter((r) => !conCuenta.has(r.tercero_id));
  return {
    mes, desde, hasta,
    cierreDe: new Map(cierres.data.map((c) => [c.periodo, c])),
    bandeja: bandeja.data.length,
    recFaltan: tocan.filter((r) => !omitido.has(r.id)),
    recOmitidos: tocan.filter((r) => omitido.has(r.id)).map((r) => ({ ...r, motivo: omitido.get(r.id) })),
    pagarMes: directos.filter(enMes),
    atrasados: directos.filter((r) => !enMes(r)),
    enCuenta: deudas.filter((r) => conCuenta.has(r.tercero_id)),
    gastos,
    ingresos: delMes.data.filter((r) => r.tipo === 'ingreso'),
    // Sin archivo: los de sueldos (remu_ref) tienen su comprobante en Remuneraciones (Remuneraciones 023)
    documentos,
    sinArchivo: documentos.filter((g) => !g.archivo && !g.remu_ref),
    sinDocTrib: documentos.filter((g) => !g.remu_ref && (g.doc_tipo === 'sin' || g.doc_tipo === 'otro') && !g.declarable),
    tercero: new Map(ters.data.map((t) => [t.id, t])),
    categoria: new Map(cats.data.map((c) => [c.id, c.nombre])),
    banco,
  };
}

// Paso del banco: ok si la cartola cubre el mes y no quedan cargos por ligar
export function estadoBanco(d) {
  const b = d.banco;
  if (!b) return { est: 'espera', texto: 'Lo revisa quien aprueba en Costos.' };
  if (!b.hasta) return { est: 'mal', texto: 'Todavía no se ha subido ninguna cartola. Descárgala de Office Banking y súbela en Banco.' };
  // Terminado el mes, la cartola debe llegar cerca de fin de mes (puede no haber movimientos los últimos días)
  const casiFin = new Date(new Date(d.hasta).getTime() - 5 * 86400000).toISOString().slice(0, 10);
  if (d.hasta < hoyISO() && b.hasta < casiFin) return { est: 'mal', texto: `Falta la cartola de ${nombreMes(d.mes)}: la última que se subió llega al ${fechaLarga(b.hasta)}.` };
  if (b.cargos.length) return { est: 'mal', texto: `${cuantos(b.cargos.length, 'cargo del banco sin ligar', 'cargos del banco sin ligar')} a un gasto, por ${dinero(-b.cargos.reduce((s, m) => s + m.monto, 0))}.${b.abonos.length ? ` Además, ${cuantos(b.abonos.length, 'abono', 'abonos')} por revisar.` : ''}` };
  return { est: 'ok', texto: b.abonos.length ? `Todos los cargos están ligados a su gasto (${cuantos(b.abonos.length, 'abono queda', 'abonos quedan')} por revisar).` : `Los ${b.movs} movimientos del banco están revisados.` };
}

// Cuadre con el SII del mes: { estado: 'ok' | 'mal' | 'espera', texto, pend (compras por llevar a la Bandeja) }
export async function revisarSii(ctx, mes) {
  if (!ctx.puede('costos', 'aprobar')) return { estado: 'espera', texto: 'Lo revisa quien aprueba en Costos.' };
  try {
    const { estadoDte, llamarDte } = await import('../../../core/dte.js?v=53b87a42');
    const est = await estadoDte(ctx);
    if (!est.conectado || est.prueba) return { estado: 'espera', texto: 'Esta empresa todavía no está conectada al SII: falta la clave de producción de OpenFactura. Mientras tanto, revisa las compras a mano en el SII.' };
    const r = await unirPartes(ctx, await llamarDte(ctx, 'cuadre', { periodo: Number(mes.replace('-', '')) }));
    const pend = r.compras.solo_sii.filter((d) => !d.en_bandeja && [33, 34, 46].includes(Number(d.tipo)));
    const compras = r.compras.solo_sii.filter((d) => !d.en_bandeja).length + r.compras.distinto.length + r.compras.solo_isg.length;
    const ventas = r.ventas.solo_sii.length + r.ventas.distinto.length + r.ventas.solo_isg.length + r.ventas.sin_numero.length;
    if (!compras && !ventas) return { estado: 'ok', texto: 'Todo lo del SII está en ISgestión, con el mismo monto.' };
    return { estado: 'mal', pend, compras, ventas,
      texto: `${[compras ? `${cuantos(compras, 'compra', 'compras')} por revisar` : null, ventas ? `${cuantos(ventas, 'venta', 'ventas')} por revisar` : null].filter(Boolean).join(' y ')} (están en el SII y no en ISgestión, o con otro monto).` };
  } catch (err) { return { estado: 'espera', texto: `No se pudo consultar el SII: ${err.message}` }; }
}

// Resumen de los pasos (sin el SII) para Grupo → Cierre de mes
export const resumenPasos = (d) => [
  { clave: 'bandeja', titulo: 'Bandeja', ok: !d.bandeja, texto: d.bandeja ? `${d.bandeja} por cargar` : 'Vacía' },
  { clave: 'recurrentes', titulo: 'Recurrentes', ok: !d.recFaltan.length, texto: d.recFaltan.length ? `${d.recFaltan.length} sin cargar` : 'Cargados' },
  { clave: 'pagos', titulo: 'Pagos del mes', ok: !d.pagarMes.length, texto: d.pagarMes.length ? `${d.pagarMes.length} por ${dinero(suma(d.pagarMes))}` : 'Al día' },
  { clave: 'respaldo', titulo: 'Respaldo', ok: !d.sinArchivo.length, texto: d.sinArchivo.length ? `${d.sinArchivo.length} sin archivo` : 'Completo' },
  ...(d.banco ? [{ clave: 'banco', titulo: 'Banco', ok: estadoBanco(d).est === 'ok', texto: !d.banco.hasta ? 'Sin cartola' : estadoBanco(d).est === 'ok' ? 'Conciliado' : d.banco.cargos.length ? `${d.banco.cargos.length} sin ligar` : 'Falta cartola' }] : []),
];

export default async function vista(ctx) {
  cargarCss();
  const e = ctx.empresa.id;
  // Desde Grupo → Cierre de mes llega con ?mes=AAAA-MM (una vez por enlace; después se mueve con las flechas)
  const pm = ctx.params?.mes;
  if (pm && /^\d{4}-\d{2}$/.test(pm) && pm !== estado.desdeEnlace) { estado.mes = pm; estado.desdeEnlace = pm; }
  const mes = estado.mes;
  const anio = mes.slice(0, 4);
  const aprueba = ctx.puede('costos', 'aprobar');
  const edita = ctx.puede('costos', 'editar');
  const d = await revisarMes(ctx, mes);
  const { hasta, gastos, tercero, categoria, cierreDe } = d;
  const cierre = cierreDe.get(mes);

  // ---- Piezas
  const enlaceGasto = (r) => el('a', { href: ctx.ruta('costos.registro', { id: r.id }) }, r.concepto);
  const prov = (r) => nombreTercero(tercero.get(r.tercero_id)) || '—';
  const ir = (texto, ruta) => el('a', { class: 'boton boton-secundario boton-chico', href: ctx.ruta(ruta) }, texto);
  // Tabla chica del detalle: columnas [[título, clase]] y filas de celdas
  const tablita = (cols, filas) => el('div', { class: 'tabla-contenedor cie-sub' }, el('table', { class: 'tabla' },
    el('thead', {}, el('tr', {}, cols.map(([t, c]) => el('th', { class: c ?? '' }, t)))),
    el('tbody', {}, filas.map((f) => el('tr', {}, f.map((x, i) => el('td', { class: cols[i]?.[1] ?? '', 'data-t': typeof cols[i]?.[0] === 'string' ? cols[i][0] : '' }, x)))))));
  // Un paso = una fila de la tabla y, debajo, su detalle plegable (queda abierto al refrescar)
  estado.abiertos ??= new Set();
  const paso = (n, titulo, est, resumen, { detalle = null, accion = null, monto = null } = {}) => {
    const abierto = estado.abiertos.has(n) && !!detalle;
    const filaDet = detalle ? el('tr', { class: 'cie-detalle', hidden: !abierto }, el('td', { colspan: 5 }, detalle)) : null;
    const ver = detalle ? el('button', { type: 'button', class: 'boton-icono cie-ver', 'aria-expanded': String(abierto), 'aria-label': `Ver detalle de ${titulo}`,
      onclick: (ev) => { const b = ev.currentTarget; const a = b.getAttribute('aria-expanded') !== 'true'; b.setAttribute('aria-expanded', String(a)); filaDet.hidden = !a; if (a) estado.abiertos.add(n); else estado.abiertos.delete(n); } }, icono('abajo', { tam: 16 })) : null;
    return el('tbody', { class: `cdm-paso cie-${est}`, 'data-titulo': titulo },
      el('tr', { class: 'cie-fila-paso' },
        el('td', { 'data-t': 'Paso', class: 'cie-c-paso' }, el('div', {}, el('span', { class: 'cie-marca', 'aria-hidden': 'true' }, est === 'ok' ? icono('check', { tam: 14 }) : est === 'espera' ? icono('reloj', { tam: 14 }) : String(n)), el('strong', {}, titulo))),
        el('td', { 'data-t': 'Estado' }, el('span', { class: `chip ${est === 'ok' ? 'chip-ok' : est === 'espera' ? 'chip-prox' : 'chip-venc'}` }, est === 'ok' ? 'Listo' : est === 'espera' ? 'Sin revisar' : 'Falta')),
        el('td', { 'data-t': 'Detalle', class: 'cie-resumen texto-chico' }, resumen),
        el('td', { 'data-t': 'Monto', class: 'num' }, monto ? dinero(monto) : ''),
        el('td', { class: 'cie-col-accion' }, el('div', { class: 'cie-acciones' }, accion, ver))),
      filaDet);
  };

  // Marcar varios pagados: tabla con casillas y un botón
  const listaPagar = (items) => {
    if (!items.length) return null;
    const marcados = new Set();
    const b = boton('Marcar pagados', { icono: 'check', class: 'boton boton-chico', disabled: true, onclick: () => marcar() });
    const cajas = [];
    const todos = el('input', { type: 'checkbox', 'aria-label': 'Marcar todos', onchange: () => { cajas.forEach((c) => { c.checked = todos.checked; c.onchange(); }); } });
    const caja = (r) => {
      const c = el('input', { type: 'checkbox', 'aria-label': `Marcar ${r.concepto}` });
      c.onchange = () => { if (c.checked) marcados.add(r.id); else marcados.delete(r.id); b.disabled = !marcados.size; b.lastChild.textContent = marcados.size ? `Marcar pagados (${marcados.size}: ${dinero(suma(items.filter((x) => marcados.has(x.id))))})` : 'Marcar pagados'; };
      cajas.push(c); return c;
    };
    const marcar = () => {
      const ids = [...marcados]; const sel = items.filter((r) => marcados.has(r.id));
      abrirFormulario({
        titulo: `Marcar ${cuantos(ids.length, 'gasto pagado', 'gastos pagados')}`, mensaje: `Total ${dinero(suma(sel))}. Usa la fecha real del pago (la de la cartola), si la sabes. Mejor aún: sube la cartola en Banco y se marcan solos.`,
        campos: [{ id: 'fecha', etiqueta: 'Fecha de pago', tipo: 'date', requerido: true, valor: hoyISO() }, { id: 'medio', etiqueta: 'Medio', opciones: MEDIOS, valor: 'transferencia' }],
        textoGuardar: 'Marcar pagados',
        alGuardar: async (v) => {
          const { error } = await ctx.api.from('fin_registros').update({ estado_pago: 'pagado', fecha_pago: v.fecha, medio_pago: v.medio }).in('id', ids);
          if (error) throw new Error(error.message);
          avisar(`${cuantos(ids.length, 'gasto quedó pagado', 'gastos quedaron pagados')}.`); ctx.refrescar();
        },
      });
    };
    return el('div', { class: 'cie-pagar' },
      tablita([edita ? [todos, 'cie-c-caja'] : ['', 'cie-c-caja'], ['Vence'], ['Proveedor'], ['Concepto'], ['Total', 'num']],
        items.map((r) => [edita ? caja(r) : '', fechaLarga(r.vence ?? r.fecha), prov(r), enlaceGasto(r), dinero(r.total)])),
      edita ? b : null);
  };

  // Subir el respaldo de un gasto
  const subirRespaldo = (r) => {
    const input = el('input', { type: 'file', accept: 'application/pdf,image/jpeg,image/png', hidden: true });
    const b = boton('Subir', { icono: 'subir', class: 'boton boton-secundario boton-chico', onclick: () => input.click() });
    input.addEventListener('change', async () => {
      const f = input.files[0]; if (!f) return;
      b.disabled = true; b.classList.add('cargando');
      try {
        const { subirArchivo } = await import('../../../core/adjuntos.js?v=53b87a42');
        const { ruta } = await subirArchivo(ctx.api, { empresaId: e, modulo: 'costos', archivo: f, tabla: 'fin_registros', registroId: r.id, tipos: ARCHIVOS });
        const { error } = await ctx.api.from('fin_registros').update({ archivo: ruta }).eq('id', r.id);
        if (error) throw new Error(error.message);
        avisar(`Respaldo de "${r.concepto}" subido.`); ctx.refrescar();
      } catch (err) { avisar(err.message, 'error'); b.disabled = false; b.classList.remove('cargando'); }
    });
    return el('span', { class: 'cie-accion' }, b, input);
  };

  // "No hubo este mes" en un recurrente
  const omitir = (r) => abrirFormulario({
    titulo: `${r.concepto}: no hubo en ${nombreMes(mes)}`,
    mensaje: 'El paso queda listo sin cargar un gasto, y no llegan avisos de este mes. Si después aparece la boleta, se carga igual.',
    campos: [{ id: 'motivo', etiqueta: 'Por qué', opciones: [['No hubo cobro este mes', 'No hubo cobro este mes'], ['Llega junto con el mes siguiente', 'Llega junto con el mes siguiente'], ['Se paga con otro gasto', 'Se paga con otro gasto'], ['Ya no se paga', 'Ya no se paga']], valor: 'No hubo cobro este mes' }],
    textoGuardar: 'Marcar',
    alGuardar: async (v) => {
      const { error } = await ctx.api.rpc('fin_rec_omitir', { p_recurrente: r.id, p_periodo: mes, p_motivo: v.motivo });
      if (error) throw new Error(error.message);
      avisar('Listo.'); ctx.refrescar();
    },
  });
  const desomitir = async (r, b) => {
    b.disabled = true;
    const { error } = await ctx.api.rpc('fin_rec_desomitir', { p_recurrente: r.id, p_periodo: mes });
    if (error) { avisar(error.message, 'error'); b.disabled = false; return; }
    ctx.refrescar();
  };

  // ---- Pasos
  const atrasadosNota = d.atrasados.length ? el('details', { class: 'cie-nota cie-atrasados' },
    el('summary', { class: 'texto-chico' }, icono('alerta', { tam: 14 }), ` De meses anteriores siguen sin pagar ${cuantos(d.atrasados.length, 'gasto', 'gastos')} por ${dinero(suma(d.atrasados))} (no bloquean este mes: van en el cierre de su mes).`),
    listaPagar(d.atrasados)) : null;
  // Cuentas corrientes con trabajos o facturas sin cerrar: una línea por proveedor con su saldo de hoy
  const idsCuenta = [...new Set(d.enCuenta.map((r) => r.tercero_id))];
  const cuentas = (await Promise.all(idsCuenta.map(async (id) => {
    const { data, error } = await ctx.api.rpc('fin_cuenta_tercero', { p_empresa: e, p_tercero: id });
    if (error) throw new Error(error.message);
    const saldo = data.reduce((s, m) => s + (m.tipo === 'trabajo' ? 1 : -1) * Number(m.monto), 0);
    return { id, saldo, n: d.enCuenta.filter((r) => r.tercero_id === id).length };
  }))).sort((a, b) => b.saldo - a.saldo);
  const cuentasNota = cuentas.length ? el('div', { class: 'cie-cuentas' },
    el('h4', {}, 'Cuentas corrientes'),
    el('p', { class: 'texto-suave texto-chico' }, 'A estos proveedores se les abona a su saldo, no documento por documento. No bloquean el cierre. Saldo a hoy.'),
    tablita([['Proveedor'], ['Sin cerrar'], ['Saldo', 'num'], ['', 'cie-col-accion']], cuentas.map((c) => [
      nombreTercero(tercero.get(c.id)) || '—', cuantos(c.n, 'documento', 'documentos'),
      c.saldo > 0 ? `Le debemos ${dinero(c.saldo)}` : c.saldo < 0 ? `A nuestro favor ${dinero(-c.saldo)}` : 'Al día',
      el('a', { class: 'boton boton-secundario boton-chico', href: ctx.ruta('costos.cuenta', { t: c.id }) }, 'Ver cuenta')]))) : null;
  const recFilas = [
    ...d.recFaltan.map((r) => [r.concepto + (r.autopago ? ' (pago automático: falta el documento)' : ''), Number(r.monto) ? dinero(r.monto) : 'Variable', el('span', { class: 'chip chip-venc' }, 'Sin cargar'),
      edita ? boton('No hubo este mes', { class: 'boton boton-secundario boton-chico', onclick: () => omitir(r) }) : '']),
    ...d.recOmitidos.map((r) => [r.concepto, Number(r.monto) ? dinero(r.monto) : 'Variable', el('span', { class: 'texto-suave texto-chico' }, r.motivo),
      edita ? el('button', { type: 'button', class: 'enlace-boton', onclick: (ev) => desomitir(r, ev.currentTarget) }, 'Deshacer') : '']),
  ];
  const eb = estadoBanco(d);

  const pasoSii = paso(2, 'Cuadre con el SII', 'espera', 'Consultando el SII…');
  const pasos = [
    paso(1, 'Bandeja de compras', d.bandeja ? 'mal' : 'ok',
      d.bandeja ? `${cuantos(d.bandeja, 'documento espera', 'documentos esperan')} para cargarse o descartarse.` : 'Vacía.',
      { accion: d.bandeja ? ir('Ir a la Bandeja', 'costos.bandeja') : null }),
    pasoSii,
    paso(3, 'Recurrentes del mes', d.recFaltan.length ? 'mal' : 'ok',
      d.recFaltan.length ? `${cuantos(d.recFaltan.length, 'sin cargar', 'sin cargar')} en ${nombreMes(mes)}. Si no hubo cobro, márcalo.` : `Todos cargados${d.recOmitidos.length ? ' o marcados' : ''}.`,
      { monto: suma(d.recFaltan.map((r) => ({ total: Number(r.monto) || 0 }))) || null,
        detalle: recFilas.length ? el('div', {}, tablita([['Recurrente'], ['Monto', 'num'], ['Estado'], ['', 'cie-col-accion']], recFilas), el('p', {}, ir('Ir a Recurrentes', 'costos.recurrentes'))) : null }),
    paso(4, 'Pagos del mes', d.pagarMes.length ? 'mal' : 'ok',
      d.pagarMes.length ? `${cuantos(d.pagarMes.length, 'gasto del mes sin marcar pagado', 'gastos del mes sin marcar pagados')}.` : `Todo lo que vencía en ${nombreMes(mes)} está pagado${cuentas.length ? ' (las cuentas corrientes van aparte)' : ''}.`,
      { monto: suma(d.pagarMes) || null, detalle: (d.pagarMes.length || atrasadosNota || cuentasNota) ? el('div', {}, listaPagar(d.pagarMes), atrasadosNota, cuentasNota) : null }),
    paso(5, 'Respaldo de cada gasto', d.sinArchivo.length ? 'mal' : 'ok',
      d.sinArchivo.length ? `${cuantos(d.sinArchivo.length, 'gasto sin', 'gastos sin')} foto o PDF del documento.` : `Los ${d.documentos.length} gastos tienen su documento.`,
      { monto: suma(d.sinArchivo) || null,
        detalle: (d.sinArchivo.length || d.sinDocTrib.length) ? el('div', {},
          d.sinArchivo.length ? tablita([['Fecha'], ['Proveedor'], ['Concepto'], ['Total', 'num'], ['', 'cie-col-accion']], d.sinArchivo.map((r) => [fechaLarga(r.fecha), prov(r), enlaceGasto(r), dinero(r.total), edita ? subirRespaldo(r) : ''])) : null,
          d.sinDocTrib.length ? el('p', { class: 'texto-chico cie-nota' }, icono('alerta', { tam: 14 }), ` Para la renta: ${cuantos(d.sinDocTrib.length, 'gasto', 'gastos')} por ${dinero(suma(d.sinDocTrib))} sin factura ni boleta (comprobante u otro). Sin documento tributario no se aceptan como gasto: pide boleta o factura, o emite una boleta de prestación de servicios de terceros en el SII.`) : null) : null }),
    paso(6, 'Banco conciliado', eb.est, eb.texto,
      { monto: d.banco?.cargos.length ? -d.banco.cargos.reduce((s, m) => s + m.monto, 0) : null, accion: d.banco && eb.est !== 'ok' ? el('a', { class: 'boton boton-secundario boton-chico', href: `#/costos.banco?mes=${mes}` }, d.banco.hasta ? 'Ir al Banco' : 'Subir cartola') : null }),
  ];

  // ---- Cierre
  const zonaCierre = el('div', { class: 'ficha doc-grupo cie-cerrar' });
  const futuro = mes >= hoyISO().slice(0, 7);
  let cargandoSii = true;
  // replaceChildren escribe "null" si recibe null: se filtran los vacíos
  const poner = (...hijos) => zonaCierre.replaceChildren(...hijos.filter(Boolean));
  function actualizarCierre() {
    const faltan = pasos.filter((p) => p.classList.contains('cie-mal')).map((p) => p.dataset.titulo);
    if (cierre) {
      poner(el('div', { class: 'cie-titulo' }, el('strong', {}, icono('candado', { tam: 16 }), ` ${nombreMes(mes)} está cerrado`),
        el('span', { class: 'texto-suave texto-chico' }, `el ${fechaLarga(diaLocal(cierre.cerrado_at))}`)),
        el('p', { class: 'texto-chico' }, 'Los gastos e ingresos del mes no cambian de monto, fecha ni categoría (marcar pagado y subir el respaldo sí se puede). Lo nuevo con fecha de este mes va al mes siguiente.'),
        aprueba ? boton('Reabrir el mes', { icono: 'editar', onclick: () => reabrir() }) : null);
      return;
    }
    poner(
      el('div', { class: 'cie-titulo' }, el('strong', {}, futuro ? `${nombreMes(mes)} todavía no termina` : faltan.length ? `Faltan ${cuantos(faltan.length, 'paso', 'pasos')} para cerrar ${nombreMes(mes)}` : `${nombreMes(mes)} está listo para cerrar`)),
      el('p', { class: 'texto-chico' }, futuro ? 'Se cierra cuando termine el mes y estén todos los pasos.'
        : 'Al cerrar se guarda el Estado de resultados del mes y quedan fijos montos, fechas y categorías. Después, descarga el Excel y mándaselo a la contadora.'),
      aprueba && !futuro ? boton(faltan.length ? 'Cerrar igual' : 'Cerrar el mes', { icono: 'candado', class: faltan.length ? 'boton boton-secundario' : 'boton', disabled: cargandoSii, onclick: () => cerrar(faltan) }) : null,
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
          const r = await import('../../resultados/datos.js?v=53b87a42');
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

  // Paso 2: el cuadre del SII se consulta aparte porque tarda
  const aLaBandeja = async (ev, docs) => {
    const b = ev.currentTarget; b.disabled = true; b.classList.add('cargando');
    const { llamarDte } = await import('../../../core/dte.js?v=53b87a42');
    let ok = 0;
    for (const doc of docs) {
      try { await llamarDte(ctx, 'compra_a_bandeja', { rut: doc.rut, tipo: doc.tipo, folio: doc.folio }); ok++; }
      catch (err) { avisar(`${doc.razon ?? ''} N° ${doc.folio}: ${err.message}`, 'error'); }
      await new Promise((r) => setTimeout(r, 400));   // OpenFactura permite 3 por segundo
    }
    avisar(`${cuantos(ok, 'compra quedó', 'compras quedaron')} en la Bandeja.`); ctx.refrescar();
  };
  revisarSii(ctx, mes).then((s) => {
    cargandoSii = false;
    const p = paso(2, 'Cuadre con el SII', s.estado, s.texto, {
      monto: s.pend?.length ? suma(s.pend) : null,
      detalle: s.pend?.length ? el('div', {},
        tablita([['Proveedor'], ['RUT'], ['N°'], ['Total', 'num']], s.pend.map((x) => [x.razon ?? '', x.rut ?? '', String(x.folio), dinero(x.total)])),
        edita ? boton(`Llevar ${s.pend.length === 1 ? 'la compra' : `las ${s.pend.length} compras`} a la Bandeja`, { icono: 'descargar', class: 'boton boton-chico', onclick: (ev) => aLaBandeja(ev, s.pend) }) : null) : null,
      accion: s.estado === 'mal' ? ir('Ir al Cuadre SII', 'costos.sii') : null });
    pasoSii.replaceWith(p); pasos[1] = p; actualizarCierre();
  });

  // ---- Excel del mes para la contadora
  const excel = async (b) => {
    b.disabled = true;
    try {
      const { nuevoExcel } = await import('../../../core/excel.js?v=53b87a42');
      const x = await nuevoExcel(ctx, { titulo: `Compras y gastos de ${nombreMes(mes)}`, subtitulo: `${d.documentos.length} gastos · ${dinero(suma(gastos))}${cierre ? ' · mes cerrado' : ' · mes abierto'}` });
      x.tabla({ hoja: 'Gastos', columnas: ['Fecha', 'Proveedor', 'RUT', 'Documento', 'N°', 'Concepto', 'Categoría', 'Estado', 'Pagado el', 'Respaldo'].map((t) => ({ t, tipo: 'texto' }))
        .concat([{ t: 'Neto', tipo: 'dinero' }, { t: 'IVA', tipo: 'dinero' }, { t: 'Total', tipo: 'dinero' }]),
        filas: gastos.map((g) => { const t = tercero.get(g.tercero_id); return [fechaLarga(g.fecha), nombreTercero(t), t?.rut ?? '', nombreDoc[g.doc_tipo] ?? g.doc_tipo, g.doc_numero ?? '', g.concepto,
          categoria.get(g.categoria_id) ?? '', g.estado_pago === 'pagado' ? 'Pagado' : 'Por pagar', g.fecha_pago ? fechaLarga(g.fecha_pago) : '', g.remu_ref ? 'En Remuneraciones' : g.archivo ? 'Adjunto' : 'Falta', g.neto, g.iva, g.total]; }),
        total: ['Total', '', '', '', '', '', '', '', '', '', gastos.reduce((s, g) => s + Number(g.neto), 0), gastos.reduce((s, g) => s + Number(g.iva), 0), suma(gastos)] });
      if (d.ingresos.length) x.tabla({ hoja: 'Otros ingresos', columnas: ['Fecha', 'Cliente', 'Documento', 'N°', 'Concepto'].map((t) => ({ t, tipo: 'texto' })).concat([{ t: 'Neto', tipo: 'dinero' }, { t: 'IVA', tipo: 'dinero' }, { t: 'Total', tipo: 'dinero' }]),
        filas: d.ingresos.map((g) => [fechaLarga(g.fecha), nombreTercero(tercero.get(g.tercero_id)), nombreDoc[g.doc_tipo] ?? g.doc_tipo, g.doc_numero ?? '', g.concepto, g.neto, g.iva, g.total]) });
      if (d.sinDocTrib.length) x.tabla({ hoja: 'Sin documento tributario', columnas: ['Fecha', 'Proveedor', 'Concepto', 'Documento'].map((t) => ({ t, tipo: 'texto' })).concat([{ t: 'Total', tipo: 'dinero' }]),
        filas: d.sinDocTrib.map((g) => [fechaLarga(g.fecha), nombreTercero(tercero.get(g.tercero_id)), g.concepto, nombreDoc[g.doc_tipo] ?? g.doc_tipo, g.total]) });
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
        'aria-pressed': String(m === mes), 'aria-label': `${nombreMes(m)}: ${c ? 'cerrado' : m < hoyMes ? 'abierto' : 'todavía no termina'}`,
        title: c ? `Cerrado el ${fechaLarga(diaLocal(c.cerrado_at))}` : m < hoyMes ? 'Abierto' : 'Todavía no termina',
        onclick: () => { estado.mes = m; ctx.refrescar(); } }, c ? icono('candado', { tam: 12 }) : null, n);
    }));
  const mover = (n) => { estado.mes = moverMes(estado.mes, n); ctx.refrescar(); };
  const cerradosAnio = MES_CORTO.filter((_, i) => cierreDe.has(`${anio}-${String(i + 1).padStart(2, '0')}`)).length;

  return el('section', { class: 'listado' },
    el('header', { class: 'listado-cabecera' },
      el('div', {}, el('h1', {}, 'Cierre de mes'),
        el('p', { class: 'texto-suave' }, 'Los pasos para dejar el mes listo para la contadora. Hazlo antes del día 10, para que alcance a preparar el F29. El día 5 llega un aviso con lo que falta.')),
      el('div', { class: 'listado-acciones' },
        el('div', { class: 'nav-periodo' },
          el('button', { type: 'button', class: 'boton-icono', 'aria-label': 'Mes anterior', onclick: () => mover(-1) }, icono('volver')),
          el('strong', {}, nombreMes(mes)),
          el('button', { type: 'button', class: 'boton-icono', 'aria-label': 'Mes siguiente', onclick: () => mover(1) }, icono('derecha'))),
        ctx.puede('costos', 'exportar') ? boton('Excel para la contadora', { icono: 'descargar', onclick: (ev) => excel(ev.currentTarget) }) : null)),
    el('div', { class: 'ficha doc-grupo' },
      el('div', { class: 'cie-titulo' }, el('strong', {}, `Año ${anio}`), el('span', { class: 'texto-suave texto-chico' }, `${cerradosAnio} de 12 meses cerrados`)),
      anioBarra),
    el('div', { class: 'tabla-contenedor cie-tabla-cont' }, el('table', { class: 'tabla cie-tabla' },
      el('thead', {}, el('tr', {}, ['Paso', 'Estado', 'Qué falta', 'Monto', ''].map((t, i) => el('th', { class: i === 3 ? 'num' : '' }, t)))),
      ...pasos)),
    zonaCierre);
}
