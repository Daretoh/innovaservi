// Costo de una faena (2026-12-14, pedido de Enzo): como el detalle de una faena en Mano de obra, sumando las compras
// y gastos: indicadores, gráfico por día (semana en trimestre, mes en año) con mano de obra y compras apiladas, las
// personas que trabajaron y los gastos cargados. Llega con ?k=<texto de la faena> desde Costo por faena,
// Estadísticas o Mano de obra.
import { el } from '../../../core/ui/dom.js?v=fdcb2250';
import { icono } from '../../../core/ui/iconos.js?v=fdcb2250';
import { boton } from '../../../core/ui/tabla.js?v=fdcb2250';
import { avisar } from '../../../core/ui/aviso.js?v=fdcb2250';
import { dinero, horas, hoyISO, rangoMes, sumarDias, lunesDe, numSemana, nombreDia, fechaCorta, fechaLarga, nombreMes } from '../../../core/ui/formato.js?v=fdcb2250';
import { cargarCostoFaenas, periodo, claveDe, partes } from '../faenas.js?v=fdcb2250';
import { agrupar } from '../../remu/manoobra.js?v=fdcb2250';
import { nombreDoc, nombreTercero } from '../datos.js?v=fdcb2250';
import { cargarCssEst } from './estadisticas.js?v=fdcb2250';
import { estadoFaenas, barraPeriodo, kpi } from './faenas.js?v=fdcb2250';

const MES3 = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const corto = (n) => { const a = Math.abs(n); return a >= 1e6 ? `$${(n / 1e6).toFixed(a >= 1e7 ? 0 : 1).replace('.', ',')}M` : a >= 1e3 ? `$${Math.round(n / 1e3)}k` : `$${Math.round(n)}`; };
const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '—');

// Columnas apiladas: mano de obra (color de la empresa) y compras
function grafico(f, P, alto = 170) {
  const hoy = hoyISO();
  const tramos = [];
  if (P.per === 'mes') for (let d = P.ini; d <= P.fin; d = sumarDias(d, 1)) { const n = Number(d.slice(8)); tramos.push({ a: d, b: d, x: n === 1 || n % 5 === 0 ? String(n) : '', t: `${nombreDia(d)} ${fechaCorta(d)}` }); }
  else if (P.per === 'tri') for (let d = lunesDe(P.ini); d <= P.fin; d = sumarDias(d, 7)) { const a = d < P.ini ? P.ini : d; const b = [sumarDias(d, 6), P.fin].sort()[0]; tramos.push({ a, b, x: `S${numSemana(d)}`, t: `Semana ${numSemana(d)} · ${fechaCorta(a)} – ${fechaCorta(b)}` }); }
  else for (const m of P.meses) { const r = rangoMes(m); tramos.push({ a: r.desde, b: r.hasta, x: MES3[Number(m.slice(5)) - 1], t: nombreMes(m) }); }
  for (const t of tramos) { t.mo = 0; t.co = 0; t.min = 0; }
  const en = (fecha) => tramos.find((x) => fecha >= x.a && fecha <= x.b);
  for (const r of f.mo) { const t = en(r.fecha); if (t) { t.mo += r.m; t.min += r.min; } }
  for (const g of f.gastos) { const t = en(g.fecha); if (t) t.co += Number(g.total); }
  const max = Math.max(1, ...tramos.map((t) => Math.max(0, t.mo) + t.co));
  const tope = (() => { const e = 10 ** Math.floor(Math.log10(max * 1.05)); const n = (max * 1.05) / e; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * e; })();
  const titulo = (t) => (t.a > hoy ? `${t.t}: aún no ocurre` : !t.mo && !t.co ? `${t.t}: sin costos`
    : [t.t, t.mo ? `Mano de obra: ${dinero(t.mo)}${t.min ? ` (${horas(Math.round(t.min))})` : ''}` : null, t.co ? `Compras y gastos: ${dinero(t.co)}` : null, `Total: ${dinero(t.mo + t.co)}`].filter(Boolean).join('\n'));
  return el('div', { class: 'fae-grafico' },
    el('div', { class: 'fae-leyenda' }, el('span', { class: 'fae-ley' }, el('i', { class: 'fae-mo' }), 'Mano de obra'), el('span', { class: 'fae-ley' }, el('i', { class: 'fae-co' }), 'Compras y gastos')),
    el('div', { class: 'fae-area', style: `height:${alto}px`, role: 'img', 'aria-label': 'Costo por día' },
      [1, 2, 3, 4].map((g) => el('div', { class: 'fae-guia', style: `bottom:${g * 25}%` }, el('span', {}, corto((tope * g) / 4)))),
      tramos.map((t) => el('div', { class: 'fae-col', title: titulo(t) },
        el('div', { class: 'fae-pilar' },
          t.mo > 0 ? el('i', { class: 'fae-mo', style: `height:${(t.mo / tope) * alto}px` }) : null,
          t.co > 0 ? el('i', { class: 'fae-co', style: `height:${(t.co / tope) * alto}px` }) : null)))),
    el('div', { class: 'fae-ejex' }, tramos.map((t) => el('span', {}, t.x))));
}

export default async function vista(ctx) {
  cargarCssEst();
  const texto = ctx.params?.k ?? '';
  const E = estadoFaenas;
  const P = periodo(E.per, E.ref);
  const volver = el('a', { class: 'volver', href: ctx.ruta('costos.faenas') }, icono('volver'), 'Costo por faena');
  const D = await cargarCostoFaenas(ctx, P);
  const f = D.faenas.find((x) => x.k === claveDe(texto)) ?? { texto, ...partes(texto), mo: [], gastos: [], MO: { m: 0, min: 0, nDias: 0, nPer: 0, dias: new Set() }, compras: 0, total: 0, nDias: 0 };
  const totalPeriodo = D.faenas.reduce((s, x) => s + x.total, 0);
  const prov = (g) => nombreTercero(D.tercero.get(g.tercero_id)) || '—';
  const persona = (pid) => D.personas.get(pid) ?? { nombre: '—', cargo: '', etq: '' };
  const personas = agrupar(f.mo, (r) => r.pid).sort((a, b) => b.m - a.m);
  const totalHoras = f.MO.min;

  const excel = async (b) => {
    b.disabled = true;
    try {
      const { nuevoExcel } = await import('../../../core/excel.js?v=fdcb2250');
      const x = await nuevoExcel(ctx, { titulo: `Costo de ${f.titulo}`, subtitulo: `${[f.cliente, f.sitio].filter(Boolean).join(' · ')} · ${P.etiqueta}` });
      x.tabla({ hoja: 'Resumen', columnas: ['Concepto', { t: 'Monto', tipo: 'dinero' }], filas: [['Mano de obra', Math.round(f.MO.m)], ['Compras y gastos', f.compras]], total: ['Costo total', Math.round(f.total)] });
      if (personas.length) x.tabla({ hoja: 'Personas', columnas: ['Trabajador', 'Cargo', { t: 'Días', tipo: 'numero' }, { t: 'Horas', tipo: 'horas' }, { t: 'Costo', tipo: 'dinero' }],
        filas: personas.map((o) => [persona(o.k).nombre, persona(o.k).cargo, o.nDias, Math.round(o.min), Math.round(o.m)]), total: ['Total', '', '', Math.round(f.MO.min), Math.round(f.MO.m)] });
      if (f.gastos.length) x.tabla({ hoja: 'Compras y gastos', columnas: [{ t: 'Fecha', tipo: 'fecha' }, 'Proveedor', 'Concepto', 'Documento', { t: 'Total', tipo: 'dinero' }],
        filas: f.gastos.map((g) => [g.fecha, prov(g), g.concepto, `${nombreDoc[g.doc_tipo] ?? ''}${g.doc_numero ? ` ${g.doc_numero}` : ''}`, Number(g.total)]), total: ['Total', '', '', '', f.compras] });
      await x.guardar(`costo-faena-${P.meses[0]}`);
      avisar('Excel descargado.');
    } catch (err) { avisar(err.message, 'error'); } finally { b.disabled = false; }
  };

  return el('section', { class: 'listado' },
    volver,
    el('header', { class: 'listado-cabecera' },
      el('div', {}, el('h1', {}, f.titulo || 'Faena'), el('p', { class: 'texto-suave' }, [f.cliente, f.sitio].filter(Boolean).join(' · '))),
      el('div', { class: 'listado-acciones' }, barraPeriodo(ctx, P), ctx.puede('costos', 'exportar') ? boton('Excel', { icono: 'descargar', onclick: (ev) => excel(ev.currentTarget) }) : null)),
    !D.conMO ? el('p', { class: 'aviso-bandeja' }, icono('alerta', { tam: 16 }), ' Solo se muestran las compras: la mano de obra la ve quien tiene Remuneraciones.') : null,
    !f.total ? el('p', { class: 'texto-suave' }, `Esta faena no tiene costos en ${P.etiqueta}. Cambia el período arriba.`) : el('div', { class: 'fae-cuerpo' },
      el('div', { class: 'fae-kpis' },
        kpi('Costo total', dinero(f.total), `${pct(f.total, totalPeriodo)} del costo de las faenas del período`, true),
        D.conMO ? kpi('Mano de obra', dinero(f.MO.m), `${horas(Math.round(totalHoras))} · ${f.MO.nPer} persona${f.MO.nPer === 1 ? '' : 's'}`) : null,
        kpi('Compras y gastos', dinero(f.compras), `${f.gastos.length} registro${f.gastos.length === 1 ? '' : 's'}`),
        totalHoras ? kpi('Costo por hora', dinero(f.total / (totalHoras / 60)), 'costo total ÷ horas trabajadas') : kpi('Días', String(f.nDias), 'con costos')),
      el('div', { class: 'ficha fae-ficha' }, el('h2', {}, P.per === 'mes' ? 'Por día' : P.per === 'tri' ? 'Por semana' : 'Por mes'), grafico(f, P)),
      el('div', { class: 'fae-dos' },
        D.conMO ? el('div', { class: 'ficha fae-ficha' }, el('h2', {}, 'Personas en la faena'),
          personas.length ? el('div', { class: 'tabla-contenedor' }, el('table', { class: 'tabla' },
            el('thead', {}, el('tr', {}, ['Trabajador', 'Días', 'Horas', 'Costo'].map((t, i) => el('th', { class: i ? 'num' : '' }, t)))),
            el('tbody', {}, personas.map((o) => el('tr', {},
              el('td', {}, el('strong', {}, persona(o.k).nombre), el('small', { class: 'texto-suave', style: 'display:block' }, [persona(o.k).etq, persona(o.k).cargo].filter(Boolean).join(' · '))),
              el('td', { class: 'num' }, String(o.nDias)), el('td', { class: 'num' }, horas(Math.round(o.min))), el('td', { class: 'num' }, el('strong', {}, dinero(o.m)))))),
            el('tfoot', {}, el('tr', {}, el('td', {}, 'Total'), el('td', {}), el('td', { class: 'num' }, horas(Math.round(f.MO.min))), el('td', { class: 'num' }, dinero(f.MO.m))))))
            : el('p', { class: 'texto-suave' }, 'Sin horas registradas en esta faena.'),
          el('p', { class: 'texto-suave texto-chico' }, 'Costo = horas, vueltas y la parte del sueldo base, extras y descuentos que corresponde a sus horas (como Mano de obra; sin leyes sociales).')) : null,
        el('div', { class: 'ficha fae-ficha' }, el('h2', {}, 'Compras y gastos'),
          f.gastos.length ? el('div', { class: 'tabla-contenedor' }, el('table', { class: 'tabla' },
            el('thead', {}, el('tr', {}, ['Fecha', 'Proveedor', 'Concepto', 'Total'].map((t, i) => el('th', { class: i === 3 ? 'num' : '' }, t)))),
            el('tbody', {}, f.gastos.map((g) => el('tr', {},
              el('td', { class: 'est-nowrap' }, fechaLarga(g.fecha)), el('td', {}, prov(g)),
              el('td', {}, el('a', { href: ctx.ruta('costos.registro', { id: g.id }) }, g.concepto)),
              el('td', { class: 'num' }, el('strong', {}, dinero(g.total)))))),
            el('tfoot', {}, el('tr', {}, el('td', {}, 'Total'), el('td', {}), el('td', {}), el('td', { class: 'num' }, dinero(f.compras))))))
            : el('p', { class: 'texto-suave' }, 'No hay compras ni gastos cargados a esta faena en el período. Al cargar un gasto, elige la faena en "A qué va".')))));
}
