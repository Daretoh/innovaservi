// Pago semanal (lunes a domingo): totales por día y por trabajador.
// Confirmar el pago (Remuneraciones 008, 2026-11-02): la semana se paga la semana siguiente; al pagar se confirma y
// queda lo pagado a cada uno. Si después cambia algo de esa semana o faltó un saldo, la diferencia se lleva a la semana
// actual o a la siguiente como extra o descuento con su motivo (remu_items.origen_semana), y la semana queda cuadrada.
// Doble VB (Remuneraciones 014, 2026-11-29): si la empresa lo exige (remu_config.vb_pago), antes de pagar cada
// trabajador lleva el VB de revisión (Innova: Jorge) y el de aprobación (otra persona, Innova: Cristopher); recién
// aprobado se registra el pago, con su comprobante (se puede adjuntar después).
import { el } from '../../../core/ui/dom.js?v=7092fa90';
import { icono } from '../../../core/ui/iconos.js?v=7092fa90';
import { boton } from '../../../core/ui/tabla.js?v=7092fa90';
import { abrirFormulario } from '../../../core/ui/modal.js?v=7092fa90';
import { avisar } from '../../../core/ui/aviso.js?v=7092fa90';
import { dinero, horas, hoyISO, lunesDe, sumarDias, nombreDia, fechaCorta, fechaLarga, numSemana } from '../../../core/ui/formato.js?v=7092fa90';
import { cargarBase, calcularRango, nombreCompleto } from '../datos.js?v=7092fa90';
import { coloresFaenas } from '../../../core/ui/faena-color.js?v=7092fa90';
import { subirArchivo, urlFirmada } from '../../../core/adjuntos.js?v=7092fa90';
import { enLocal, ensayo, claveE, cargarVbs, cargarNombres, prepararEnsayo, permisosVb } from '../vb.js?v=7092fa90';
import { cargarCruces, crucesDe, textoCruce } from '../cruces.js?v=7092fa90';
import { chipsAvisos } from '../avisos.js?v=7092fa90';
import { MEDIOS, TIPOS_COMPROBANTE, CAMPO_COMPROBANTE, puedePagarSaldo, cargarSaldos, botonPagarSaldo, chipSaldo, origenesPagados, sumarSemana, saldosNetos, actualizarSaldo } from '../saldos.js?v=7092fa90';

const estado = { lunes: lunesDe(hoyISO()) };


export default async function vista(ctx) {
  if (ctx.params.s) { estado.lunes = lunesDe(ctx.params.s); history.replaceState(null, '', ctx.ruta('remu.semana')); }
  const lunes = estado.lunes;
  const domingo = sumarDias(lunes, 6);
  const base = await cargarBase(ctx);
  const hoyLunes = lunesDe(hoyISO());
  // La semana, sus pagos y (al mirar la actual) si la pasada quedó sin confirmar, en paralelo
  prepararEnsayo(ctx, base.config);
  const vbActivo = !!base.config.vb_pago || ensayo.activo;
  const [R, pagos, { deben: pasada, cambios }, vbs, nombres, cruces] = await Promise.all([
    calcularRango(ctx, base, { desde: lunes, hasta: domingo }),
    cargarPagos(ctx, lunes),
    lunes >= sumarDias(hoyLunes, -7) && lunes <= hoyLunes ? pendientesDe(ctx, base, sumarDias(lunes, -7)) : { deben: [], cambios: new Map() },
    vbActivo ? cargarVbs(ctx, lunes) : new Map(),
    vbActivo ? cargarNombres(ctx) : new Map(),
    // Horas que se pisan con su horario en otra empresa del grupo (Remuneraciones 016): aviso para quien revisa
    cargarCruces(ctx, lunes, domingo),
  ]);
  const origenPagado = await origenesPagados(ctx, R.filas.flatMap((f) => f.items));
  const pendiente = new Map(pasada.map((x) => [x.f.vinculo.persona_id, x]));
  const editar = ctx.puede('remu', 'editar');
  // Quién da cada VB: las cuentas elegidas en Parámetros o, si no hay, quien tiene remu.editar / remu.aprobar
  const pv = permisosVb(ctx, base.config);
  const puedeRevisar = pv.revisar;
  const puedeAprobar = pv.aprobar;
  const vbDe = (f) => vbs.get(f.vinculo.persona_id) ?? null;
  const cambio = (f) => { const v = vbDe(f); return v ? f.total - v.monto : 0; };
  const pagaSaldo = puedePagarSaldo(ctx, base.config);
  const estadoPago = (f) => {
    const id = f.vinculo.persona_id;
    const p = pagos.pago.get(id);
    // Sin pago, pero sumada al pago de otra semana (Remuneraciones 026)
    if (!p) return pagos.sumadaEn.has(id) ? { p: null, saldoEn: pagos.saldoEn.get(id), sumadaEn: pagos.sumadaEn.get(id), dif: f.total - pagos.llevado.get(id) } : { p: null, dif: 0 };
    const saldos = pagos.saldos.get(id) ?? [];
    return { p, saldos, saldoEn: pagos.saldoEn.get(id), dif: f.total - p.monto - (pagos.llevado.get(id) ?? 0) - saldos.reduce((s, x) => s + x.monto, 0) };
  };
  // Saldos de otras semanas que están puestos en esta y todavía no se pagan: se pueden pagar al tiro
  const saldosAqui = (f) => (pagos.pago.has(f.vinculo.persona_id) ? [] : saldosNetos(f.items).filter((s) => s.monto || cambios.get(f.vinculo.persona_id)));

  const accionFila = async (b, fn, texto) => {
    b.disabled = true;
    try { await fn(); avisar(texto); ctx.refrescar(); } catch (e) { avisar(e.message, 'error'); b.disabled = false; }
  };
  // Lo que se le debe de la semana pasada, en su propia fila: un botón lo suma al pago de esta (Remuneraciones 026)
  const debeAntes = (personaId) => {
    const x = pendiente.get(personaId);
    if (!x || pagos.pago.has(personaId)) return null;
    const origen = sumarDias(lunes, -7);
    return el('div', { class: 'remu-saldo-aqui' }, el('span', { class: 'texto-chico pct-medio' }, `Se le debe sem. ${numSemana(origen)}: ${dinero(x.falta)}`),
      ctx.puede('remu', 'crear') && !ensayo.activo ? boton('Sumar', { icono: 'mas', title: `Sumarlo al pago de la semana ${numSemana(lunes)}`, onclick: (ev) => accionFila(ev.currentTarget,
        () => sumarSemana(ctx, { personaId, origen, semana: lunes, monto: x.falta }), `${dinero(x.falta)} sumado a la semana ${numSemana(lunes)}.`) }) : null);
  };
  const saldoEnFila = (f, it) => {
    const conPago = origenPagado.has(`${it.origen_semana}|${f.vinculo.persona_id}`);
    // La semana de origen volvió a cambiar: un toque deja el saldo al día
    const dif = it.origen_semana === sumarDias(lunes, -7) ? cambios.get(f.vinculo.persona_id) ?? 0 : 0;
    const texto = it.monto < 0 ? `Descuenta saldo sem. ${numSemana(it.origen_semana)}: ${dinero(-it.monto)}` : `Incluye saldo sem. ${numSemana(it.origen_semana)}: ${dinero(it.monto)}`;
    if (dif) {
      return el('div', { class: 'remu-saldo-aqui' }, el('span', { class: 'texto-chico pct-medio' }, `${texto}. Ahora es ${dinero(it.monto + dif)}`),
        ctx.puede('remu', 'crear') && !ensayo.activo ? boton('Actualizar saldo', { icono: 'check', onclick: (ev) => accionFila(ev.currentTarget,
          () => actualizarSaldo(ctx, { personaId: f.vinculo.persona_id, origen: it.origen_semana, semana: lunes, dif }), `Saldo actualizado: ${dinero(it.monto + dif)}.`) }) : null);
    }
    return el('div', { class: 'remu-saldo-aqui' }, el('span', { class: 'texto-chico' }, texto),
      conPago ? (pagaSaldo && it.item && it.monto > 0 ? botonPagarSaldo(ctx, { persona: f.persona, personaId: f.vinculo.persona_id, origen: it.origen_semana, monto: it.monto, item: it.item }) : null)
        : ctx.puede('remu', 'eliminar') && !ensayo.activo ? boton('Quitar', { title: `Vuelve a quedar por pagar en la semana ${numSemana(it.origen_semana)}`, onclick: (ev) => accionFila(ev.currentTarget, async () => {
          const { data, error } = await ctx.api.from('remu_items').delete().in('id', it.ids).select('id');
          if (error || !data?.length) throw new Error(error?.message ?? 'No se pudo quitar.');
        }, `Quitado: vuelve a quedar por pagar en la semana ${numSemana(it.origen_semana)}.`) }) : null);
  };

  const mover = (n) => { estado.lunes = sumarDias(estado.lunes, n * 7); ctx.refrescar(); };
  // Como InnovaGestión: la semana en una tarjeta, la franja con el total a pagar, los 7 días y una sola tabla
  // (spot primero y fijos al final, con su fila destacada).
  const nav = el('div', { class: 'rs-semana' },
    el('button', { type: 'button', class: 'boton-icono', 'aria-label': 'Semana anterior', onclick: () => mover(-1) }, icono('volver')),
    el('div', { class: 'rs-semana-txt' }, el('span', {}, `Semana ${numSemana(lunes)}`), el('strong', {}, `${fechaCorta(lunes)} – ${fechaCorta(domingo)}`)),
    boton('Hoy', { onclick: () => { estado.lunes = lunesDe(hoyISO()); ctx.refrescar(); } }),
    el('button', { type: 'button', class: 'boton-icono', 'aria-label': 'Semana siguiente', onclick: () => mover(1) }, icono('derecha')));


  const dias = el('div', { class: 'rs-dias' }, [0, 1, 2, 3, 4, 5, 6].map((i) => {
    const f = sumarDias(lunes, i);
    const d = R.porDia[f];
    const feriado = R.feriados.get(f);
    return el('a', { class: `rs-dia${f === hoyISO() ? ' hoy' : ''}${d?.monto ? '' : ' cero'}${feriado ? ' feriado' : ''}`, href: ctx.ruta('remu.dia', { f }), title: `${feriado ? `${feriado} · ` : ''}Ver el detalle del día` },
      el('span', { class: 'rs-dia-nom' }, nombreDia(f), el('b', {}, String(Number(f.slice(8))))),
      el('span', { class: 'rs-dia-monto' }, d?.monto ? dinero(d.monto) : '—'),
      feriado ? el('span', { class: 'rs-dia-h' }, 'Feriado') : d?.min ? el('span', { class: 'rs-dia-h' }, horas(d.min)) : null);
  }));

  // Faenas del trabajador en la semana (plegadas): una tarjeta por faena con el color de la faena, días y horas
  const colorFaena = coloresFaenas(R.filas.flatMap((f) => f.detalle.flatMap((d) => (d.faenas ?? []).map((x) => x.faena))));
  const faenasDe = (f) => {
    const por = new Map();
    for (const d of f.detalle) for (const x of d.faenas ?? []) { if (!x.faena) continue; const o = por.get(x.faena) ?? []; o.push(`${nombreDia(d.fecha)} ${Number(d.fecha.slice(8))} · ${horas(x.min)}`); por.set(x.faena, o); }
    if (!por.size) return null;
    return el('details', { class: 'rs-faenas', onclick: (ev) => ev.stopPropagation() },
      el('summary', {}, icono('abajo', { tam: 12 }), `ver ${por.size} faena${por.size > 1 ? 's' : ''}`),
      el('div', { class: 'rs-faenas-lista' }, [...por].map(([fa, ds]) => el('div', { class: 'rs-faena', style: `--faena:${colorFaena(fa)}` },
        el('strong', {}, fa), el('span', {}, ds.join('  ·  '))))));
  };
  const m = (v, neg) => (v ? `${neg ? '−' : ''}${dinero(v)}` : el('span', { class: 'rs-cero' }, '—'));

  const filas = R.filas.map((f) => {
    const href = ctx.ruta('remu.detalle', { p: f.vinculo.persona_id, s: lunes });
    const fijo = f.modo === 'fijo';
    const desc = [f.cargo?.nombre ?? f.vinculo.cargo, fijo ? `fijo${f.ventana ? ` ${f.ventana}` : f.jornadaHoras ? ` ${f.jornadaHoras}h/día` : ''}` : null].filter(Boolean).join(' · ');
    const fila = el('tr', { class: fijo ? 'rs-fijo' : '', title: 'Ver el detalle, ajustar días y extras' },
      el('td', { class: 'rs-nombre' },
        el('div', { class: 'rs-persona' },
          el('div', {}, el('a', { href }, nombreCompleto(f.persona)),
            el('div', { class: 'rs-sub' }, desc || '—', f.vh ? null : el('span', { class: 'pct-mal', title: 'Sin trato ni valor hora' }, ' · sin valor hora')),
            chipCruce(crucesDe(cruces, f.vinculo.persona_id)), chipsAvisos(f, href))),
        faenasDe(f)),
      el('td', {}, String(f.dias)),
      el('td', {}, horas(f.totMin), fijo ? el('div', { class: 'rs-sub rs-sub-fijo' }, `− ${horas(f.totMin - f.pagoMin)} = ${horas(f.pagoMin)} extra`) : null),
      el('td', {}, m(f.baseContable)),
      el('td', {}, m(f.montoVueltas)),
      el('td', { class: 'pct-bien' }, m(f.extra)),
      el('td', { class: 'pct-mal' }, m(f.descuento, true)),
      el('td', { class: 'rs-tot' }, dinero(f.total), f.hayAjuste ? el('div', { class: 'rs-sub', title: 'Hay días con ajuste contable' }, `real ${dinero(f.real)}`) : null),
      el('td', { class: 'rs-pago' }, celdaPago(ctx, f, estadoPago(f), lunes, editar, vbActivo ? { vb: vbDe(f), cambio: cambio(f), nombres, puede: puedeRevisar || puedeAprobar } : null, pagaSaldo),
        saldosAqui(f).map((it) => saldoEnFila(f, it)), debeAntes(f.vinculo.persona_id)));
    fila.addEventListener('click', (ev) => { if (!ev.target.closest('a, button, input, details')) location.hash = href; });
    return fila;
  });

  // A quien se le debe la semana pasada y no trabajó en esta: una fila propia, para poder sumarlo igual
  for (const { f } of pasada) {
    const id = f.vinculo.persona_id;
    if (pagos.pago.has(id) || R.filas.some((x) => x.vinculo.persona_id === id)) continue;
    filas.push(el('tr', {},
      el('td', { class: 'rs-nombre' }, el('div', { class: 'rs-persona' }, el('div', {}, nombreCompleto(f.persona), el('div', { class: 'rs-sub' }, 'Sin horas esta semana')))),
      ['0', '—', '—', '—', '—', '—', '—'].map((t) => el('td', {}, el('span', { class: 'rs-cero' }, t))),
      el('td', { class: 'rs-pago' }, debeAntes(id))));
  }

  const acciones = [];
  const porPagar = R.filas.filter((f) => !pagos.pago.has(f.vinculo.persona_id) && !pagos.sumadaEn.has(f.vinculo.persona_id) && f.total !== 0);
  // Con doble VB: revisar (los que no tienen VB o cambiaron), aprobar (revisados por otra persona y sin cambios) y pagar (aprobados)
  const revisables = porPagar.filter((f) => { const v = vbDe(f); return !v || (!v.aprobado_at && cambio(f)); });   // sin VB o que cambiaron después de revisarlos
  const aprobables = porPagar.filter((f) => { const v = vbDe(f); return v && !v.aprobado_at && !cambio(f) && (ensayo.activo || v.revisado_por !== ctx.usuario.id); });
  const pagables = porPagar.filter((f) => vbDe(f)?.aprobado_at && !cambio(f));
  const vbAcciones = [];
  if (vbActivo) {
    // Los botones de los VB van en la franja de los pasos (donde se mira), no arriba junto al título
    if (puedeRevisar && revisables.length) vbAcciones.push(boton(`Dar VB de revisión a ${revisables.length === 1 ? 'el que falta' : `los ${revisables.length} que faltan`}`, { icono: 'check', onclick: () => darVb(ctx, 'revisar', revisables, lunes, vbDe, cambio) }));
    if (puedeAprobar && aprobables.length) vbAcciones.push(boton(`Aprobar ${aprobables.length === 1 ? 'el revisado' : `los ${aprobables.length} revisados`}`, { icono: 'check', onclick: () => darVb(ctx, 'aprobar', aprobables, lunes, vbDe, cambio) }));
    if (editar && pv.pagar && !pagos.sinTabla && pagables.length) vbAcciones.push(boton(`Registrar pago de ${pagables.length === 1 ? 'el aprobado' : `los ${pagables.length} aprobados`}`, { icono: 'dinero', tipo: 'primario', onclick: () => confirmar(ctx, pagables, lunes, true) }));
  } else if (editar && !pagos.sinTabla && porPagar.length) acciones.push(boton(`Confirmar pago (${porPagar.length})`, { icono: 'check', tipo: 'primario', onclick: () => confirmar(ctx, porPagar, lunes) }));
  const pagadas = R.filas.filter((f) => pagos.pago.has(f.vinculo.persona_id));
  // Franja del total: antes de pagar, "Total a pagar"; con pagos, lo pagado (según lo registrado) y lo que falta, con nombres
  const conMonto = R.filas.filter((f) => (f.total !== 0 && !pagos.sumadaEn.has(f.vinculo.persona_id)) || pagos.pago.has(f.vinculo.persona_id));
  const montoPagado = pagadas.reduce((s, f) => s + (Number(pagos.pago.get(f.vinculo.persona_id).monto) || 0) + (pagos.saldos.get(f.vinculo.persona_id) ?? []).reduce((a, x) => a + x.monto, 0), 0);
  const montoFalta = porPagar.reduce((s, f) => s + f.total, 0);
  const nombresDe = (lista) => lista.map((f) => nombreCompleto(f.persona)).join(', ');
  const totalBanda = !pagadas.length
    ? el('div', { class: 'rs-total' }, el('span', {}, 'Total a pagar'), el('strong', {}, dinero(R.total - R.filas.filter((f) => pagos.sumadaEn.has(f.vinculo.persona_id)).reduce((s, f) => s + f.total, 0))))
    : el('div', { class: `rs-total rs-total-pagos${porPagar.length ? '' : ' completo'}` },
      el('div', { class: 'rs-total-parte' },
        el('span', {}, porPagar.length ? `Pagado a ${pagadas.length} de ${conMonto.length}` : `Semana pagada (${pagadas.length} ${pagadas.length === 1 ? 'persona' : 'personas'})`,
          pagos.pagadoEl ? ` · ${fechaLarga(pagos.pagadoEl)}` : ''),
        el('strong', {}, dinero(montoPagado))),
      porPagar.length ? el('div', { class: 'rs-total-parte rs-total-falta' },
        el('span', {}, `Falta pagar a ${porPagar.length}: ${nombresDe(porPagar)}`),
        el('strong', {}, dinero(montoFalta))) : null);
  const conDif = R.filas.filter((f) => estadoPago(f).dif !== 0);
  if (ctx.puede('remu', 'exportar') && R.filas.length) {
    acciones.push(boton('PDF', { icono: 'descargar', onclick: (ev) => exportarPdf(ctx, R, lunes, domingo, ev.currentTarget) }));
  }

  return el('section', { class: 'listado remu-semanal' },
    el('header', { class: 'listado-cabecera' },
      el('h1', {}, 'Remuneraciones', el('span', { class: 'rs-cnt' }, `${R.filas.length} ${R.filas.length === 1 ? 'trabajador' : 'trabajadores'}`)),
      el('div', { class: 'listado-acciones' }, acciones)),
    base.config.periodo === 'mensual' ? el('p', { class: 'aviso-bandeja' }, icono('alerta', { tam: 16 }), 'Esta empresa paga mensual: el pago (con bono por autos y extras del mes) está en ', ctx.hayVista?.('remu.pagomes') ? el('a', { href: ctx.ruta('remu.pagomes') }, 'Pago mensual') : el('a', { href: ctx.ruta('remu.mes') }, 'Cierre del mes'), '.') : null,
    ensayo.activo ? barraEnsayo(ctx, base.config, nombres) : null,
    nav,
    totalBanda,
    avisoCruces(R.filas, cruces),
    vbActivo && porPagar.length ? resumenVb(porPagar, vbDe, cambio, base.config, nombres, vbAcciones) : null,
    // El total ya dice lo pagado: este aviso queda solo si hay diferencias por llevar a otra semana
    conDif.length ? el('p', { class: `aviso-bandeja${conDif.length ? '' : ' aviso-ok'}` }, icono(conDif.length ? 'alerta' : 'check', { tam: 16 }),
      `Pago confirmado a ${pagadas.length} de ${conMonto.length}${pagos.pagadoEl ? ` (pagado el ${fechaLarga(pagos.pagadoEl)})` : ''}`,
      conDif.length ? ` · ${conDif.length} con diferencia por pagar o llevar a otra semana.` : '.') : null,
    dias,
    R.diasRepetidos ? el('p', { class: 'aviso-bandeja' }, icono('alerta', { tam: 16 }),
      `${R.diasRepetidos} ${R.diasRepetidos === 1 ? 'día con horas repetidas o solapadas' : 'días con horas repetidas o solapadas'} (contadas una vez).`) : null,
    filas.length
      ? el('div', { class: 'rs-scroll' }, el('table', { class: 'rs-tabla' },
        el('thead', {}, el('tr', {}, ['Trabajador', 'Días', 'Horas', 'Base', 'Vueltas', 'Extras', 'Desc.', 'Total', 'Pago'].map((t) => el('th', {}, t)))),
        el('tbody', {}, filas)))
      : el('div', { class: 'rs-vacio' }, 'Sin horas ni pagos esta semana.', el('span', {}, 'Cambia de semana o revisa las horas en Asistencia → Registro de horas.')),
  );
}

// ---------------------------------------------------------------- Pagos confirmados

const conSigno = (it) => (it.tipo === 'extra' ? it.monto : -it.monto);
const rango = (lunes) => `${fechaCorta(lunes)} al ${fechaCorta(sumarDias(lunes, 6))}`;

// Pagos confirmados de una semana y lo ya llevado a otras semanas (por persona)
async function cargarPagos(ctx, lunes) {
  const e = ctx.empresa.id;
  const [pg, it, saldos] = await Promise.all([
    ctx.api.from('remu_pagos_semana').select('*').eq('empresa_id', e).eq('semana', lunes).is('anulado_at', null),
    ctx.api.from('remu_items').select('persona_id, tipo, monto, semana').eq('empresa_id', e).eq('origen_semana', lunes),
    cargarSaldos(ctx, lunes),
  ]);
  const pago = new Map((pg.data ?? []).map((p) => [p.persona_id, p]));
  const llevado = new Map();
  for (const x of it.data ?? []) llevado.set(x.persona_id, (llevado.get(x.persona_id) ?? 0) + conSigno(x));
  // Sin pago propio y con un saldo positivo puesto en otra semana: se paga allá
  const sumadaEn = new Map((it.data ?? []).filter((x) => x.tipo === 'extra' && !pago.has(x.persona_id)).map((x) => [x.persona_id, x.semana]));
  // Dónde está puesto el saldo de cada persona, si esa semana aún no se le paga (ahí se actualiza)
  const saldoEn = new Map();
  const semanas = [...new Set((it.data ?? []).map((x) => x.semana))];
  if (semanas.length) {
    const { data, error } = await ctx.api.from('remu_pagos_semana').select('semana, persona_id').eq('empresa_id', e).in('semana', semanas).is('anulado_at', null);
    const pagada = new Set((data ?? []).map((x) => `${x.semana}|${x.persona_id}`));
    if (!error) for (const x of it.data) if (!pagada.has(`${x.semana}|${x.persona_id}`)) saldoEn.set(x.persona_id, x.semana);
  }
  const fechas = [...new Set((pg.data ?? []).map((p) => p.pagado_el))];
  if (ensayo.activo) for (const x of ensayo.pagos.values()) if (x.semana === lunes) pago.set(x.persona_id, x);
  return { pago, llevado, sumadaEn, saldoEn, saldos, pagadoEl: fechas.length === 1 ? fechas[0] : null, sinTabla: !!pg.error };
}

// Quienes quedaron sin pago en una semana en que ya se pagó a otros, con lo que falta (si no se ha pagado a nadie, la
// semana completa está por pagar y no se avisa de cada uno)
async function pendientesDe(ctx, base, lunes) {
  const nada = { deben: [], cambios: new Map() };
  try {
    const [R, P] = await Promise.all([calcularRango(ctx, base, { desde: lunes, hasta: sumarDias(lunes, 6) }), cargarPagos(ctx, lunes)]);
    if (P.sinTabla || !P.pago.size) return nada;
    // Ya pagadas que cambiaron después de poner su saldo en otra semana: la diferencia se agrega a ese saldo
    const cambios = new Map();
    for (const f of R.filas) {
      const id = f.vinculo.persona_id;
      if (!P.saldoEn.has(id)) continue;
      const pagado = (P.pago.get(id)?.monto ?? 0) + (P.saldos.get(id) ?? []).reduce((s, x) => s + x.monto, 0);
      const dif = f.total - pagado - (P.llevado.get(id) ?? 0);
      if (dif) cambios.set(id, dif);
    }
    // Los externos no se pagan aquí (facturan)
    const deben = R.filas.filter((f) => !P.pago.has(f.vinculo.persona_id) && !P.saldoEn.has(f.vinculo.persona_id))
      .map((f) => ({ f, falta: f.total - (P.llevado.get(f.vinculo.persona_id) ?? 0) })).filter((x) => x.falta > 0);
    return { deben, cambios };
  } catch { return nada; }
}

function celdaPago(ctx, f, { p, dif, saldos = [], sumadaEn = null, saldoEn = null }, lunes, editar, vbInfo = null, pagaSaldo = false) {
  // Cambió después de llevar su saldo a otra semana: se actualiza ese saldo, sin formulario
  const actualizar = dif && saldoEn && editar && !ensayo.activo ? boton('Actualizar saldo', { icono: 'check', title: `Deja al día el saldo puesto en la semana ${numSemana(saldoEn)}`, onclick: async (ev) => {
    const b = ev.currentTarget; b.disabled = true;
    try { await actualizarSaldo(ctx, { personaId: f.vinculo.persona_id, origen: lunes, semana: saldoEn, dif }); avisar(`Saldo de la semana ${numSemana(saldoEn)} actualizado.`); ctx.refrescar(); }
    catch (e) { avisar(e.message, 'error'); b.disabled = false; }
  } }) : null;
  if (sumadaEn) {
    return el('div', { class: 'remu-pago', onclick: (ev) => ev.stopPropagation() },
      el('a', { class: 'chip chip-prox', href: ctx.ruta('remu.semana', { s: sumadaEn }), title: 'Ver esa semana' }, `Se paga en la semana ${numSemana(sumadaEn)}`),
      dif ? el('span', { class: `texto-chico ${dif > 0 ? 'pct-bien' : 'pct-mal'}`, title: 'Cambió después de sumarla' }, `${dif > 0 ? 'Falta' : 'Sobra'} ${dinero(Math.abs(dif))}`) : null,
      actualizar ? actualizar : dif && editar && !ensayo.activo ? boton('Llevar', { icono: 'mas', onclick: () => llevar(ctx, f, lunes, dif) }) : null);
  }
  if (!p && vbInfo) return f.total === 0 ? el('span', { class: 'rs-cero', title: 'Sin monto esta semana: no necesita VB ni pago' }, 'Sin monto') : celdaVb(ctx, f, lunes, vbInfo);
  if (!p) return el('span', { class: 'chip chip-pend' }, 'Por pagar');
  return el('div', { class: 'remu-pago', onclick: (ev) => ev.stopPropagation() },
    el('button', { type: 'button', class: 'chip chip-ok remu-pago-chip', title: 'Ver el pago (o anularlo)', onclick: () => verPago(ctx, f, p, editar) }, `Pagado ${fechaCorta(p.pagado_el)}`),
    p.comprobante_ruta ? el('button', { type: 'button', class: 'boton-icono', title: 'Ver comprobante', 'aria-label': 'Ver comprobante', onclick: (ev) => abrirComprobante(ctx, p, ev.currentTarget) }, icono('documento', { tam: 16 }))
      : editar ? el('button', { type: 'button', class: 'boton-icono', title: 'Adjuntar comprobante', 'aria-label': 'Adjuntar comprobante', onclick: () => adjuntarComprobante(ctx, [p], f.persona) }, icono('arriba', { tam: 16 })) : null,
    dif ? el('span', { class: `texto-chico ${dif > 0 ? 'pct-bien' : 'pct-mal'}`, title: 'Cambió después de pagar: llévalo a la semana en que se paga' }, `${dif > 0 ? 'Falta' : 'Sobra'} ${dinero(Math.abs(dif))}`) : null,
    saldos.map((s) => chipSaldo(ctx, s, f.persona, pagaSaldo)),
    dif > 0 && pagaSaldo && !actualizar ? botonPagarSaldo(ctx, { persona: f.persona, personaId: f.vinculo.persona_id, origen: lunes, monto: dif }) : null,
    actualizar ? actualizar : editar && !ensayo.activo ? boton(dif ? 'Llevar' : 'Saldo', { icono: 'mas', onclick: () => llevar(ctx, f, lunes, dif) }) : null);
}

function confirmar(ctx, filas, lunes, conVb = false) {
  const total = filas.reduce((s, f) => s + f.total, 0);
  abrirFormulario({
    titulo: `${conVb ? 'Registrar pago' : 'Confirmar pago'} · semana ${numSemana(lunes)}`,
    mensaje: `${rango(lunes)}. ${conVb ? 'Solo aparecen los que tienen los dos VB. ' : ''}Queda registrado lo pagado a cada uno con el detalle de hoy (${dinero(total)} en total). Si después cambia algo de la semana, la diferencia se lleva a otra semana con su motivo.`,
    campos: [
      { id: 'personas', etiqueta: 'Trabajadores pagados', tipo: 'checks', opciones: filas.map((f) => [f.vinculo.persona_id, `${nombreCompleto(f.persona)} · ${dinero(f.total)}`]), valor: filas.map((f) => f.vinculo.persona_id) },
      { id: 'fecha', etiqueta: 'Fecha de pago', tipo: 'date', requerido: true, valor: hoyISO() },
      { id: 'medio', etiqueta: 'Medio', opciones: MEDIOS, valor: 'transferencia' },
      { id: 'nota', etiqueta: 'Nota (opcional)' },
      { id: 'comprobante', ...CAMPO_COMPROBANTE },
    ],
    textoGuardar: conVb ? 'Registrar pago' : 'Confirmar pago',
    alGuardar: async (v) => {
      const elegidas = filas.filter((f) => v.personas.includes(f.vinculo.persona_id));
      if (!elegidas.length) throw new Error('Marca al menos un trabajador.');
      if (ensayo.activo) {
        const url = v.comprobante ? URL.createObjectURL(v.comprobante) : null;
        for (const f of elegidas) {
          ensayo.pagos.set(claveE(lunes, f.vinculo.persona_id), { id: `ensayo-${++ensayo.n}`, persona_id: f.vinculo.persona_id, semana: lunes, monto: f.total, pagado_el: v.fecha, medio: v.medio, nota: v.nota.trim() || null,
            detalle: { dias: f.dias, min: f.totMin, base: f.baseContable, vueltas: f.montoVueltas, extra: f.extra, descuento: f.descuento },
            comprobante_ruta: url ? 'ensayo' : null, comprobante_nombre: v.comprobante?.name ?? null, _url: url });
        }
        avisar(`Ensayo: pago registrado a ${elegidas.length} (no se guardó en la base).`);
        ctx.refrescar();
        return;
      }
      const { data, error } = await ctx.api.from('remu_pagos_semana').insert(elegidas.map((f) => ({
        empresa_id: ctx.empresa.id, persona_id: f.vinculo.persona_id, semana: lunes, monto: f.total, pagado_el: v.fecha, medio: v.medio, nota: v.nota.trim() || null,
        detalle: { dias: f.dias, min: f.totMin, base: f.baseContable, vueltas: f.montoVueltas, extra: f.extra, descuento: f.descuento, real: f.real },
      }))).select('id');
      if (error) throw new Error(error.message);
      if (v.comprobante) {
        try { await guardarComprobante(ctx, data ?? [], v.comprobante); } catch (e) { avisar(`El pago quedó registrado, pero el comprobante no se subió: ${e.message}`, 'error'); }
      }
      avisar(`Pago confirmado: ${elegidas.length} trabajador${elegidas.length === 1 ? '' : 'es'}, ${dinero(elegidas.reduce((s, f) => s + f.total, 0))}.`);
      ctx.refrescar();
    },
  });
}

// Lleva una diferencia (o un saldo que faltó) a la semana en que se paga, como extra o descuento con su motivo
function llevar(ctx, f, lunes, dif) {
  const hoyLunes = lunesDe(hoyISO());
  // Desde la semana pasada (se paga en esta) hasta la próxima, siempre después de la semana del saldo
  const semanas = [-7, 0, 7].map((n) => sumarDias(hoyLunes, n)).filter((s) => s > lunes);
  if (!semanas.length) semanas.push(sumarDias(lunes, 7));
  const primera = semanas[0];
  const opciones = semanas.map((s) => [s, `Semana ${numSemana(s)} · ${rango(s)}${s === hoyLunes ? ' (esta semana)' : ''}`]);
  abrirFormulario({
    titulo: dif ? 'Llevar la diferencia a otro pago' : 'Agregar un saldo a otro pago',
    mensaje: `${nombreCompleto(f.persona)} · semana ${numSemana(lunes)} (${rango(lunes)}).${dif ? ` La semana cambió en ${dif > 0 ? '+' : '−'}${dinero(Math.abs(dif))}.` : ''}`,
    campos: [
      { id: 'tipo', etiqueta: 'Tipo', opciones: [['extra', 'Se le debe (se suma al pago)'], ['descuento', 'Se le pagó de más (se descuenta)']], valor: dif < 0 ? 'descuento' : 'extra' },
      { id: 'monto', etiqueta: 'Monto ($)', tipo: 'number', requerido: true, valor: dif ? String(Math.abs(dif)) : '' },
      { id: 'semana', etiqueta: 'Se paga en', opciones, valor: primera },
      { id: 'motivo', etiqueta: 'Motivo (queda en el detalle del pago)', tipo: 'textarea', requerido: true },
    ],
    textoGuardar: 'Agregar al pago',
    alGuardar: async (v) => {
      const monto = Math.round(Number(v.monto));
      if (!(monto > 0)) throw new Error('Indica un monto mayor que cero.');
      if (!v.motivo.trim()) throw new Error('Indica el motivo.');
      const { data: ya } = await ctx.api.from('remu_pagos_semana').select('id').eq('empresa_id', ctx.empresa.id).eq('semana', v.semana).eq('persona_id', f.vinculo.persona_id).is('anulado_at', null).limit(1);
      if (ya?.length) throw new Error(`La semana ${numSemana(v.semana)} ya está pagada: elige otra${dif > 0 ? ' o usa Pagar saldo' : ''}.`);
      const { error } = await ctx.api.from('remu_items').insert({
        empresa_id: ctx.empresa.id, persona_id: f.vinculo.persona_id, semana: v.semana, tipo: v.tipo, monto,
        concepto: `Saldo semana ${numSemana(lunes)} (${rango(lunes)})`, nota: v.motivo.trim(),
        // Solo una diferencia de la semana lleva su origen (sus horas ya cuentan en el costo); un monto agregado a mano es un extra más
        origen_semana: dif ? lunes : null,
      });
      if (error) throw new Error(error.message);
      avisar(`Agregado al pago de la semana ${numSemana(v.semana)}.`);
      ctx.refrescar();
    },
  });
}

function verPago(ctx, f, p, editar) {
  const d = p.detalle ?? {};
  abrirFormulario({
    titulo: `Pago de ${nombreCompleto(f.persona)}`,
    mensaje: `Pagado el ${fechaLarga(p.pagado_el)}${p.medio ? ` por ${MEDIOS.find(([k]) => k === p.medio)?.[1].toLowerCase()}` : ''}: ${dinero(p.monto)}. `
      + `Al confirmar: ${d.dias ?? '—'} días, ${horas(d.min ?? 0)}, base ${dinero(d.base)}, vueltas ${dinero(d.vueltas)}, extras ${dinero(d.extra)}, descuentos ${dinero(d.descuento)}.`
      + `${p.nota ? ` Nota: ${p.nota}.` : ''}${p.comprobante_nombre ? ` Comprobante: ${p.comprobante_nombre}.` : ' Sin comprobante.'}${editar ? ' Para anularlo (p. ej. si se confirmó por error), escribe el motivo.' : ''}`,
    campos: editar ? [{ id: 'motivo', etiqueta: 'Motivo para anular', tipo: 'textarea' }] : [],
    textoGuardar: editar ? 'Anular pago' : 'Cerrar',
    alGuardar: async (v) => {
      if (!editar) return;
      if (!v.motivo?.trim()) throw new Error('Para anular, escribe el motivo.');
      if (String(p.id).startsWith('ensayo-')) { ensayo.pagos.delete(claveE(p.semana, p.persona_id)); avisar('Ensayo: pago anulado.'); ctx.refrescar(); return; }
      const { error } = await ctx.api.from('remu_pagos_semana').update({ anulado_at: new Date().toISOString(), anulado_motivo: v.motivo.trim() }).eq('id', p.id);
      if (error) throw new Error(error.message);
      avisar('Pago anulado: esa persona vuelve a quedar por pagar en la semana.');
      ctx.refrescar();
    },
  });
}

// ---------------------------------------------------------------- Horas que se pisan con otra empresa (Remuneraciones 016)

function chipCruce({ dias, min }) {
  if (!dias.length) return null;
  const detalle = dias.map((d) => `${nombreDia(d.fecha)} ${Number(d.fecha.slice(8))}: ${d.lista.map(textoCruce).join(' · ')}`).join('\n');
  return el('div', { class: 'rs-cruce', title: detalle }, icono('alerta', { tam: 12 }),
    ` Se pisa con ${dias[0].lista[0].otra_empresa}: ${dias.length} día${dias.length > 1 ? 's' : ''}, ${horas(min)}`);
}

function avisoCruces(filas, cruces) {
  const con = filas.filter((f) => crucesDe(cruces, f.vinculo.persona_id).dias.length);
  if (!con.length) return null;
  return el('p', { class: 'aviso-bandeja' }, icono('alerta', { tam: 16 }),
    `${con.length === 1 ? nombreCompleto(con[0].persona) + ' tiene' : `${con.length} trabajadores tienen`} horas que se pisan con su horario en otra empresa del grupo. `,
    'Revísalo antes de dar el VB: si ese tiempo no trabajó aquí, corrige el monto del día (entra a la persona para ver cada día).');
}

// ---------------------------------------------------------------- Doble VB (Remuneraciones 014)

// Ensayo (solo en local): se ve la pantalla como la verá cada uno; nada se guarda en la base
function barraEnsayo(ctx, cfg, nombres) {
  const quien = (lista, otro) => (lista?.length ? nombres.get(lista[0]) ?? otro : otro);
  const rol = (r, texto) => el('button', { type: 'button', class: `pestana${ensayo.rol === r ? ' activa' : ''}`, 'aria-pressed': String(ensayo.rol === r),
    onclick: () => { ensayo.rol = r; ctx.refrescar(); } }, texto);
  return el('div', { class: 'aviso-bandeja rs-ensayo' },
    el('div', {}, el('strong', {}, 'Ensayo: '), 'nada de esta pantalla se guarda en la base; al recargar se borra. Elige cómo verla:'),
    el('div', { class: 'pestanas rs-ensayo-roles' },
      rol('revisa', `Como ${quien(cfg.vb_revisan, 'quien revisa')} (revisa)`),
      rol('aprueba', `Como ${quien(cfg.vb_aprueban, 'quien aprueba')} (aprueba)`),
      rol('paga', 'Como quien paga')),
    el('a', { href: ctx.ruta('remu.semana', { ensayo: '0' }) }, 'Salir del ensayo'));
}



// Franja con el avance de los VB de la semana: quién revisa, quién aprueba y cuántos van en cada paso
function resumenVb(porPagar, vbDe, cambio, cfg, nombres, botones = []) {
  const quien = (lista) => (lista?.length ? lista.map((u) => nombres.get(u) ?? 'otra cuenta').join(' o ') : null);
  const sinVb = porPagar.filter((f) => !vbDe(f)).length;
  const listaCambio = porPagar.filter((f) => vbDe(f) && cambio(f));
  const cambiaron = listaCambio.length;
  const revisados = porPagar.filter((f) => vbDe(f) && !vbDe(f).aprobado_at && !cambio(f)).length;
  const aprobados = porPagar.filter((f) => vbDe(f)?.aprobado_at && !cambio(f)).length;
  const nombres1 = listaCambio.map((f) => nombreCompleto(f.persona)).join(', ');
  const paso = (n, texto, hecho) => el('span', { class: `rs-vb-paso${hecho ? ' hecho' : ''}` }, el('b', {}, String(n)), texto);
  return el('div', { class: 'rs-vb' },
    el('div', { class: 'rs-vb-pasos' },
      paso(1, `VB revisión${quien(cfg.vb_revisan) ? ` · ${quien(cfg.vb_revisan)}` : ''}`, !sinVb && !cambiaron),
      icono('derecha', { tam: 14 }),
      paso(2, `VB aprobación${quien(cfg.vb_aprueban) ? ` · ${quien(cfg.vb_aprueban)}` : ''}`, !sinVb && !cambiaron && !revisados),
      icono('derecha', { tam: 14 }),
      paso(3, 'Pago y comprobante', false)),
    el('span', { class: 'texto-chico texto-suave' }, `Por pagar: ${sinVb} sin VB · ${revisados} revisados · ${aprobados} aprobados`,
      cambiaron ? el('span', { class: 'pct-mal' }, ` · ${cambiaron} ${cambiaron === 1 ? 'cambió' : 'cambiaron'} después del VB: ${nombres1} (vuelve${cambiaron === 1 ? '' : 'n'} a revisión)`) : null),
    botones.length ? el('div', { class: 'rs-vb-acciones' }, botones)
      : el('span', { class: 'texto-chico rs-vb-espera' }, sinVb || cambiaron ? `Te toca esperar: falta el VB de revisión${quien(cfg.vb_revisan) ? ` de ${quien(cfg.vb_revisan)}` : ''}.`
        : revisados ? `Te toca esperar: falta el VB de aprobación${quien(cfg.vb_aprueban) ? ` de ${quien(cfg.vb_aprueban)}` : ''}.`
        : aprobados ? 'Te toca esperar: los aprobados los paga quien registra el pago.' : ''));
}

function celdaVb(ctx, f, lunes, { vb, cambio, nombres, puede }) {
  const quien = (u) => nombres.get(u) ?? 'otra cuenta';
  const chip = !vb ? el('span', { class: 'chip chip-pend' }, 'Por revisar')
    : el('button', { type: 'button', class: `chip ${vb.aprobado_at ? 'chip-ok' : 'chip-prox'} remu-pago-chip`, title: 'Ver los VB (o quitarlos)', onclick: () => verVb(ctx, f, vb, lunes, nombres, puede) },
      vb.aprobado_at ? 'Aprobado' : 'Revisado');
  const sub = !vb ? null : vb.aprobado_at ? `por ${quien(vb.aprobado_por)} · por pagar` : `por ${quien(vb.revisado_por)} · falta aprobación`;
  return el('div', { class: 'remu-pago remu-pago-vb', onclick: (ev) => ev.stopPropagation() }, chip,
    sub ? el('span', { class: 'texto-chico texto-suave' }, sub) : null,
    cambio ? el('span', { class: 'texto-chico pct-mal', title: 'El monto cambió después del VB: hay que revisarlo de nuevo' }, `cambió ${dinero(vb.monto)} → ${dinero(vb.monto + cambio)}`) : null);
}

function darVb(ctx, paso, filas, lunes, vbDe, cambio) {
  const revisar = paso === 'revisar';
  const total = filas.reduce((s, f) => s + f.total, 0);
  abrirFormulario({
    titulo: `${revisar ? 'VB de revisión' : 'VB de aprobación'} · semana ${numSemana(lunes)}`,
    mensaje: revisar
      ? `${rango(lunes)}. Confirmas que las horas, ajustes y extras de cada uno están ordenados y que el monto es el que se debe pagar (${dinero(total)} en total). Después otra persona da el VB de aprobación.`
      : `${rango(lunes)}. Revisaste que no haya nada raro y apruebas el pago de cada uno (${dinero(total)} en total). Con este VB el pago queda confirmado y se puede pagar.`,
    campos: [
      { id: 'personas', etiqueta: 'Trabajadores', tipo: 'checks',
        opciones: filas.map((f) => [f.vinculo.persona_id, `${nombreCompleto(f.persona)} · ${dinero(f.total)}${vbDe(f) && cambio(f) ? ` (antes ${dinero(vbDe(f).monto)})` : ''}`]),
        valor: filas.map((f) => f.vinculo.persona_id) },
    ],
    textoGuardar: revisar ? 'Dar VB de revisión' : 'Dar VB de aprobación',
    alGuardar: async (v) => {
      const elegidas = filas.filter((f) => v.personas.includes(f.vinculo.persona_id));
      if (!elegidas.length) throw new Error('Marca al menos un trabajador.');
      const p_filas = elegidas.map((f) => ({ persona_id: f.vinculo.persona_id, monto: f.total,
        detalle: { dias: f.dias, min: f.totMin, base: f.baseContable, vueltas: f.montoVueltas, extra: f.extra, descuento: f.descuento, real: f.real } }));
      if (ensayo.activo) {
        const ahora = new Date().toISOString();
        for (const x of p_filas) {
          const k = claveE(lunes, x.persona_id);
          const vb = ensayo.vbs.get(k);
          if (revisar) ensayo.vbs.set(k, { persona_id: x.persona_id, semana: lunes, monto: x.monto, revisado_at: ahora, revisado_por: ensayo.revisor, aprobado_at: null, aprobado_por: null });
          else if (vb) {
            if (vb.monto !== x.monto) throw new Error('El monto cambió desde la revisión: debe revisarse de nuevo.');
            Object.assign(vb, { aprobado_at: ahora, aprobado_por: ensayo.aprobador });
          }
        }
        avisar(`Ensayo: ${revisar ? 'VB de revisión' : 'VB de aprobación'} a ${elegidas.length} (no se guardó en la base).`);
        ctx.refrescar();
        return;
      }
      const { error } = await ctx.api.rpc(revisar ? 'remu_vb_revisar' : 'remu_vb_aprobar', { p_empresa: ctx.empresa.id, p_semana: lunes, p_filas });
      if (error) throw new Error(error.message);
      avisar(`${revisar ? 'VB de revisión' : 'VB de aprobación'}: ${elegidas.length} trabajador${elegidas.length === 1 ? '' : 'es'}.`);
      ctx.refrescar();
    },
  });
}

function verVb(ctx, f, vb, lunes, nombres, puede) {
  const quien = (u) => nombres.get(u) ?? 'otra cuenta';
  const cuando = (t) => new Date(t).toLocaleString('es-CL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  abrirFormulario({
    titulo: `VB del pago de ${nombreCompleto(f.persona)}`,
    mensaje: `Semana ${numSemana(lunes)} · monto ${dinero(vb.monto)}. Revisado por ${quien(vb.revisado_por)} el ${cuando(vb.revisado_at)}`
      + `${vb.aprobado_at ? `; aprobado por ${quien(vb.aprobado_por)} el ${cuando(vb.aprobado_at)}.` : '; falta el VB de aprobación.'}`
      + `${puede ? ' Si hay que corregir algo, quita el VB con el motivo: vuelve a quedar por revisar.' : ''}`,
    campos: puede ? [{ id: 'motivo', etiqueta: 'Motivo para quitar el VB', tipo: 'textarea' }] : [],
    textoGuardar: puede ? 'Quitar VB' : 'Cerrar',
    alGuardar: async (v) => {
      if (!puede) return;
      if (!v.motivo?.trim()) throw new Error('Para quitar el VB, escribe el motivo.');
      if (ensayo.activo) {
        if (ensayo.pagos.has(claveE(lunes, f.vinculo.persona_id))) throw new Error('Ya está pagado: primero anula el pago.');
        ensayo.vbs.delete(claveE(lunes, f.vinculo.persona_id)); avisar('Ensayo: VB quitado.'); ctx.refrescar(); return;
      }
      const { error } = await ctx.api.rpc('remu_vb_quitar', { p_empresa: ctx.empresa.id, p_semana: lunes, p_persona: f.vinculo.persona_id, p_motivo: v.motivo.trim() });
      if (error) throw new Error(error.message);
      avisar('VB quitado: vuelve a quedar por revisar.');
      ctx.refrescar();
    },
  });
}

// ---------------------------------------------------------------- Comprobante de pago

// Sube un archivo y lo deja como comprobante de uno o varios pagos (una transferencia puede pagar a varios)
async function guardarComprobante(ctx, pagos, archivo) {
  if (!pagos.length) return;
  if (String(pagos[0].id).startsWith('ensayo-')) { const url = URL.createObjectURL(archivo); for (const x of pagos) Object.assign(x, { comprobante_ruta: 'ensayo', comprobante_nombre: archivo.name, _url: url }); return; }
  const { ruta } = await subirArchivo(ctx.api, { empresaId: ctx.empresa.id, modulo: 'remu', archivo, tabla: 'remu_pagos_semana', registroId: pagos[0].id, tipos: TIPOS_COMPROBANTE });
  const { error } = await ctx.api.from('remu_pagos_semana').update({ comprobante_ruta: ruta, comprobante_nombre: archivo.name || 'comprobante' }).in('id', pagos.map((p) => p.id));
  if (error) throw new Error(error.message);
}

function adjuntarComprobante(ctx, pagos, persona) {
  abrirFormulario({
    titulo: 'Adjuntar comprobante',
    mensaje: `Comprobante de la transferencia a ${nombreCompleto(persona)}.`,
    campos: [{ id: 'archivo', ...CAMPO_COMPROBANTE, etiqueta: 'Comprobante (PDF o fotos, puedes elegir varios)', requerido: true }],
    textoGuardar: 'Adjuntar',
    alGuardar: async (v) => {
      if (!v.archivo) throw new Error('Elige el comprobante.');
      await guardarComprobante(ctx, pagos, v.archivo);
      avisar('Comprobante adjuntado.');
      ctx.refrescar();
    },
  });
}

async function abrirComprobante(ctx, p, b) {
  b.disabled = true;
  try { window.open(p._url ?? await urlFirmada(ctx.api, p.comprobante_ruta, 300), '_blank', 'noopener'); }
  catch (e) { avisar(e.message, 'error'); } finally { b.disabled = false; }
}

async function exportarPdf(ctx, R, lunes, domingo, b) {
  b.disabled = true;
  try {
    const { nuevoPdf } = await import('../../../core/pdf.js?v=7092fa90');
    const pdf = await nuevoPdf(ctx, { titulo: `Pago semanal · semana ${numSemana(lunes)}`, subtitulo: `${fechaCorta(lunes)} al ${fechaCorta(domingo)} · total ${dinero(R.total)}`, horizontal: true });
    pdf.tabla({
      columnas: ['Trabajador', 'RUT', 'Modo', 'Días', 'Horas', 'Base', 'Vueltas', 'Extras', 'Descuentos', 'Total'],
      filas: [...R.filas.map((f) => [nombreCompleto(f.persona), f.persona.rut, f.modo === 'fijo' ? 'Fijo' : 'Por hora', f.dias, horas(f.totMin),
        dinero(f.baseContable), dinero(f.montoVueltas), dinero(f.extra), dinero(f.descuento), dinero(f.total)]),
      ['Total', '', '', '', '', '', '', '', '', dinero(R.total)]],
    });
    pdf.guardar(`pago-semana-${lunes}`);
  } catch (e) { avisar(e.message, 'error'); } finally { b.disabled = false; }
}
