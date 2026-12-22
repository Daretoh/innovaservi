// Visitas web (Marketing 019): cuánta gente entra a la web de la empresa, de dónde llega, qué mira y cuántos terminan
// escribiendo. Cuenta visitas, no personas: es anónimo. Los números los arma la base con mkt_web_resumen.
import { el } from '../../../core/ui/dom.js?v=fdcb2250';
import { icono } from '../../../core/ui/iconos.js?v=fdcb2250';
import { boton } from '../../../core/ui/tabla.js?v=fdcb2250';
import { hoyISO, rangoMes, moverMes, nombreMes } from '../../../core/ui/formato.js?v=fdcb2250';
import { nuevoExcel } from '../../../core/excel.js?v=fdcb2250';
import { cargarBase, cargarCss } from '../datos.js?v=fdcb2250';

const estado = { mes: hoyISO().slice(0, 7) };
const ORIGEN = { directo: 'Directo (escribió la dirección o desde un chat)', google: 'Google', instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', whatsapp: 'WhatsApp', youtube: 'YouTube', 'otro buscador': 'Otro buscador' };
const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '—');

export default async function vista(ctx) {
  cargarCss();
  const { desde, hasta } = rangoMes(estado.mes), previo = rangoMes(moverMes(estado.mes, -1));
  const pedir = (d, h) => ctx.api.rpc('mkt_web_resumen', { p_empresa: ctx.empresa.id, p_desde: d, p_hasta: h });
  const [base, r, a] = await Promise.all([cargarBase(ctx), pedir(desde, hasta), pedir(previo.desde, previo.hasta)]);
  if (r.error) throw r.error;
  const d = r.data, antes = a.data?.visitas ?? 0;
  const campana = new Map(base.campanas.filter((c) => c.codigo).map((c) => [c.codigo, c.nombre]));
  const nomOrigen = (k) => ORIGEN[k] ?? k;

  const kpi = (titulo, valor, ic) => el('div', { class: 'ind-kpi' }, el('span', { class: 'ind-kpi-icono' }, icono(ic, { tam: 20 })),
    el('span', {}, el('span', { class: 'ind-kpi-titulo' }, titulo), el('strong', {}, String(valor))));
  const barras = (filas, vacio = 'Sin datos en el mes.') => {
    const max = Math.max(1, ...filas.map((f) => f.n));
    return filas.length ? el('div', { class: 'mkt-barras' }, filas.map((f) => el('div', { class: 'mkt-barras-fila' },
      el('span', { class: 'texto-chico' }, f.t),
      el('span', { class: 'mkt-barra' }, el('span', { style: `width: ${Math.round((f.n / max) * 100)}%` })),
      el('span', { class: 'texto-chico mkt-num' }, `${f.n}${f.contacto ? ` · ${f.contacto} escribi${f.contacto === 1 ? 'ó' : 'eron'}` : ''}`))))
      : el('p', { class: 'texto-suave texto-chico' }, vacio);
  };
  const panel = (titulo, ...hijos) => el('div', { class: 'ficha' }, el('h2', {}, titulo), ...hijos);
  const pasos = [['Entraron a la web', d.visitas], ['Miraron un producto', d.vio_producto], ['Agregaron a su cotización', d.agrego], ['Escribieron, pidieron hora o cotización', d.contacto]];

  const excel = async () => {
    const x = await nuevoExcel(ctx, { titulo: 'Visitas de la web', subtitulo: nombreMes(estado.mes) });
    const n = (t) => ({ t, tipo: 'numero' });
    x.tabla({ titulo: 'Resumen', columnas: ['Indicador', n('Visitas')], filas: [...pasos, ['Tocaron WhatsApp', d.whatsapp], ['Enviaron la cotización', d.solicitud], ['Fueron a pedir hora', d.agenda], ['Desde el teléfono', d.movil]] });
    x.tabla({ titulo: 'Productos más vistos', columnas: ['Producto', n('Visitas'), n('Lo agregaron'), n('Tocaron WhatsApp')], filas: d.productos.map((p) => [p.nombre, p.vistas, p.agrego, p.whatsapp]) });
    x.tabla({ titulo: 'De dónde llegan', columnas: ['Origen', n('Visitas'), n('Escribieron')], filas: d.origenes.map((o) => [nomOrigen(o.nombre), o.n, o.contacto]) });
    x.tabla({ titulo: 'Camionetas elegidas', columnas: ['Camioneta', n('Visitas')], filas: d.camionetas.map((c) => [c.nombre, c.n]) });
    x.tabla({ titulo: 'Lo que buscan', columnas: ['Búsqueda', n('Visitas')], filas: d.busquedas.map((c) => [c.nombre, c.n]) });
    await x.guardar(`visitas-web-${estado.mes}`);
  };

  return el('section', { class: 'listado indicadores' },
    el('header', { class: 'listado-cabecera' }, el('h1', {}, 'Visitas web'),
      el('div', { class: 'listado-acciones' },
        boton('', { icono: 'volver', 'aria-label': 'Mes anterior', title: 'Mes anterior', onclick: () => { estado.mes = moverMes(estado.mes, -1); ctx.refrescar(); } }),
        el('strong', { class: 'mkt-mes-titulo' }, nombreMes(estado.mes)),
        boton('', { icono: 'derecha', 'aria-label': 'Mes siguiente', title: 'Mes siguiente', onclick: () => { estado.mes = moverMes(estado.mes, 1); ctx.refrescar(); } }),
        d.visitas && ctx.puede('mkt', 'exportar') ? boton('Excel', { icono: 'descargar', onclick: excel }) : null)),
    el('div', { class: 'ind-kpis' },
      kpi(`Visitas${antes ? ` (mes anterior: ${antes})` : ''}`, d.visitas, 'users'),
      kpi('Escribieron o pidieron algo', `${d.contacto} · ${pct(d.contacto, d.visitas)}`, 'chat'),
      kpi('Miraron un producto', `${d.vio_producto} · ${pct(d.vio_producto, d.visitas)}`, 'etiqueta'),
      kpi('Desde el teléfono', pct(d.movil, d.visitas), 'grafico')),
    el('div', { class: 'ind-paneles' },
      panel('De la visita al contacto', barras(d.visitas ? pasos.map(([t, n]) => ({ t, n })) : [], 'Aún no hay visitas en este mes.')),
      panel('De dónde llegan', barras(d.origenes.map((o) => ({ t: nomOrigen(o.nombre), n: o.n, contacto: o.contacto })))),
      panel('Productos más vistos', barras(d.productos.slice(0, 15).map((p) => ({ t: p.nombre, n: p.vistas, contacto: p.whatsapp })))),
      panel('Camionetas que eligen', barras(d.camionetas.map((c) => ({ t: c.nombre, n: c.n })))),
      panel('Lo que escriben en el buscador', barras(d.busquedas.map((c) => ({ t: c.nombre, n: c.n }))), el('p', { class: 'texto-suave texto-chico' }, 'Si buscan algo que no vendemos, es una pista de qué traer.')),
      panel('Campañas', barras(d.campanas.map((c) => ({ t: campana.get(c.nombre) ?? c.nombre, n: c.n, contacto: c.contacto })), 'Ninguna visita llegó con el enlace de una campaña.')),
      panel('Por día', barras(d.dias.map((x) => ({ t: new Date(`${x.dia}T12:00`).toLocaleDateString('es-CL', { weekday: 'short', day: 'numeric' }), n: x.n })))),
      panel('Páginas más vistas', barras(d.paginas_top.map((x) => ({ t: x.nombre === '/' ? 'Inicio' : x.nombre, n: x.n }))))),
    el('p', { class: 'texto-suave texto-chico' }, 'Se cuentan visitas, no personas: quien vuelve otro día cuenta de nuevo. Es anónimo, no se guarda quién es. Para no contar las del equipo, abran una vez la web con ?equipo=1 al final de la dirección en cada teléfono y computador.'));
}
