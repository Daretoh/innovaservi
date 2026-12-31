// Liquidaciones en sombra (etapa 1 del plan para reemplazar a Buk; bóveda: 18 Reemplazar a Buk - plan por etapas).
// SOLO EN LOCAL: calcula la liquidación legal de cada persona del mes con los montos que ya calcula Remuneraciones
// (resumenMes) y los parámetros del mes (legal/parametros.js), para compararla con Buk. No escribe nada en la base.
// Ruta: #/remu.liquidaciones?m=aaaa-mm (piloto en IS Performance).
import { el } from '../../../core/ui/dom.js?v=b08be62e';
import { icono } from '../../../core/ui/iconos.js?v=b08be62e';
import { dinero, hoyISO, moverMes, nombreMes } from '../../../core/ui/formato.js?v=b08be62e';
import { cargarBase, resumenMes, nombreCompleto } from '../datos.js?v=b08be62e';
import { PARAMETROS } from '../legal/parametros.js?v=b08be62e';
import { liquidar } from '../legal/liquidacion.js?v=b08be62e';

const enLocal = ['localhost', '127.0.0.1'].includes(location.hostname) || location.hostname.endsWith('.localhost');

export default async function vista(ctx) {
  const mes = /^\d{4}-\d{2}$/.test(ctx.params.m ?? '') ? ctx.params.m : moverMes(hoyISO().slice(0, 7), -1);
  const titulo = el('header', { class: 'listado-cabecera' }, el('div', {}, el('h1', {}, `Liquidaciones en sombra · ${nombreMes(mes)}`),
    el('p', { class: 'texto-suave' }, 'Prueba para comparar con Buk: no se guarda nada y no tiene valor legal.')));
  if (!enLocal) return el('section', { class: 'listado' }, titulo, el('p', { class: 'aviso-bandeja' }, icono('alerta', { tam: 16 }), 'Esta pantalla solo funciona en local mientras se prueba.'));

  const nav = el('div', { class: 'rs-semana' },
    el('a', { class: 'boton-icono', href: ctx.ruta('remu.liquidaciones', { m: moverMes(mes, -1) }), 'aria-label': 'Mes anterior' }, icono('volver')),
    el('div', { class: 'rs-semana-txt' }, el('span', {}, 'Mes'), el('strong', {}, nombreMes(mes))),
    el('a', { class: 'boton-icono', href: ctx.ruta('remu.liquidaciones', { m: moverMes(mes, 1) }), 'aria-label': 'Mes siguiente' }, icono('derecha')));
  const P = PARAMETROS[mes];
  if (!P) return el('section', { class: 'listado' }, titulo, nav, el('p', { class: 'aviso-bandeja' }, icono('alerta', { tam: 16 }), `Faltan los parámetros legales de ${nombreMes(mes)} (modulos/remu/legal/parametros.js). Por ahora solo está noviembre 2026.`));

  const base = await cargarBase(ctx);
  const [RM, fichas] = await Promise.all([
    resumenMes(ctx, base, mes),
    ctx.api.from('personas').select('id, afp, salud, regimen_afc, cargas, tramo_cargas, fecha_nacimiento').in('id', [...base.vinculos, ...(base.sociosConSueldo ?? [])].map((v) => v.persona_id)),
  ]);
  const ficha = new Map((fichas.data ?? []).map((p) => [p.id, p]));
  const { data: vincs } = await ctx.api.from('persona_empresa').select('persona_id, contrato_indefinido').eq('empresa_id', ctx.empresa.id).is('deleted_at', null);
  const indef = new Map((vincs ?? []).map((v) => [v.persona_id, v.contrato_indefinido]));

  const filas = RM.filas.filter((f) => f.totalMes || f.sueldo).map((f) => ({ f, L: liquidar({ fila: f, persona: ficha.get(f.vinculo.persona_id) ?? {}, vinculo: { contrato_indefinido: indef.get(f.vinculo.persona_id) }, P }) }));
  const suma = (k) => filas.reduce((s, x) => s + (typeof k === 'function' ? k(x) : x.L[k]), 0);
  const abiertos = new Set();

  const detalle = ({ L }) => el('div', { class: 'liq-detalle' },
    el('div', {}, el('h3', {}, 'Haberes'), L.haberes.map((h) => lin(h.concepto, h.monto, h.nota)), lin('Total imponible', L.imponible, null, true),
      L.asignacion ? lin('Asignación familiar (no imponible)', L.asignacion) : null),
    el('div', {}, el('h3', {}, 'Descuentos'), L.descuentos.map((d) => lin(d.concepto, -d.monto)), L.otros ? lin('Otros descuentos', -L.otros) : null,
      lin('Líquido', L.liquido, null, true), L.anticipos ? lin('Anticipos y quincenas ya pagados', -L.anticipos) : null, L.anticipos ? lin('Saldo a pagar', L.aPagar, null, true) : null),
    el('div', {}, el('h3', {}, 'Costo de la empresa'), L.aportes.map((a) => lin(a.concepto, a.monto)), lin('Costo total', L.costoEmpresa, null, true)));

  const tbody = el('tbody', {});
  const pintar = () => tbody.replaceChildren(...filas.flatMap((x) => {
    const id = x.f.vinculo.persona_id;
    const abierto = abiertos.has(id);
    const hoy = x.f.totalMes;
    const tr = el('tr', { class: 'liq-fila', onclick: () => { if (abierto) abiertos.delete(id); else abiertos.add(id); pintar(); } },
      el('td', {}, el('strong', {}, nombreCompleto(x.f.persona)), el('div', { class: 'texto-chico texto-suave' }, x.f.modo === 'fijo' ? 'Fijo' : 'Por hora'),
        x.L.avisos.length ? el('div', { class: 'remu-avisos' }, x.L.avisos.map((a) => el('span', { class: 'remu-aviso', title: a }, icono('alerta', { tam: 12 }), ` ${a}`))) : null),
      el('td', { class: 'num' }, dinero(x.L.imponible)),
      el('td', { class: 'num' }, dinero(x.L.descuentosLegales)),
      el('td', { class: 'num' }, el('strong', {}, dinero(x.L.liquido))),
      el('td', { class: 'num' }, dinero(hoy)),
      el('td', { class: `num ${x.L.liquido - hoy > 0 ? 'pct-bien' : x.L.liquido - hoy < 0 ? 'pct-mal' : ''}` }, dinero(x.L.liquido - hoy)),
      el('td', { class: 'num' }, dinero(x.L.costoEmpresa)));
    return abierto ? [tr, el('tr', { class: 'liq-abierta' }, el('td', { colspan: 7 }, detalle(x)))] : [tr];
  }));
  pintar();

  return el('section', { class: 'listado remu-liquidaciones' },
    titulo, nav,
    el('div', { class: 'aviso-bandeja' }, icono('alerta', { tam: 16 }), el('div', {},
      el('strong', {}, 'Solo en local. '), 'Liquidación calculada con los montos que ya calcula Remuneraciones y los indicadores del mes. Toca una persona para ver su liquidación. ',
      el('details', {}, el('summary', {}, 'Supuestos y lo que falta confirmar'),
        el('ul', {}, ['Fijos: el sueldo de Condiciones de pago es líquido pactado (lo que reciben con las imposiciones ya descontadas); se calcula el sueldo base bruto que deja ese líquido, y lo demás del mes va encima en bruto.', 'Todo lo que paga Remuneraciones se toma como imponible y tributable.', 'La gratificación legal se paga cada mes: 25 % con tope de 4,75 ingresos mínimos ÷ 12.',
          'Salud 7 % (las fichas no tienen plan de Isapre en UF).', 'El Seguro de Cesantía sigue el tipo de contrato de la ficha.', ...P.porConfirmar].map((t) => el('li', {}, t))),
        el('p', { class: 'texto-chico texto-suave' }, `Fuentes: ${P.fuente}.`)))),
    el('div', { class: 'tabla-contenedor tabla-tarjetas' }, el('table', { class: 'tabla' },
      el('thead', {}, el('tr', {}, ['Trabajador', 'Imponible', 'Descuentos legales', 'Líquido legal', 'Hoy en el cierre', 'Diferencia', 'Costo empresa'].map((t, i) => el('th', { class: i ? 'num' : '' }, t)))),
      tbody,
      el('tfoot', {}, el('tr', {}, el('td', {}, el('strong', {}, 'Total')), ...[suma('imponible'), suma('descuentosLegales'), suma('liquido'), suma((x) => x.f.totalMes), suma((x) => x.L.liquido - x.f.totalMes), suma('costoEmpresa')].map((v) => el('td', { class: 'num' }, el('strong', {}, dinero(v)))))))),
  );
}

function lin(concepto, monto, nota = null, fuerte = false) {
  return el('div', { class: `rd-lin${fuerte ? ' rd-lin-total' : ''}` }, el('span', {}, concepto, nota ? el('span', { class: 'texto-chico texto-suave' }, ` · ${nota}`) : null),
    el(fuerte ? 'strong' : 'span', {}, `${monto < 0 ? '−' : ''}${dinero(Math.abs(monto))}`));
}
