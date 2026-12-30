// Cierre de remuneraciones del mes: lo que se envía a quien hace las liquidaciones. Lo usan Remuneraciones → Cierre
// (una empresa) y Grupo → Cierre de remuneraciones (todas las empresas juntas, cada una con su cálculo y sus permisos).
// Se ordena en tres pasos: 1) Revisar (avisos), 2) Ajustar (movimientos, personas y columnas que van) y 3) Enviar
// (vista previa, PDF y Excel, y marcar el mes como enviado). Como el cierre de InnovaGestión (notas de Enzo, oct-2026):
// - Secciones por empresa: Fijos y Spot. "Cierre del mes" = fijos de todas + spot de las empresas que pagan mensual
//   (el spot de pago semanal ya se pagó cada semana).
// - Fijos: mes de 30 días (o desde que rige su sueldo) en Días y Días liq.; spot: días con horas, y Días liq. =
//   total ÷ valor del día de trato, redondeado (0,5 sube). Solo informativo: no cambia ningún pago.
// - Empresas de pago mensual (IS Performance): lo que un fijo hace fuera de su jornada son "Horas extras"; lo del spot
//   y lo trabajado antes de que parta el sueldo fijo va en "Por hora". "Tratos" es de Innova (pago semanal).
// - Permiso sin goce de sueldo (remu_cierres.permisos, 028): explica los días antes de que parta el sueldo; no cambia
//   ningún monto. Se marca por persona con "Días sin sueldo". Las columnas sin valores no se muestran.
// - Movimientos del mes para cualquiera (datos.MOVIMIENTOS): bono y aguinaldo suman, descuento resta; anticipo
//   y quincena ya se pagaron (se restan de A pagar). Fijos de pago semanal (2026-11-30, Enzo): sus tratos, vueltas y
//   extras se pagan en el pago semanal y no van en este cierre (ni en Total ni en A pagar); se ven en el detalle
//   mensual de la persona.
// - Personas ocultas del cierre (remu_cierres.ocultos) y mes enviado (remu_cierres.cerrado_at): no cambian pagos.
// Columnas, su orden y las secciones que van se recuerdan en este navegador (isg.remu.cierre).
import { el } from '../../core/ui/dom.js?v=52d317e2';
import { icono } from '../../core/ui/iconos.js?v=52d317e2';
import { boton } from '../../core/ui/tabla.js?v=52d317e2';
import { avisar } from '../../core/ui/aviso.js?v=52d317e2';
import { dinero, horas, hoyISO, moverMes, nombreMes } from '../../core/ui/formato.js?v=52d317e2';
import { abrirFormulario } from '../../core/ui/modal.js?v=52d317e2';
import { nombreEmpresa } from '../../core/empresas.js?v=52d317e2';
import { cargarBase, resumenMes, externosMes, nombreCompleto, MOVIMIENTOS } from './datos.js?v=52d317e2';
import { diasDelMes, diasLicenciaMes } from './calculo.js?v=52d317e2';
import { chipsAvisos } from './avisos.js?v=52d317e2';

const estado = { mes: hoyISO().slice(0, 7) };
const enLocal = ['localhost', '127.0.0.1'].includes(location.hostname) || location.hostname.endsWith('.localhost');
const CLAVE = 'isg.remu.cierre';

// ---------------------------------------------------------------- Columnas

const esFijo = (r) => r.f.modo === 'fijo';
const esHX = (r) => esFijo(r) && r.mensual;                       // fijos de pago mensual: horas extras
const semanal = (r) => esFijo(r) && !r.mensual;                    // fijos de pago semanal: lo variable va en el pago semanal
// Lo que el fijo de pago semanal ya recibió en sus semanas: el pago (f.total, ya sin adelantos) más los adelantos.
// Sus adelantos son de esas semanas: no van en Anticipos del cierre ni se vuelven a restar de A pagar.
const pagadoSemanal = (r) => (semanal(r) ? r.f.total + (r.f.adelantos || 0) : 0);
const anticiposCierre = (r) => (r.f.movPag || 0) - (semanal(r) ? r.f.adelantos || 0 : 0);
// Lo ya transferido, separado como en la liquidación (2026-12-30, Cristopher): quincena, aguinaldo (suma en su columna
// y se descuenta aquí; es el anticipo que crea el aguinaldo al confirmarse) y los demás anticipos.
const esAguinaldoPagado = (it) => it.clase === 'anticipo' && !!it.quincena_id;
const sumaItems = (r, cual) => (r.f.itemsFijos ?? []).filter(cual).reduce((x, it) => x + it.monto, 0);
const quincenaMes = (r) => sumaItems(r, (it) => it.clase === 'quincena');
const aguinaldoPagado = (r) => sumaItems(r, esAguinaldoPagado);
const aPagar = (r) => r.f.aPagar + (semanal(r) ? r.f.adelantos || 0 : 0) - pagadoSemanal(r);
const sinSemanal = (r, v) => (semanal(r) ? null : v);
// Licencia médica de un fijo en el mes (núcleo 017): días descontados del sueldo, con fechas y tipo, para que el
// descuento quede a la vista en pantalla, PDF y Excel. null si no tiene.
const TIPO_LIC = { comun: 'enfermedad común', laboral: 'accidente laboral', maternal: 'pre y postnatal', otra: 'otra' };
function licenciaMes(r) {
  if (!esFijo(r)) return null;
  const lic = (r.f.vinculo?.licencias ?? r.f.licencias ?? []).filter((l) => l.desde <= `${r.mes}-31` && l.hasta >= `${r.mes}-01`);
  // Igual que diasDelMes: los días antes de que rija su sueldo no se descuentan
  const desde = [r.f.condicion?.fijo_desde, r.f.condicion?.sueldo_desde].filter(Boolean).map(String).sort().pop() ?? null;
  const dias = diasLicenciaMes(lic, r.mes, desde);
  if (!dias) return null;
  const f = (d) => new Date(`${d}T12:00`).toLocaleDateString('es-CL', { day: 'numeric', month: 'short' }).replace('.', '');
  const tramos = lic.map((l) => { const a = l.desde < `${r.mes}-01` ? `${r.mes}-01` : l.desde; const b = l.hasta.slice(0, 7) > r.mes ? null : l.hasta;
    return `${b && b !== a ? `${f(a)} al ${f(b)}` : f(a)}${b ? '' : ' (sigue en el mes siguiente)'}`; });
  const base = Number(r.f.condicion?.sueldo_base) || 0;
  const monto = base ? Math.round(base * dias / 30) : 0;
  const tipo = [...new Set(lic.map((l) => TIPO_LIC[l.tipo] ?? l.tipo))].join(', ');
  const corto = `${dias} ${dias === 1 ? 'día' : 'días'} · ${lic.map((l) => { const a = l.desde < `${r.mes}-01` ? `${r.mes}-01` : l.desde; const b = l.hasta.slice(0, 7) > r.mes ? `${r.mes}-30` : l.hasta; return b !== a ? `${f(a)} al ${f(b)}` : f(a); }).join(', ')} (${tipo})`;
  return { dias, monto, corto, texto: `Licencia (${tipo}) ${tramos.join(', ')}: ${dias} ${dias === 1 ? 'día' : 'días'}${monto ? `, −${dinero(monto)} de sueldo` : ''}` };
}
const diasLiq = (r) => (esFijo(r) ? diasDelMes(r.f, r.mes) : r.f.vh ? Math.round(r.f.totalMes / (r.f.vh * r.horasTrato)) : null);

// Fijos de pago mensual: lo trabajado antes de que parta su sueldo fijo se paga por hora, no es hora extra
const antesDeFijo = (r) => (esHX(r) && r.f.condicion?.fijo_desde ? (r.f.detalle ?? []).filter((d) => d.fecha < r.f.condicion.fijo_desde).reduce((x, d) => x + d.contable, 0) : 0);

export const COLUMNAS = [
  { k: 'rut', t: 'RUT', tipo: 'texto', v: (r) => r.f.persona.rut },
  { k: 'cargo', t: 'Cargo', tipo: 'texto', v: (r) => r.f.cargo?.nombre ?? r.f.vinculo.cargo ?? '' },
  { k: 'dias', t: 'Días', tipo: 'entero', v: (r) => (esFijo(r) ? diasDelMes(r.f, r.mes) : r.f.dias), nota: 'Días: fijos, mes de 30 días menos permisos y licencias; spot, días con horas.' },
  { k: 'dliq', t: 'Días liq.', tipo: 'entero', v: diasLiq, nota: 'Días liq.: días para la liquidación.' },
  { k: 'horas', t: 'Horas', tipo: 'horas', suma: true, v: (r) => r.f.totMin },
  { k: 'permiso', t: 'Permiso sin goce de sueldo', tipo: 'dias', v: (r) => permisoMes(r) || null },
  { k: 'lic', t: 'Licencia', tipo: 'dias', v: (r) => licenciaMes(r)?.dias || null },
  { k: 'htrato', t: 'Horas trato', tipo: 'horas', suma: true, v: (r) => (esHX(r) ? null : sinSemanal(r, r.f.pagoMin)), nota: 'Horas trato: spot, todas; fijos de pago mensual, las de fuera de su jornada, fines de semana y feriados. Los fijos de pago semanal las ven en su detalle.' },
  { k: 'hextra', t: 'N° horas extras', tipo: 'horas', suma: true, v: (r) => (esHX(r) ? r.f.pagoMin : null), nota: 'N° horas extras (fijos de pago mensual): las de fuera de su jornada.' },
  { k: 'sueldo', t: 'Sueldo base', tipo: 'dinero', suma: true, v: (r) => r.f.sueldo },
  { k: 'desclic', t: 'Desc. licencia', tipo: 'dinero', suma: true, neg: true, v: (r) => licenciaMes(r)?.monto || 0, nota: 'Desc. licencia: lo que se descuenta del sueldo por esos días (el Sueldo base ya viene descontado).' },
  { k: 'tratos', t: 'Tratos', tipo: 'dinero', suma: true, v: (r) => (r.mensual ? 0 : sinSemanal(r, r.f.baseContable)) },
  { k: 'mextra', t: 'Horas extras', tipo: 'dinero', suma: true, v: (r) => (esHX(r) ? r.f.baseContable - antesDeFijo(r) : 0), nota: 'Horas extras: las de fuera de la jornada.' },
  { k: 'porhora', t: 'Por hora', tipo: 'dinero', suma: true, v: (r) => (esHX(r) ? antesDeFijo(r) : r.mensual ? r.f.baseContable : 0), nota: 'Por hora: lo del spot y lo trabajado antes de que parta el sueldo fijo.' },
  { k: 'nvueltas', t: 'N° vueltas', tipo: 'numero', suma: true, v: (r) => sinSemanal(r, r.f.vueltas) },
  { k: 'vueltas', t: '$ Vueltas', tipo: 'dinero', suma: true, v: (r) => sinSemanal(r, r.f.montoVueltas) },
  { k: 'autos', t: 'N° vehículos', tipo: 'numero', v: (r) => (r.f.bonoAutos ? r.autos : null), nota: 'N° vehículos: autos del mes que dan el bono por autos.' },
  { k: 'bonoautos', t: 'Bono autos', tipo: 'dinero', suma: true, v: (r) => r.f.bonoAutos || 0 },
  { k: 'extras', t: 'Extras', tipo: 'dinero', suma: true, v: (r) => sinSemanal(r, r.f.extra - (r.f.rendiciones || 0)) },
  // Rendiciones de gastos (Costos 027): se devuelven con el pago (A pagar), pero no son costo: el gasto ya está en Costos
  { k: 'rend', t: 'Rendiciones', tipo: 'dinero', suma: true, v: (r) => sinSemanal(r, r.f.rendiciones || 0), nota: 'Rendiciones: devolución de gastos que el trabajador pagó con su plata (Costos). Van en A pagar, no en el Total: el gasto ya está en Costos.' },
  { k: 'bonos', t: 'Bonos / aguinaldo', tipo: 'dinero', suma: true, v: (r) => r.f.movHab || 0 },
  { k: 'desc', t: 'Descuentos', tipo: 'dinero', suma: true, neg: true, v: (r) => (semanal(r) ? r.f.movDes || 0 : r.f.descuento + (r.f.movDes || 0)) },   // fijos de pago semanal: sus descuentos semanales ya van en el pago semanal (no en el Total)
  { k: 'total', t: 'Total', tipo: 'dinero', suma: true, fuerte: true, v: (r) => r.f.totalMes - pagadoSemanal(r) + (semanal(r) ? r.f.rendiciones || 0 : 0), notaSi: (filas) => filas.some(semanal), nota: 'Total: fijos de pago semanal, su sueldo y lo del mes; sus tratos, vueltas y extras se pagan cada semana y se ven en su detalle.' },
  { k: 'quin', t: 'Quincena', tipo: 'dinero', suma: true, neg: true, v: quincenaMes, nota: 'Quincena: ya se transfirió, se descuenta de A pagar.' },
  { k: 'aguipag', t: 'Aguinaldo pagado', tipo: 'dinero', suma: true, neg: true, v: aguinaldoPagado, nota: 'Aguinaldo pagado: suma en Aguinaldo y se descuenta aquí, porque ya se transfirió.' },
  { k: 'antic', t: 'Anticipo', tipo: 'dinero', suma: true, neg: true, v: (r) => anticiposCierre(r) - quincenaMes(r) - aguinaldoPagado(r), notaSi: (filas) => filas.some((r) => anticiposCierre(r) - quincenaMes(r) - aguinaldoPagado(r)), nota: 'Anticipo: otros adelantos ya pagados, se descuentan de A pagar.' },
  { k: 'pagar', t: 'A pagar', tipo: 'dinero', suma: true, fuerte: true, v: aPagar },
];
const FORMATO_COLS = 2;   // sube cuando cambia el orden de siempre: las columnas guardadas en el navegador vuelven a PORDEFECTO una vez
const PORDEFECTO = ['rut', 'dias', 'dliq', 'horas', 'permiso', 'lic', 'sueldo', 'desclic', 'tratos', 'mextra', 'porhora', 'vueltas', 'bonoautos', 'extras', 'rend', 'bonos', 'desc', 'total', 'quin', 'aguipag', 'antic', 'pagar'];
const SIEMPRE = new Set(['total', 'pagar']);   // columnas que no se pueden quitar
const PRESETS = [['cierre', 'Cierre del mes'], ['todo', 'Todo'], ['fijos', 'Solo fijos'], ['spot', 'Solo spot']];

function leerPrefs() {
  let p = {};
  try { p = JSON.parse(localStorage.getItem(CLAVE) || '{}'); } catch { /* sin almacenamiento */ }
  if (p.formato !== FORMATO_COLS) { delete p.cols; delete p.conocidas; }
  const validas = new Set(COLUMNAS.map((c) => c.k));
  const cols = Array.isArray(p.cols) ? p.cols.filter((k) => validas.has(k)) : [...PORDEFECTO];
  // Columnas nuevas: las preferencias guardadas en un navegador antes de que existieran no las traían y quedaban fuera
  // (a Cristopher no le salían Anticipos ni A pagar). Se agregan las de PORDEFECTO que ese navegador aún no conocía.
  const conocidas = new Set(Array.isArray(p.conocidas) ? p.conocidas : Array.isArray(p.cols) ? p.cols : PORDEFECTO);
  if (!Array.isArray(p.conocidas)) ['total', 'antic', 'pagar'].forEach((k) => conocidas.delete(k));
  for (const [i, k] of PORDEFECTO.entries()) if (!conocidas.has(k) && !cols.includes(k)) {
    const antes = PORDEFECTO.slice(0, i).reverse().find((x) => cols.includes(x));   // junto a la que va antes de ella
    cols.splice(antes ? cols.indexOf(antes) + 1 : cols.length, 0, k);
  }
  // Total y A pagar van siempre, a la derecha: son el resultado del cierre (a Cristopher no le salían).
  if (!cols.includes('total')) cols.splice(cols.includes('antic') ? cols.indexOf('antic') : cols.length, 0, 'total');
  if (!cols.includes('pagar')) cols.push('pagar');
  return { preset: p.preset ?? 'cierre', secs: p.secs ?? {}, cols, vacias: p.vacias ?? true };
}
const guardarPrefs = (p) => { try { localStorage.setItem(CLAVE, JSON.stringify({ ...p, formato: FORMATO_COLS, conocidas: COLUMNAS.map((c) => c.k) })); } catch { /* sin almacenamiento */ } };

const texto = (c, v) => {
  if (c.tipo === 'dinero') return v ? `${c.neg ? '−' : ''}${dinero(v)}` : '—';
  if (c.tipo === 'horas') return v ? horas(v) : '—';
  if (c.tipo === 'dias') return v ? `${v} ${v === 1 ? 'día' : 'días'}` : '—';
  if (c.tipo === 'numero' || c.tipo === 'entero') return v || v === 0 ? Number(v).toLocaleString('es-CL', { maximumFractionDigits: 1 }) : '—';
  return v ?? '';
};
// Días del mes antes de que parta el sueldo de un fijo (30 menos los que se liquidan y los de licencia)
const diaSueldo = (r) => { const d = [r.f.condicion?.fijo_desde, r.f.condicion?.sueldo_desde].filter(Boolean).map(String).sort().pop(); return d && d.slice(0, 7) === r.mes ? d : null; };
const diasSinSueldo = (r) => (esFijo(r) && diaSueldo(r) ? Math.min(30, Number(diaSueldo(r).slice(8, 10)) - 1) : 0);
const permisoMes = (r) => (r.permisos?.has(r.f.vinculo.persona_id) ? diasSinSueldo(r) : 0);

const vacia = (c, filas) => filas.every((r) => { const v = c.v(r); return v == null || v === 0 || v === ''; });

const soloAguinaldo = (filas) => { const h = filas.flatMap((r) => r.f.itemsFijos ?? []).filter((it) => MOVIMIENTOS[it.clase]?.g === 'hab'); return h.length > 0 && h.every((it) => it.clase === 'aguinaldo'); };

// Notas al pie (pantalla, PDF y Excel): primero quiénes tienen permiso o licencia y qué días, después las columnas
function notasDe(cols, filas) {
  const corto = (r) => `${String(r.f.persona.nombres).split(' ')[0]} ${r.f.persona.apellido_paterno ?? ''}`.trim();
  const mes = filas[0] ? nombreMes(filas[0].mes).toLowerCase().replace(/ \d{4}$/, '') : '';
  const con = cols.some((c) => c.k === 'permiso') ? filas.filter((r) => permisoMes(r)) : [];
  const lic = cols.some((c) => c.k === 'lic') ? filas.filter((r) => licenciaMes(r)) : [];
  return [
    con.length ? `Permiso sin goce de sueldo: ${con.map((r) => `${corto(r)}, ${permisoMes(r) === 1 ? 'el 1' : `del 1 al ${permisoMes(r)}`} de ${mes}`).join('; ')}.` : null,
    lic.length ? `Licencia (la paga la mutual, la ISAPRE o FONASA): ${lic.map((r) => `${corto(r)}, ${licenciaMes(r).corto}`).join('; ')}.` : null,
    ...cols.filter((c) => c.nota && (!c.notaSi || c.notaSi(filas))).map((c) => c.nota),
  ].filter(Boolean);
}

// ---------------------------------------------------------------- Datos

// empresas: [{ empresa, puede }] (una sola en Remuneraciones; todas las del usuario con Remuneraciones en el Grupo)
async function cargar(ctx, empresas, mes) {
  return Promise.all(empresas.map(async (g, i) => {
    const ctxE = { ...ctx, empresa: g.empresa, puede: g.puede };
    try {
      const base = await cargarBase(ctxE);
      const [RM, cierre, RX] = await Promise.all([resumenMes(ctxE, base, mes),
        ctx.api.from('remu_cierres').select('*').eq('empresa_id', g.empresa.id).eq('mes', mes).maybeSingle(),
        externosMes(ctxE, base, mes)]);
      const mensual = base.config.periodo === 'mensual';
      const horasTrato = Number(base.config.horas_trato) || 8;
      const permisos = new Set(cierre.data?.permisos ?? []);
      const filas = RM.filas.map((f) => ({ f, permisos, e: g.empresa, i, ctxE, mes, mensual, horasTrato, autos: RM.autos.length }));
      return { ...g, i, ctxE, base, RM, RX, mensual, filas, cierre: cierre.error ? null : cierre.data, sinCierres: !!cierre.error,
        permisos, ocultos: new Set(cierre.data?.ocultos ?? []), repetidos: RM.R?.diasRepetidos ?? 0 };
    } catch (err) { return { ...g, i, error: err.message, filas: [] }; }
  }));
}

// Secciones: por empresa, Fijos y Spot
function secciones(datos, varias) {
  return datos.flatMap((d) => d.error ? [] : [
    { k: `${d.empresa.id}|fj`, d, fijo: true, titulo: varias ? `${nombreEmpresa(d.empresa)} · Fijos` : 'Fijos', filas: d.filas.filter(esFijo) },
    { k: `${d.empresa.id}|sp`, d, fijo: false, titulo: varias ? `${nombreEmpresa(d.empresa)} · Spot` : d.mensual ? 'Spot (por hora)' : 'Spot (por trato)', filas: d.filas.filter((r) => !esFijo(r)) },
  ]).filter((s) => s.filas.length);
}
const enPreset = (preset, s) => (preset === 'todo' ? true : preset === 'fijos' ? s.fijo : preset === 'spot' ? !s.fijo : s.fijo || s.d.mensual);
const seccionVa = (p, s) => p.secs[s.k] ?? enPreset(p.preset, s);

// ---------------------------------------------------------------- Vista

export async function vistaCierre(ctx, { empresas, titulo = 'Cierre de remuneraciones', grupo = false }) {
  const mes = estado.mes;
  const datos = await cargar(ctx, empresas, mes);
  const varias = empresas.length > 1;
  const S = secciones(datos, varias);
  const prefs = leerPrefs();
  const cont = el('div');
  const mover = (n) => { estado.mes = moverMes(estado.mes, n); ctx.refrescar(); };

  // Columnas y filas que van (lo mismo en pantalla, Excel y PDF)
  const armado = () => {
    const secs = S.filter((s) => seccionVa(prefs, s)).map((s) => ({ ...s, filas: s.filas.filter((r) => !s.d.ocultos.has(r.f.vinculo.persona_id)), ocultas: s.filas.filter((r) => s.d.ocultos.has(r.f.vinculo.persona_id)) }));
    const todas = secs.flatMap((s) => s.filas);
    const cols = prefs.cols.map((k) => COLUMNAS.find((c) => c.k === k)).filter((c) => c && (SIEMPRE.has(c.k) || !(prefs.vacias && vacia(c, todas))))
      .map((c) => (c.k === 'bonos' && soloAguinaldo(todas) ? { ...c, t: 'Aguinaldo' } : c));
    return { secs, cols, todas };
  };

  const pintar = () => {
    const { secs, cols, todas } = armado();
    const total = todas.reduce((s, r) => s + aPagar(r), 0);
    cont.replaceChildren(
      pasoRevisar(ctx, datos, mes),
      el('div', { class: 'cierre-paso' }, el('span', { class: 'cierre-num' }, '2'), el('div', { class: 'cierre-paso-cuerpo' },
        el('strong', {}, 'Ajustar'),
        el('div', { class: 'cierre-barra' },
          el('div', { class: 'segmento', role: 'group', 'aria-label': 'Qué va en el cierre' }, PRESETS.map(([k, t]) => el('button', { type: 'button', 'aria-pressed': String(prefs.preset === k && !Object.keys(prefs.secs).length),
            onclick: () => { prefs.preset = k; prefs.secs = {}; guardarPrefs(prefs); pintar(); } }, t))),
          menuColumnas(prefs, () => { guardarPrefs(prefs); pintar(); }),
          datos.some((d) => !d.error && d.puede('remu', 'crear')) ? boton('Agregar movimiento', { icono: 'mas', onclick: () => nuevoMovimiento(ctx, datos, mes) }) : null,
          el('a', { class: 'boton boton-secundario', href: grupo ? '#/grupo.quincenas' : '#/remu.quincenas' }, icono('dinero', { tam: 16 }), 'Quincenas'),
          datos.filter((d) => !d.error && d.RM?.valorAuto).map((d) => { datosBono.set(d.empresa.id, d);
            return boton(`Autos del bono${varias ? ` · ${nombreEmpresa(d.empresa)}` : ''}`, { icono: 'ojo', onclick: () => verBono(ctx, d, mes) }); })),
        el('div', { class: 'cierre-secs' }, S.map((s) => el('label', { class: 'casilla cierre-sec' },
          el('input', { type: 'checkbox', checked: seccionVa(prefs, s), onchange: (ev) => { prefs.secs[s.k] = ev.target.checked; guardarPrefs(prefs); pintar(); } }),
          s.titulo, el('span', { class: 'texto-suave' }, ` (${s.filas.length})`)))))),
      el('div', { class: 'cierre-paso' }, el('span', { class: 'cierre-num' }, '3'), el('div', { class: 'cierre-paso-cuerpo' },
        el('strong', {}, 'Enviar'),
        el('div', { class: 'cierre-barra' },
          el('span', { class: 'cierre-total' }, 'A pagar ', el('strong', {}, dinero(total)), el('span', { class: 'texto-suave texto-chico' }, ` · ${todas.length} persona${todas.length === 1 ? '' : 's'}`)),
          ctx.puede('remu', 'exportar') && todas.length ? [
            boton('Vista previa', { icono: 'ojo', onclick: (ev) => exportar(ctx, { secs, cols, mes, titulo, grupo: varias }, 'previa', ev.currentTarget) }),
            boton('PDF', { icono: 'descargar', tipo: 'primario', onclick: (ev) => exportar(ctx, { secs, cols, mes, titulo, grupo: varias }, 'pdf', ev.currentTarget) }),
            boton('Excel', { icono: 'descargar', onclick: (ev) => exportar(ctx, { secs, cols, mes, titulo, grupo: varias }, 'excel', ev.currentTarget) })] : null,
          // Liquidaciones en sombra (solo en local, etapa 1 del plan para reemplazar a Buk)
          enLocal ? datos.filter((d) => !d.error).map((d) => { const hash = ctx.ruta('remu.liquidaciones', { m: mes });
            return el('a', { class: 'boton boton-secundario', href: hash, onclick: grupo ? (ev) => { ev.preventDefault(); ctx.abrirEnEmpresa(d.empresa, hash); } : null },
              icono('documento', { tam: 16 }), `Liquidaciones en sombra${varias ? ` · ${nombreEmpresa(d.empresa)}` : ''}`); }) : null,
          marcarEnviado(ctx, datos, mes)),
        pagosDelMes(ctx, datos, mes, secs))),
      ...(secs.length ? secs.map((s) => tablaSeccion(ctx, s, cols, { mes, grupo, repintar: pintar })) : [el('p', { class: 'tabla-vacia' }, 'Nada que mostrar con lo elegido en Ajustar.')]),
      tablaExternos(datos, varias),
      el('p', { class: 'texto-suave texto-chico' }, notasDe(cols, todas).join(' ')));
  };
  pintar();

  return el('section', { class: 'listado cierre-remu' },
    el('header', { class: 'listado-cabecera' },
      el('div', {}, el('h1', {}, titulo), el('p', { class: 'texto-suave' }, varias ? `${empresas.map((g) => nombreEmpresa(g.empresa)).join(' y ')}: para enviar a quien hace las liquidaciones.` : 'Para enviar a quien hace las liquidaciones.')),
      el('div', { class: 'nav-periodo' },
        el('button', { type: 'button', class: 'boton-icono', 'aria-label': 'Mes anterior', onclick: () => mover(-1) }, icono('volver')),
        el('strong', {}, nombreMes(mes)),
        el('button', { type: 'button', class: 'boton-icono', 'aria-label': 'Mes siguiente', onclick: () => mover(1) }, icono('derecha')))),
    datos.filter((d) => d.error).map((d) => el('p', { class: 'aviso-bandeja' }, icono('alerta', { tam: 16 }), `${nombreEmpresa(d.empresa)}: ${d.error}`)),
    cont);
}

// Autos del bono (Remuneraciones 020, pedido de Enzo): ventana con cada auto y si el bono aplica o no, y por qué, en
// palabras simples. Cada auto cuenta una vez: en el mes en que se cobró (su cierre) o, si no va en un cierre, en el que
// se terminó. Los que siguen en proceso no aplican todavía.
const datosBono = new Map();   // empresa_id → datos del cierre (para abrir la ventana desde la tabla)
function verBono(ctx, d, mes) {
  const P = d.RM;
  const mesTxt = (m) => nombreMes(m).toLowerCase().replace(/ \d{4}$/, '');
  const porque = (a) => {
    if (a.grupo === 'proceso') return 'El trabajo todavía no se termina';
    if (a.grupo === 'otro_mes') return /^Cierre/.test(a.motivo) ? `Se pagó en el bono de ${mesTxt(a.mes_bono)}, porque se cobró en el cierre de ${mesTxt(a.mes_bono)}` : `Va en el bono de ${mesTxt(a.mes_bono)}`;
    return null;
  };
  // Primero los que aplican y después los que no; dentro, por cliente: empresas primero (RUT de empresa o S.A., SpA,
  // Ltda.), después personas y al final sin cliente.
  const esEmpresa = (a) => Number(String(a.cliente_rut ?? '').replace(/\D/g, '').slice(0, -1)) >= 50000000 || /\b(s\.?\s?a\.?|spa|ltda\.?|eirl)\b|\bservi/i.test(a.cliente ?? '');
  const tipoCliente = (a) => (!a.cliente ? 2 : esEmpresa(a) ? 0 : 1);
  const lista = [...P.autos, ...(P.autosOtros ?? []), ...(P.autosProceso ?? [])].sort((x, y) =>
    (porque(x) ? 1 : 0) - (porque(y) ? 1 : 0) || tipoCliente(x) - tipoCliente(y) || (x.cliente ?? '').localeCompare(y.cliente ?? '', 'es') || x.numero - y.numero);
  const conBono = d.filas.filter((r) => r.f.bonoAutos);
  const porPersona = conBono[0]?.f.bonoAutos ?? 0;
  abrirFormulario({
    titulo: `Bono por autos · ${nombreMes(mes)}`,
    mensaje: `${P.autos.length} autos × ${dinero(P.valorAuto)} = ${dinero(porPersona)} por persona${P.tope ? ` (máximo ${dinero(P.tope)})` : ''} · ${conBono.length} ${conBono.length === 1 ? 'persona' : 'personas'}.`,
    campos: [], textoGuardar: 'Cerrar', alGuardar: async () => {},
  });
  const tabla = el('div', { class: 'tabla-contenedor bono-ventana' }, el('table', { class: 'tabla bono-tabla' },
    el('thead', {}, el('tr', {}, ['N° orden', 'Auto', 'Cliente', 'Servicios', 'Bono'].map((t) => el('th', {}, t)))),
    el('tbody', {}, lista.map((a) => { const no = porque(a);
      return el('tr', {},
        el('td', {}, String(a.numero)),
        el('td', {}, el('strong', {}, a.vehiculo ?? '—'), el('div', { class: 'texto-suave texto-chico' }, a.patente ?? '')),
        el('td', {}, a.cliente ?? 'Sin cliente'),
        el('td', { class: 'texto-chico' }, el('div', { class: 'bono-servicios', title: a.servicios ?? '' }, a.servicios ?? '—')),
        el('td', {}, no ? [el('span', { class: 'chip chip-pend' }, 'No aplica'), el('div', { class: 'texto-suave texto-chico' }, no)] : el('span', { class: 'chip chip-ok' }, 'Aplica')));
    }))));
  document.querySelector('dialog.modal:last-of-type .modal-cuerpo')?.prepend(tabla);
}

// Externos que facturan (Remuneraciones 010): no van en el cierre ni en A pagar; se compara lo esperado (horas ×
// valor hora, más vueltas) con el neto de sus facturas del mes en Costos.
function tablaExternos(datos, varias) {
  const filas = datos.flatMap((d) => (d.RX?.filas ?? []).map((x) => ({ ...x, d })));
  if (!filas.length) return null;
  const celdaFact = (x) => {
    if (x.facturado == null) return el('span', { class: 'texto-suave', title: 'Sin permiso para ver Costos' }, '—');
    if (!x.terceroId) return el('span', { class: 'texto-suave', title: 'Indica su proveedor en Condiciones de pago' }, 'Sin proveedor');
    return el('span', { title: x.docs.map((dc) => `${dc.doc_tipo === 'factura' ? 'Factura' : 'Doc.'}${dc.doc_numero ? ` N° ${dc.doc_numero}` : ''} · ${dc.fecha} · ${dinero(dc.neto)} neto`).join('\n') || 'Sin facturas del mes en Costos' },
      dinero(x.facturado), x.docs.length ? el('span', { class: 'texto-suave texto-chico' }, ` (${x.docs.length})`) : null);
  };
  const celdaDif = (x) => {
    if (x.facturado == null || !x.terceroId) return '—';
    const dif = x.facturado - x.esperado;
    if (!x.facturado && x.esperado) return el('span', { class: 'chip chip-pend' }, 'Falta su factura');
    if (Math.abs(dif) < 1) return el('span', { class: 'chip chip-ok' }, 'Cuadra');
    return el('span', { class: dif > 0 ? 'pct-mal' : 'texto-suave' }, `${dif > 0 ? '+' : '−'}${dinero(Math.abs(dif))}`);
  };
  return el('div', { class: 'ficha' },
    el('h2', {}, icono('documento', { tam: 18 }), ' Externos con factura'),
    el('p', { class: 'texto-suave texto-chico' }, 'No van en el cierre ni en A pagar: cobran con factura, que se carga en Costos a nombre de su proveedor (ahí cuenta su costo). Esperado = horas del mes × valor hora, más vueltas, en neto.'),
    el('div', { class: 'tabla-contenedor tabla-tarjetas' }, el('table', { class: 'tabla' },
      el('thead', {}, el('tr', {}, [...(varias ? ['Empresa'] : []), 'Persona', 'Días', 'Horas', 'Valor hora', 'Esperado', 'Facturado (neto)', 'Diferencia']
        .map((t, i) => el('th', { class: i >= (varias ? 2 : 1) ? 'num' : '' }, t)))),
      el('tbody', {}, filas.map((x) => el('tr', {},
        varias ? el('td', {}, nombreEmpresa(x.d.empresa)) : null,
        el('td', {}, el('strong', {}, nombreCompleto(x.f.persona))),
        el('td', { class: 'num' }, String(x.f.dias)),
        el('td', { class: 'num' }, horas(x.f.totMin)),
        el('td', { class: 'num' }, x.f.vh ? dinero(x.f.vh) : el('span', { class: 'pct-mal', title: 'Sin valor hora: indícalo en Condiciones de pago' }, 'Sin valor')),
        el('td', { class: 'num' }, el('strong', {}, dinero(x.esperado))),
        el('td', { class: 'num' }, celdaFact(x)),
        el('td', { class: 'num' }, celdaDif(x))))))));
}

// Paso 1: lo que conviene revisar antes de enviar
function pasoRevisar(ctx, datos, mes) {
  const avisos = [];
  // Fijo sin sueldo en una empresa porque se lo paga otra del grupo (Yocelyn: fija en Performance; en Innova, fija con la
  // jornada de Performance y sin sueldo: sus horas en Innova dentro de esa jornada no se pagan): no es un error
  const conSueldo = new Set(datos.flatMap((d) => d.filas.filter((r) => esFijo(r) && r.f.condicion?.sueldo_base).map((r) => r.f.vinculo.persona_id)));
  for (const d of datos.filter((x) => !x.error)) {
    const pre = datos.length > 1 ? `${nombreEmpresa(d.empresa)}: ` : '';
    const fijos = d.filas.filter(esFijo).map((r) => r.f);
    const sinJornada = fijos.filter((f) => !f.ventana && !f.jornadaHoras && !f.condicion?.art22);
    if (sinJornada.length) avisos.push(`${pre}${sinJornada.map((f) => nombreCompleto(f.persona)).join(', ')} ${sinJornada.length === 1 ? 'es fijo y no tiene' : 'son fijos y no tienen'} jornada: todas sus horas cuentan como trato (Condiciones de pago).`);
    const sinSueldo = fijos.filter((f) => !f.condicion?.sueldo_base && !conSueldo.has(f.vinculo.persona_id));
    if (sinSueldo.length) avisos.push(`${pre}${sinSueldo.map((f) => nombreCompleto(f.persona)).join(', ')} sin sueldo base en Condiciones de pago${datos.length > 1 ? '' : ' (si su sueldo lo paga otra empresa del grupo, está bien)'}.`);
    const sinValor = d.filas.filter((r) => !esFijo(r) && r.f.totMin && !r.f.vh).map((r) => r.f);
    if (sinValor.length) avisos.push(`${pre}${sinValor.map((f) => nombreCompleto(f.persona)).join(', ')} con horas pero sin cargo ni valor hora: no suman pago.`);
    if (d.repetidos) avisos.push(`${pre}${d.repetidos} día${d.repetidos === 1 ? '' : 's'} con registros de horas que se pisan (el tiempo repetido cuenta una vez).`);
    if (d.ocultos.size) avisos.push(`${pre}${d.ocultos.size} persona${d.ocultos.size === 1 ? '' : 's'} fuera del cierre (ver al final de cada sección).`);
    if (d.sinCierres) avisos.push(`${pre}falta aplicar la migración Remuneraciones 007: no se pueden ocultar personas ni marcar el mes como enviado.`);
  }
  const hoy = hoyISO().slice(0, 7);
  return el('div', { class: 'cierre-paso' }, el('span', { class: 'cierre-num' }, '1'), el('div', { class: 'cierre-paso-cuerpo' },
    el('strong', {}, 'Revisar'),
    mes > hoy ? el('p', { class: 'texto-suave' }, 'Mes que aún no empieza.') : null,
    avisos.length ? el('ul', { class: 'cierre-avisos' }, avisos.map((a) => el('li', {}, icono('alerta', { tam: 14 }), ' ', a)))
      : el('p', { class: 'texto-suave' }, icono('check', { tam: 14 }), ' Sin avisos: horas, jornadas y sueldos en orden.')));
}

// Pago del mes (Remuneraciones 012, 2026-11-24, pedido de Enzo): por empresa, el total pagado con su transferencia. Queda
// como gasto pagado en Compras y gastos (categoría Mano de obra; Administrativa ve el total, no el detalle) y no se
// suma dos veces en el Estado de resultados. Los pagos semanales y las quincenas confirmadas pasan solos.
function pagosDelMes(ctx, datos, mes, secs) {
  const ok = datos.filter((d) => !d.error && !d.sinCierres && d.puede('remu', 'ver'));
  if (!ok.length) return null;
  const caja = el('div', { class: 'cierre-pagos' });
  const pintar = async () => {
    const filas = await Promise.all(ok.map(async (d) => {
      const { data } = await ctx.api.rpc('remu_pagos_mes', { p_empresa: d.empresa.id, p_mes: mes });
      // A pagar de la empresa con lo que va en el cierre (mismas filas que la tabla)
      const aPagarEmp = secs.filter((s) => s.d === d).flatMap((s) => s.filas).reduce((x, r) => x + aPagar(r), 0);
      return { d, pagos: data ?? [], aPagarEmp };
    }));
    caja.replaceChildren(...filas.map(({ d, pagos, aPagarEmp }) => {
      const pagado = pagos.reduce((x, p) => x + Number(p.total), 0);
      const editar = d.puede('remu', 'editar');
      return el('div', { class: 'cierre-pago-emp' },
        el('div', {}, el('strong', {}, `${ok.length > 1 ? `${nombreEmpresa(d.empresa)} · ` : ''}Pagado del mes: ${dinero(pagado)}`),
          el('span', { class: 'texto-suave texto-chico' }, pagado ? ` de ${dinero(aPagarEmp)} a pagar` : ' · aún no se registra el pago')),
        pagos.length ? el('ul', { class: 'cierre-pagos-lista texto-chico' }, pagos.map((p) => el('li', {},
          `${new Date(`${p.fecha}T12:00`).toLocaleDateString('es-CL')} · ${dinero(p.total)}${p.archivo ? '' : ' · falta la transferencia'}${p.notas ? ` · ${p.notas}` : ''} `,
          editar ? el('button', { type: 'button', class: 'boton-enlace texto-chico', onclick: async () => {
            const { error } = await ctx.api.rpc('remu_pago_mes_quitar', { p_registro: p.id });
            if (error) avisar(error.message, 'error'); else { avisar('Pago quitado.'); pintar(); }
          } }, 'Quitar') : null))) : null,
        editar ? boton('Registrar pago del mes', { icono: 'dinero', onclick: () => abrirFormulario({
          titulo: `Pago de sueldos · ${nombreEmpresa(d.empresa)} · ${nombreMes(mes)}`,
          mensaje: 'Queda como gasto pagado en Compras y gastos (categoría Mano de obra), con el total y la transferencia. Quien lleva Costos ve solo el total.',
          campos: [
            { id: 'monto', etiqueta: 'Total pagado', tipo: 'number', requerido: true, valor: String(Math.max(0, aPagarEmp - pagado) || '') },
            { id: 'fecha', etiqueta: 'Fecha del pago', tipo: 'date', requerido: true, valor: hoyISO() },
            { id: 'medio', etiqueta: 'Medio', opciones: [['transferencia', 'Transferencia'], ['efectivo', 'Efectivo'], ['cheque', 'Cheque'], ['otro', 'Otro']], valor: 'transferencia' },
            { id: 'archivo', etiqueta: 'Transferencia o comprobante (foto o PDF)', tipo: 'file', accept: 'image/*,application/pdf' },
            { id: 'nota', etiqueta: 'Nota (opcional)' },
          ],
          textoGuardar: 'Registrar pago',
          alGuardar: async (x) => {
            const monto = Math.round(Number(x.monto));
            if (!(monto > 0)) throw new Error('El total debe ser mayor a cero.');
            let ruta = null;
            if (x.archivo?.size) {
              const { subirArchivo } = await import('../../core/adjuntos.js?v=52d317e2');
              ruta = (await subirArchivo(ctx.api, { empresaId: d.empresa.id, modulo: 'costos', archivo: x.archivo, tabla: 'fin_registros' })).ruta;
            }
            const { error } = await ctx.api.rpc('remu_pago_mes', { p_empresa: d.empresa.id, p_mes: mes, p_monto: monto, p_fecha: x.fecha, p_medio: x.medio, p_archivo: ruta, p_nota: x.nota?.trim() || null });
            if (error) throw new Error(error.message);
            avisar('Pago registrado: ya está en Compras y gastos.'); pintar();
          },
        }) }) : null);
    }));
  };
  pintar();
  return caja;
}

// Marcar el mes como enviado (por empresa); se puede deshacer
function marcarEnviado(ctx, datos, mes) {
  const ok = datos.filter((d) => !d.error && !d.sinCierres && d.puede('remu', 'editar'));
  if (!ok.length) return null;
  const enviados = ok.filter((d) => d.cierre?.cerrado_at);
  const todos = enviados.length === ok.length;
  return boton(todos ? `Enviado el ${new Date(enviados[0].cierre.cerrado_at).toLocaleDateString('es-CL')}` : 'Marcar como enviado', {
    icono: 'check',
    title: todos ? 'Toca para volver a dejarlo pendiente' : 'Deja registrado que el cierre del mes se envió a quien hace las liquidaciones',
    onclick: async () => {
      const cerrado = todos ? null : new Date().toISOString();
      for (const d of ok) {
        const { error } = await ctx.api.from('remu_cierres').upsert({ empresa_id: d.empresa.id, mes, ocultos: [...d.ocultos], cerrado_at: cerrado, updated_at: new Date().toISOString() });
        if (error) { avisar(error.message, 'error'); return; }
      }
      avisar(cerrado ? 'Cierre marcado como enviado.' : 'Cierre pendiente otra vez.'); ctx.refrescar();
    },
  });
}

// Menú de columnas: cuáles van y en qué orden
function menuColumnas(prefs, alCambiar) {
  const lista = el('div', { class: 'cierre-cols-lista' });
  const pintarLista = () => {
    const orden = [...prefs.cols, ...COLUMNAS.map((c) => c.k).filter((k) => !prefs.cols.includes(k))];
    lista.replaceChildren(
      el('label', { class: 'casilla' }, el('input', { type: 'checkbox', checked: prefs.vacias, onchange: (ev) => { prefs.vacias = ev.target.checked; alCambiar(); } }), 'Ocultar columnas sin valores'),
      ...orden.map((k) => {
        const c = COLUMNAS.find((x) => x.k === k); const i = prefs.cols.indexOf(k); const va = i >= 0;
        const mover = (d) => { const j = i + d; if (j < 0 || j >= prefs.cols.length) return; const a = [...prefs.cols]; a.splice(i, 1); a.splice(j, 0, k); prefs.cols = a; alCambiar(); pintarLista(); };
        return el('div', { class: 'cierre-col' },
          el('label', { class: 'casilla' }, el('input', { type: 'checkbox', checked: va, disabled: SIEMPRE.has(k), title: SIEMPRE.has(k) ? 'Siempre va en el cierre' : null, onchange: (ev) => {
            prefs.cols = ev.target.checked ? [...prefs.cols, k] : prefs.cols.filter((x) => x !== k); alCambiar(); pintarLista(); } }), c.t),
          va ? el('span', {},
            el('button', { type: 'button', class: 'boton-icono', 'aria-label': `Subir ${c.t}`, title: 'Más a la izquierda', disabled: i === 0, onclick: () => mover(-1) }, icono('arriba', { tam: 14 })),
            el('button', { type: 'button', class: 'boton-icono', 'aria-label': `Bajar ${c.t}`, title: 'Más a la derecha', disabled: i === prefs.cols.length - 1, onclick: () => mover(1) }, icono('abajo', { tam: 14 }))) : null);
      }),
      el('button', { type: 'button', class: 'boton-enlace texto-chico', onclick: () => { prefs.cols = [...PORDEFECTO]; prefs.vacias = true; alCambiar(); pintarLista(); } }, 'Volver a las columnas de siempre'));
  };
  pintarLista();
  return el('details', { class: 'cierre-cols' }, el('summary', { class: 'boton boton-secundario' }, icono('columnas', { tam: 16 }), 'Columnas'), lista);
}

// Tabla de una sección: nombre con sus movimientos, columnas elegidas, subtotal y las personas ocultas al final
function tablaSeccion(ctx, s, todasCols, { mes, grupo, repintar }) {
  const d = s.d;
  const cols = todasCols.filter((c) => c.k !== 'rut');   // en pantalla el RUT va bajo el nombre: así caben Total y A pagar
  const conRut = cols.length < todasCols.length;
  const editar = d.puede('remu', 'editar') && !d.sinCierres;
  const sumar = (filas) => cols.map((c) => (c.suma ? filas.reduce((x, r) => x + (Number(c.v(r)) || 0), 0) : null));
  const ocultar = async (r, ocultar) => {
    const id = r.f.vinculo.persona_id;
    if (ocultar) d.ocultos.add(id); else d.ocultos.delete(id);
    const { error } = await ctx.api.from('remu_cierres').upsert({ empresa_id: d.empresa.id, mes, ocultos: [...d.ocultos], cerrado_at: d.cierre?.cerrado_at ?? null, updated_at: new Date().toISOString() });
    if (error) { avisar(error.message, 'error'); if (ocultar) d.ocultos.delete(id); else d.ocultos.add(id); }
    repintar();
  };
  const marcarPermiso = async (r, si) => {
    const ids = new Set(d.permisos); const id = r.f.vinculo.persona_id;
    if (si) ids.add(id); else ids.delete(id);
    const { error } = await ctx.api.from('remu_cierres').upsert({ empresa_id: d.empresa.id, mes, permisos: [...ids], updated_at: new Date().toISOString() });
    if (error) { avisar(error.message, 'error'); return; }
    if (si) d.permisos.add(id); else d.permisos.delete(id);
    repintar();
  };
  const detalle = (r) => {
    const hash = ctx.ruta('remu.detalle', { p: r.f.vinculo.persona_id, m: mes });
    return grupo ? el('a', { href: hash, onclick: (ev) => { ev.preventDefault(); ctx.abrirEnEmpresa(d.empresa, hash); } }, el('strong', {}, nombreCompleto(r.f.persona)))
      : el('a', { href: hash }, el('strong', {}, nombreCompleto(r.f.persona)));
  };
  const nombre = (r) => el('td', {},
    el('div', { class: 'cierre-nombre' }, detalle(r),
      editar ? el('button', { type: 'button', class: 'boton-icono cierre-ojo', title: 'Sacar del cierre (no cambia sus pagos)', 'aria-label': `Sacar a ${nombreCompleto(r.f.persona)} del cierre`, onclick: () => ocultar(r, true) }, icono('ojo', { tam: 14 })) : null),
    el('div', { class: 'texto-suave texto-chico' }, [conRut ? r.f.persona.rut : null, r.f.cargo?.nombre ?? r.f.vinculo.cargo, esFijo(r) && r.f.condicion?.art22 ? 'Art. 22' : null].filter(Boolean).join(' · ')),
    (() => { const hash = ctx.ruta('remu.detalle', { p: r.f.vinculo.persona_id, m: mes }); return chipsAvisos(r.f, hash, grupo ? () => ctx.abrirEnEmpresa(d.empresa, hash) : null); })(),
    editar && diasSinSueldo(r) ? el('label', { class: 'casilla texto-chico', title: 'Su sueldo fijo parte a mitad de mes: solo informa por qué no se pagan esos días, no cambia el monto' },
      el('input', { type: 'checkbox', checked: d.permisos.has(r.f.vinculo.persona_id), onchange: (ev) => marcarPermiso(r, ev.target.checked) }),
      ` Del 1 al ${diasSinSueldo(r)}: permiso sin goce`) : null,
    el('div', { class: 'remu-fijos' },
      (r.f.itemsFijos ?? []).map((it) => el('span', { class: `chip ${MOVIMIENTOS[it.clase]?.g === 'hab' ? 'chip-ok' : 'chip-pend'}`, title: it.concepto },
        `${esAguinaldoPagado(it) ? 'Aguinaldo pagado' : MOVIMIENTOS[it.clase]?.t ?? it.clase} ${dinero(it.monto)}`,
        d.puede('remu', 'eliminar') && !it.quincena_id ? el('button', { type: 'button', class: 'chip-quitar', 'aria-label': `Quitar ${it.clase} de ${dinero(it.monto)}`, onclick: () => quitarMovimiento(ctx, it) }, icono('cerrar', { tam: 12 })) : null)),
      d.puede('remu', 'crear') ? el('button', { type: 'button', class: 'boton-enlace texto-chico', onclick: () => movimiento(ctx, d, r.f, mes) }, '+ Movimiento') : null));
  const tot = sumar(s.filas);
  const clase = (c) => (c.tipo === 'texto' ? '' : 'num');
  return el('div', { class: 'remu-grupo' },
    el('h2', { class: 'remu-grupo-titulo' }, grupo ? el('i', { class: 'cierre-punto', style: `background:${d.empresa.color || 'var(--empresa)'}` }) : null, s.fijo ? el('span', { class: 'chip chip-fijo' }, s.titulo) : s.titulo,
      el('span', { class: 'texto-suave texto-chico' }, ` · ${s.filas.length} ${s.filas.length === 1 ? 'persona' : 'personas'}${s.fijo || d.mensual ? '' : ' · ya pagados cada semana'}`)),
    el('div', { class: 'tabla-contenedor tabla-tarjetas' }, el('table', { class: 'tabla cierre-tabla' },
      el('thead', {}, el('tr', {}, el('th', {}, 'Trabajador'), cols.map((c) => el('th', { class: clase(c), title: c.nota ?? null }, c.t)))),
      el('tbody', {}, s.filas.map((r) => el('tr', { class: s.fijo ? 'fila-fijo' : '' }, nombre(r), cols.map((c) => { const v = c.v(r);
        if (c.k === 'autos' && v) return el('td', { class: 'num' }, el('button', { type: 'button', class: 'boton-enlace', title: 'Ver los autos del mes', onclick: () => verBono(ctx, datosBono.get(r.e.id), mes) }, texto(c, v)));
        return el('td', { class: `${clase(c)}${c.neg && v ? ' pct-mal' : ''}` }, c.fuerte ? el('strong', {}, texto(c, v)) : texto(c, v)); })))),
      el('tfoot', {}, el('tr', { class: 'remu-cal-subtotal' }, el('td', {}, el('strong', {}, 'Subtotal')),
        cols.map((c, i) => el('td', { class: clase(c) }, tot[i] == null ? '' : c.fuerte ? el('strong', {}, texto(c, tot[i])) : texto(c, tot[i]))))))),
    s.ocultas.length ? el('p', { class: 'texto-suave texto-chico cierre-ocultas' }, 'Fuera del cierre: ',
      s.ocultas.map((r, i) => [i ? ', ' : '', nombreCompleto(r.f.persona), editar ? [' ', el('button', { type: 'button', class: 'boton-enlace texto-chico', onclick: () => ocultar(r, false) }, 'volver a incluir')] : null])) : null);
}

// ---------------------------------------------------------------- Movimientos

const OPCIONES_MOV = Object.entries(MOVIMIENTOS).map(([k, m]) => [k, `${m.t}${m.g === 'pag' ? ' (ya pagado: se resta de A pagar)' : m.g === 'des' ? ' (se descuenta del total)' : ' (se suma al total)'}`]);

async function guardarMovimiento(ctx, empresaId, personaId, mes, v) {
  const monto = Math.round(Number(v.monto));
  if (!(monto > 0)) throw new Error('El monto debe ser mayor que cero.');
  const m = MOVIMIENTOS[v.clase];
  const { error } = await ctx.api.from('remu_items').insert({ empresa_id: empresaId, persona_id: personaId, mes, clase: v.clase, tipo: m.tipo, concepto: v.concepto.trim() || m.t, monto });
  if (error) throw new Error(error.message);
  avisar(`${m.t} agregado.`); ctx.refrescar();
}

function movimiento(ctx, d, f, mes) {
  abrirFormulario({
    titulo: `Movimiento · ${nombreCompleto(f.persona)}`,
    mensaje: `${nombreMes(mes)}${d.empresa ? ` · ${nombreEmpresa(d.empresa)}` : ''}.`,
    campos: [
      { id: 'clase', etiqueta: 'Tipo', opciones: OPCIONES_MOV },
      { id: 'monto', etiqueta: 'Monto', tipo: 'number', requerido: true },
      { id: 'concepto', etiqueta: 'Detalle (opcional)', ayuda: 'Ej.: Anticipo del 15; Aguinaldo Fiestas Patrias.' },
    ],
    textoGuardar: 'Agregar',
    alGuardar: (v) => guardarMovimiento(ctx, d.empresa.id, f.vinculo.persona_id, mes, v),
  });
}

// Movimiento a cualquier persona de la empresa (aunque no tenga horas este mes): así entra al cierre
function nuevoMovimiento(ctx, datos, mes) {
  const ok = datos.filter((d) => !d.error && d.puede('remu', 'crear'));
  const personas = (d) => [...d.base.vinculos, ...(d.base.sociosConSueldo ?? [])].filter((v) => v.estado === 'activo' || d.filas.some((r) => r.f.vinculo.persona_id === v.persona_id))
    .sort((a, b) => nombreCompleto(a.personas).localeCompare(nombreCompleto(b.personas))).map((v) => [v.persona_id, `${nombreCompleto(v.personas)} · ${v.personas.rut}`]);
  abrirFormulario({
    titulo: 'Agregar movimiento',
    mensaje: `${nombreMes(mes)}. La persona entra al cierre aunque no tenga horas este mes. Para pagarle sueldo, configúralo en Condiciones de pago.`,
    campos: [
      ...(ok.length > 1 ? [{ id: 'empresa', etiqueta: 'Empresa', opciones: ok.map((d) => [d.empresa.id, nombreEmpresa(d.empresa)]),
        alCambiar: ({ valor, opciones }) => opciones('persona', personas(ok.find((d) => d.empresa.id === valor))) }] : []),
      { id: 'persona', etiqueta: 'Trabajador', opciones: personas(ok[0]), requerido: true },
      { id: 'clase', etiqueta: 'Tipo', opciones: OPCIONES_MOV },
      { id: 'monto', etiqueta: 'Monto', tipo: 'number', requerido: true },
      { id: 'concepto', etiqueta: 'Detalle (opcional)' },
    ],
    textoGuardar: 'Agregar',
    alGuardar: (v) => guardarMovimiento(ctx, v.empresa || ok[0].empresa.id, v.persona, mes, v),
  });
}

async function quitarMovimiento(ctx, it) {
  if (!confirm(`¿Quitar ${(MOVIMIENTOS[it.clase]?.t ?? it.clase).toLowerCase()} de ${dinero(it.monto)}?`)) return;
  const { error } = await ctx.api.from('remu_items').delete().eq('id', it.id);
  if (error) { avisar(error.message, 'error'); return; }
  avisar('Quitado.'); ctx.refrescar();
}

// ---------------------------------------------------------------- Excel y PDF

async function exportar(ctx0, { secs, cols, mes, titulo, grupo }, formato, b) {
  b.disabled = true;
  // Documentos del Grupo: membrete y pie con el nombre del grupo (ISgroup), no "Grupo · todas las empresas"
  const ctx = grupo ? { ...ctx0, empresa: { ...ctx0.empresa, nombre_fantasia: 'ISgroup', razon_social: 'ISgroup' } } : ctx0;
  try {
    const todas = secs.flatMap((s) => s.filas);
    const total = todas.reduce((x, r) => x + aPagar(r), 0);
    const tituloDoc = `${titulo} · ${nombreMes(mes)}`;
    const subtitulo = `${todas.length} trabajadores · a pagar ${dinero(total)}`;
    const notas = notasDe(cols, todas);
    const nombreArchivo = `remuneraciones-${grupo ? 'grupo-' : ''}${mes}`;
    const cab = ['Trabajador', ...cols.map((c) => c.t)];
    const sumar = (filas) => cols.map((c) => (c.suma ? filas.reduce((x, r) => x + (Number(c.v(r)) || 0), 0) : null));
    if (formato === 'excel') {
      const { nuevoExcel } = await import('../../core/excel.js?v=52d317e2');
      const x = await nuevoExcel(ctx, { titulo: tituloDoc, subtitulo });
      const valor = (c, v) => (c.neg && v ? -v : v);
      const tipo = (c) => (c.tipo === 'dias' ? 'entero' : c.tipo);
      for (const s of secs) {
        x.tabla({ titulo: s.titulo, columnas: [{ t: 'Trabajador', tipo: 'texto' }, ...cols.map((c) => ({ t: c.t, tipo: tipo(c), ancho: c.k === 'permiso' ? 14 : undefined }))],
          filas: s.filas.map((r) => [nombreCompleto(r.f.persona), ...cols.map((c) => valor(c, c.v(r)))]),
          total: ['Subtotal', ...sumar(s.filas).map((v, i) => (v == null ? null : valor(cols[i], v)))] });
      }
      x.total('Total a pagar', total);
      x.notas(notas);
      await x.guardar(nombreArchivo);
      return;
    }
    const { nuevoPdf } = await import('../../core/pdf.js?v=52d317e2');
    const pdf = await nuevoPdf(ctx, { titulo: tituloDoc, subtitulo, horizontal: true });
    const doc = pdf.doc;
    const tam = cols.length > 16 ? 6.3 : cols.length > 12 ? 7 : 8;
    const enPdf = (c, v) => String(texto(c, v)).replace(/\u2212/g, '-');
    // Anchos iguales en todas las secciones (las tablas quedan alineadas) y según lo que hay que escribir: Trabajador
    // con el nombre más largo en una línea; el resto del ancho se reparte entre las columnas según su contenido.
    const anchoUtil = doc.internal.pageSize.getWidth() - 30;
    const pad = 1.4 * 2 + 1;
    doc.setFont('helvetica', 'normal').setFontSize(tam);
    const ancho = (t) => doc.getTextWidth(String(t ?? ''));
    const filasPdf = secs.flatMap((s) => s.filas);
    const anchoNombre = Math.min(anchoUtil * 0.3, Math.max(28, ...filasPdf.map((r) => ancho(nombreCompleto(r.f.persona)) + pad), ancho('Subtotal') + pad));
    doc.setFont('helvetica', 'bold');
    const necesita = cols.map((c) => Math.max(12,
      ...String(c.tipo === 'horas' ? c.t : c.t).split(/\s+/).map((w) => ancho(w) + pad),   // la cabecera puede partirse en palabras
      ...filasPdf.map((r) => ancho(enPdf(c, c.v(r))) + pad),
      ...secs.map((s) => { const t = sumar(s.filas)[cols.indexOf(c)]; return t == null ? 0 : ancho(enPdf(c, t)) + pad; })));
    doc.setFont('helvetica', 'normal');
    const totalNec = necesita.reduce((x, n) => x + n, 0);
    const resto = anchoUtil - anchoNombre;
    const anchosCol = necesita.map((n) => (totalNec ? n * resto / totalNec : resto / cols.length));
    const anchos = { 0: { cellWidth: anchoNombre }, ...Object.fromEntries(cols.map((c, i) => [i + 1, { cellWidth: anchosCol[i], halign: c.tipo === 'texto' ? 'left' : c.tipo === 'dias' ? 'center' : 'right', fontStyle: c.fuerte ? 'bold' : 'normal' }])) };
    const color = (ctx.empresa.color || '#1f4e8c').match(/\w\w/g).map((h) => parseInt(h, 16));
    for (const s of secs) {
      if (pdf.y > doc.internal.pageSize.getHeight() - 40) { doc.addPage(); pdf.saltar(15 - pdf.y); }
      doc.setFont('helvetica', 'bold').setFontSize(10.5).setTextColor(28, 35, 48).text(`${s.titulo} · ${s.filas.length}`, 15, pdf.y);
      const tot = sumar(s.filas);
      doc.autoTable({
        startY: pdf.y + 2, head: [cab],
        body: [...s.filas.map((r) => [nombreCompleto(r.f.persona), ...cols.map((c) => enPdf(c, c.v(r)))]),
          ['Subtotal', ...cols.map((c, i) => (tot[i] == null ? '' : enPdf(c, tot[i])))]],
        margin: { left: 15, right: 15, bottom: 18 },
        styles: { font: 'helvetica', fontSize: tam, cellPadding: 1.4, textColor: [28, 35, 48], lineColor: [221, 225, 231], lineWidth: 0.1, overflow: 'linebreak' },
        headStyles: { fillColor: color, textColor: 255, fontStyle: 'bold', halign: 'center', valign: 'middle' },
        alternateRowStyles: { fillColor: [247, 248, 250] },
        columnStyles: anchos,
        didParseCell: (h) => { if (h.section === 'body' && h.row.index === s.filas.length) { h.cell.styles.fontStyle = 'bold'; h.cell.styles.fillColor = [236, 239, 244]; } },
      });
      pdf.saltar(doc.lastAutoTable.finalY + 8 - pdf.y);
    }
    // El resumen de totales no se parte entre páginas
    doc.setFont('helvetica', 'normal').setFontSize(8);
    const lineas = notas.flatMap((n) => doc.splitTextToSize(n, anchoUtil));
    if (pdf.y + 10 + lineas.length * 4.4 > doc.internal.pageSize.getHeight() - 20) { doc.addPage(); pdf.saltar(15 - pdf.y); }
    doc.setFont('helvetica', 'bold').setFontSize(12).setTextColor(28, 35, 48).text('Total a pagar', 15, pdf.y)
      .text(dinero(total), doc.internal.pageSize.getWidth() - 15, pdf.y, { align: 'right' });
    pdf.saltar(8);
    doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(91, 101, 118);
    for (const l of lineas) { doc.text(l, 15, pdf.y); pdf.saltar(4.4); }
    if (formato === 'pdf') { pdf.guardar(nombreArchivo); return; }
    vistaPrevia(pdf.blob(), () => pdf.guardar(nombreArchivo), tituloDoc);
  } catch (e) { avisar(e.message, 'error'); } finally { b.disabled = false; }
}

function vistaPrevia(blob, descargar, titulo) {
  const url = URL.createObjectURL(blob);
  const dialogo = el('dialog', { class: 'modal cierre-previa', 'aria-label': 'Vista previa' },
    el('header', { class: 'modal-cabecera' }, el('h2', {}, `Vista previa · ${titulo}`),
      el('div', { class: 'listado-acciones' }, boton('Descargar PDF', { icono: 'descargar', tipo: 'primario', onclick: () => descargar() }),
        el('button', { type: 'button', class: 'boton-icono', 'aria-label': 'Cerrar', onclick: () => cerrar() }, icono('cerrar')))),
    el('iframe', { src: url, title: 'Vista previa del PDF' }));
  const cerrar = () => { dialogo.close(); dialogo.remove(); URL.revokeObjectURL(url); };
  dialogo.addEventListener('cancel', () => setTimeout(cerrar));
  document.body.append(dialogo); dialogo.showModal();
}
