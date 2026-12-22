// Finanzas → Ventas y cobros → Ventas (2026-12-22, pedido de Enzo): registro general de ventas con lo esencial: fecha,
// boleta o factura, cliente, vehículo, detalle, monto, cómo se pagó y si está cobrada. Por mes o por año, con filtros,
// búsqueda y Excel. De dónde sale cada fila y cómo se evita contar dos veces: ../registro-ventas.js
import { el } from '../../../core/ui/dom.js?v=49f505ca';
import { icono } from '../../../core/ui/iconos.js?v=49f505ca';
import { boton } from '../../../core/ui/tabla.js?v=49f505ca';
import { avisar } from '../../../core/ui/aviso.js?v=49f505ca';
import { normalizar } from '../../../core/ui/combo.js?v=49f505ca';
import { dinero, fechaCorta, fechaLarga, hoyISO, nombreMes, moverMes, rangoMes } from '../../../core/ui/formato.js?v=49f505ca';
import { cargarVentas, textoDocumento, textoPatentes, DOCS, ESTADOS_VENTA, MEDIOS } from '../registro-ventas.js?v=49f505ca';

const filtro = { modo: 'mes', mes: hoyISO().slice(0, 7), doc: '', estado: '', buscar: '' };
const junto = (t) => normalizar(t ?? '').replace(/[^a-z0-9ñ]/g, '');

export default async function vista(ctx) {
  if (!document.getElementById('cot-ventas-css')) document.head.append(el('link', { id: 'cot-ventas-css', rel: 'stylesheet', href: new URL('../ventas.css?v=49f505ca', import.meta.url).href }));
  const anual = filtro.modo === 'anio'; const anio = filtro.mes.slice(0, 4);
  const { desde, hasta } = anual ? { desde: `${anio}-01-01`, hasta: `${anio}-12-31` } : rangoMes(filtro.mes);
  const periodo = anual ? anio : nombreMes(filtro.mes);
  const todas = (await cargarVentas(ctx, desde, hasta)).map((f) => ({ ...f, texto: normalizar([textoDocumento(f), f.cliente, f.vehiculo, f.detalle, f.ref, f.patentes.join(' ')].join(' ')), pegado: f.patentes.map(junto).join(' ') }));

  const suma = (l, k = 'total') => l.reduce((s, f) => s + f[k], 0);
  const n = (l) => `${l.length} ${l.length === 1 ? 'venta' : 'ventas'}`;
  const estadoDe = (k) => ESTADOS_VENTA.find((x) => x[0] === k);
  const visibles = () => {
    const q = normalizar(filtro.buscar.trim()); const qj = junto(q);
    return todas.filter((f) => (!filtro.doc || f.doc === filtro.doc) && (!filtro.estado || (filtro.estado === 'porcobrar' ? f.estado !== 'cobrada' : f.estado === filtro.estado))
      && (!q || f.texto.includes(q) || (qj && f.pegado.includes(qj))));
  };

  const mover = (d) => { filtro.mes = moverMes(filtro.mes, anual ? d * 12 : d); ctx.refrescar(); };
  const tarjetas = el('div', { class: 'fin-tarjetas ventas-tarjetas' }); const zona = el('div', {}); const cuenta = el('span', { class: 'texto-suave texto-chico' });
  const elegir = (k, v) => () => { const igual = filtro[k] === v; filtro.doc = ''; filtro.estado = ''; if (!igual) filtro[k] = v; pintar(); };
  const tarjeta = (titulo, lista, k, v) => el('button', { type: 'button', class: `ficha doc-grupo fin-tarjeta fin-tarjeta-boton${v && filtro[k] === v ? ' fin-activa' : ''}`, 'aria-pressed': String(!!v && filtro[k] === v), onclick: v ? elegir(k, v) : () => { filtro.doc = ''; filtro.estado = ''; pintar(); } },
    el('span', { class: 'texto-suave texto-chico' }, titulo), el('strong', {}, dinero(suma(lista))), el('span', { class: 'texto-suave texto-chico' }, v ? n(lista) : `${n(lista)} · neto ${dinero(suma(lista, 'neto'))}`));

  function pintar() {
    const lista = visibles();
    tarjetas.replaceChildren(
      tarjeta(`Vendido en ${periodo.toLowerCase()}`, todas),
      tarjeta('Con boleta', todas.filter((f) => f.doc === 'boleta'), 'doc', 'boleta'),
      tarjeta('Con factura', todas.filter((f) => f.doc === 'factura'), 'doc', 'factura'),
      tarjeta('Sin documento', todas.filter((f) => f.doc === 'sin'), 'doc', 'sin'),
      tarjeta('Por cobrar', todas.filter((f) => f.estado !== 'cobrada'), 'estado', 'porcobrar'));
    cuenta.textContent = lista.length === todas.length ? n(lista) : `${lista.length} de ${todas.length} · ${dinero(suma(lista))}`;
    if (!lista.length) {
      zona.replaceChildren(el('div', { class: 'estado-vacio' }, el('span', { class: 'estado-vacio-icono' }, icono('documento', { tam: 28 })), el('h2', {}, todas.length ? 'Nada coincide' : `Sin ventas en ${periodo.toLowerCase()}`)));
      return;
    }
    const celda = (nombre, clase, ...hijos) => el('td', { 'data-celda': nombre, class: clase }, ...hijos);
    zona.replaceChildren(el('div', { class: 'tabla-contenedor' }, el('table', { class: 'tabla ventas-tabla' },
      el('thead', {}, el('tr', {}, ['Fecha', 'Documento', 'Cliente', 'Vehículo', 'Detalle', 'Origen', 'Neto', 'Total', 'Pago'].map((t) => el('th', { class: ['Neto', 'Total'].includes(t) ? 'num' : null }, t)))),
      el('tbody', {}, lista.map((f) => { const [, nombre, chip] = estadoDe(f.estado); return el('tr', {},
        celda('fecha', null, el('span', { title: fechaLarga(f.fecha) }, fechaCorta(f.fecha))),
        celda('doc', null, el('span', { class: f.doc === 'sin' ? 'texto-suave' : null }, textoDocumento(f))),
        celda('cliente', null, f.cliente || el('span', { class: 'texto-suave' }, '—')),
        celda('vehiculo', null, f.patentes.length ? el('strong', { class: 'ventas-patente' }, f.patentes.length > 2 ? `${f.patentes.length} vehículos` : textoPatentes(f)) : null, f.vehiculo ? el('span', { class: 'texto-suave texto-chico' }, f.vehiculo) : null),
        celda('detalle', null, el('span', { class: 'ventas-detalle', title: f.detalle }, f.detalle)),
        celda('origen', null, f.href ? el('a', { href: f.href }, f.ref || 'Facturas') : f.ref),
        celda('neto', 'num', dinero(f.neto)),
        celda('total', 'num', el('strong', {}, dinero(f.total))),
        celda('pago', null, el('span', { class: `chip ${chip}` }, nombre), f.medio ? el('span', { class: 'texto-suave texto-chico' }, ` ${MEDIOS[f.medio] ?? f.medio}`) : null)); })))));
  }

  const excel = async (ev) => {
    const btn = ev.currentTarget; btn.disabled = true;
    try {
      const lista = visibles();
      const { exportarExcel } = await import('../../../core/excel.js?v=49f505ca');
      await exportarExcel(ctx, { titulo: 'Registro de ventas', subtitulo: `${periodo} · ${n(lista)}`, nombre: `ventas-${anual ? anio : filtro.mes}`,
        columnas: [{ t: 'Fecha', tipo: 'fecha' }, 'Documento', 'N°', 'Cliente', 'Patente', 'Vehículo', 'Detalle', 'Origen', { t: 'Neto', tipo: 'dinero' }, { t: 'IVA', tipo: 'dinero' }, { t: 'Total', tipo: 'dinero' }, 'Estado', 'Medio de pago'],
        filas: lista.map((f) => [f.fecha, DOCS.find((d) => d[0] === f.doc)[1], f.numero ?? '', f.cliente ?? '', textoPatentes(f), f.vehiculo ?? '', f.detalle, f.ref, f.neto, f.total - f.neto, f.total, estadoDe(f.estado)[1], MEDIOS[f.medio] ?? f.medio ?? '']),
        total: ['TOTAL', '', '', '', '', '', '', '', suma(lista, 'neto'), suma(lista) - suma(lista, 'neto'), suma(lista), '', ''] });
    } catch (err) { avisar(err.message, 'error'); } finally { btn.disabled = false; }
  };

  pintar();
  return el('section', { class: 'listado' },
    el('header', { class: 'listado-cabecera' }, el('h1', {}, 'Registro de ventas'),
      el('div', { class: 'listado-acciones' },
        el('div', { class: 'segmento', role: 'group', 'aria-label': 'Periodo' }, [['mes', 'Mes'], ['anio', 'Año']].map(([k, t]) => el('button', { type: 'button', 'aria-pressed': String(filtro.modo === k), onclick: () => { filtro.modo = k; ctx.refrescar(); } }, t))),
        el('div', { class: 'nav-periodo' },
          el('button', { type: 'button', class: 'boton-icono', 'aria-label': 'Periodo anterior', onclick: () => mover(-1) }, icono('volver')),
          el('strong', {}, periodo),
          el('button', { type: 'button', class: 'boton-icono', 'aria-label': 'Periodo siguiente', onclick: () => mover(1) }, icono('derecha'))))),
    tarjetas,
    el('div', { class: 'ventas-barra' },
      el('label', { class: 'buscador' }, icono('buscar', { tam: 16 }), el('input', { type: 'search', class: 'campo', placeholder: 'Cliente, patente, N°…', 'aria-label': 'Buscar ventas', value: filtro.buscar, oninput: (ev) => { filtro.buscar = ev.target.value; pintar(); } })),
      cuenta, boton('Excel', { icono: 'descargar', onclick: excel }),
      ctx.hayVista?.('resultados.ventas') ? el('a', { class: 'boton boton-secundario', href: ctx.ruta('resultados.ventas') }, icono('grafico', { tam: 16 }), 'Estadísticas') : null),
    zona,
    el('p', { class: 'texto-suave texto-chico' }, 'Montos con IVA. Las facturas van en su fecha de emisión y lo demás en la fecha del cobro. Una orden con factura aparece una sola vez, con su factura. Lo terminado sin cobrar ni factura está en Por cobrar.'));
}
