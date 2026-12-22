// Liquidación legal en sombra (etapa 1 del plan para reemplazar a Buk). Función pura: recibe la fila del mes que ya
// calcula Remuneraciones (resumenMes: sueldo, horas o tratos, vueltas, bonos, descuentos, anticipos), la ficha de la
// persona y los parámetros del mes, y devuelve la liquidación: haberes, descuentos legales, líquido y costo empresa.
// No escribe nada ni tiene valor legal: sirve para comparar con Buk hasta que cuadre.
// Supuestos (se muestran en pantalla): todo lo que paga Remuneraciones es imponible y tributable; la gratificación se
// paga cada mes con el 25 % y tope mensual de 4,75 ingresos mínimos ÷ 12; la salud es 7 % (no hay plan de Isapre en la
// ficha); el Seguro de Cesantía sigue el tipo de contrato de la ficha.
import { claveAfp } from './parametros.js?v=4ed0b47d';

const r = (n) => Math.round(n);

// Líquido pactado (Enzo, 2026-12-01): el sueldo de los fijos ($750.000) es lo que reciben líquido, con las
// imposiciones ya descontadas. Se busca el sueldo base bruto que, con su gratificación y sus descuentos legales, deja
// ese líquido; lo demás del mes (horas extra, vueltas, bono, extras) se suma encima en bruto.
export function liquidar(args) {
  const { fila } = args;
  if (fila.modo !== 'fijo' || !(fila.sueldo > 0) || args.pactadoBruto === false) return liquidarBruto(args);
  const soloSueldo = { ...fila, baseContable: 0, montoVueltas: 0, bonoAutos: 0, extra: 0, movHab: 0, descuento: 0, movDes: 0, movPag: 0 };
  const liq = (B) => liquidarBruto({ ...args, fila: { ...soloSueldo, sueldo: B }, sinAsignacion: true }).liquido;
  let lo = fila.sueldo * 0.3, hi = fila.sueldo * 2;
  while (liq(hi) < fila.sueldo) hi *= 1.5;
  for (let i = 0; i < 60 && hi - lo > 0.5; i++) { const m = (lo + hi) / 2; if (liq(m) < fila.sueldo) lo = m; else hi = m; }
  const base = Math.round(hi);
  const L = liquidarBruto({ ...args, fila: { ...fila, sueldo: base } });
  L.haberes = L.haberes.map((h) => (h.concepto === 'Sueldo base' ? { ...h, nota: `calculado para que el líquido sea ${fila.sueldo.toLocaleString('es-CL')} (líquido pactado)` } : h));
  L.liquidoPactado = fila.sueldo;
  return L;
}

function liquidarBruto({ fila, persona, vinculo, P, sinAsignacion = false }) {
  const avisos = [];
  const topeAfp = P.topeAfpUF * P.uf;
  const topeAfc = P.topeAfcUF * P.uf;
  const fijo = fila.modo === 'fijo';

  // Haberes que vienen de Remuneraciones
  const haberes = [];
  const add = (concepto, monto, nota = null) => { if (monto) haberes.push({ concepto, monto: r(monto), nota }); };
  if (fijo) add('Sueldo base', fila.sueldo);
  add(fijo ? 'Horas extra' : 'Sueldo por horas', fila.baseContable, fijo ? 'como las calcula hoy Remuneraciones (valor del trato)' : `${(fila.pagoMin / 60).toFixed(1)} h × ${Math.round(fila.vh)}`);
  add('Vueltas', fila.montoVueltas);
  add('Bono por autos', fila.bonoAutos);
  add('Extras y bonos', (fila.extra || 0) - (fila.rendiciones || 0) + (fila.movHab || 0));   // rendiciones (Costos 027): devolución de gastos, no remuneración
  const baseGrat = haberes.reduce((s, h) => s + h.monto, 0);
  const topeGrat = (P.gratificacion.topeIngresosMinimos * P.ingresoMinimo) / 12;
  const grat = r(Math.min(baseGrat * P.gratificacion.tasa / 100, topeGrat));
  add('Gratificación legal', grat, `25 % con tope mensual de ${P.gratificacion.topeIngresosMinimos} ingresos mínimos ÷ 12`);
  const imponible = haberes.reduce((s, h) => s + h.monto, 0);

  // Asignación familiar (no imponible)
  const cargas = Number(persona.cargas) || 0;
  const tramo = P.asignacionFamiliar.find((t) => imponible <= t.hasta);
  const asignacion = !sinAsignacion && cargas && tramo ? cargas * tramo.monto : 0;

  // Descuentos legales
  const afpClave = claveAfp(persona.afp);
  if (!afpClave) avisos.push('Sin AFP en la ficha: no se descuenta AFP.');
  const tasaAfp = afpClave ? P.afp[afpClave] : 0;
  const baseAfp = Math.min(imponible, topeAfp);
  const afp = r(baseAfp * tasaAfp / 100);
  if (!persona.salud) avisos.push('Sin sistema de salud en la ficha: se usa 7 %.');
  else if (!/fonasa/i.test(persona.salud)) avisos.push(`${persona.salud}: se usa el 7 % legal (falta el plan de Isapre en UF).`);
  const salud = r(baseAfp * P.salud / 100);
  const tipoAfc = vinculo.contrato_indefinido ? (/11|más de/i.test(persona.regimen_afc ?? '') ? 'indefinido11' : 'indefinido') : 'plazo';
  if (!vinculo.contrato_indefinido) avisos.push('Contrato a plazo u obra según la ficha (cesantía: 3 % de cargo del empleador).');
  const baseAfc = Math.min(imponible, topeAfc);
  const afcTrab = r(baseAfc * P.afc[tipoAfc].trabajador / 100);
  const tributable = Math.max(0, imponible - afp - salud - afcTrab);
  const tramoImp = P.impuesto.find((t) => tributable <= t.hasta);
  const impuesto = Math.max(0, r(tributable * tramoImp.factor - tramoImp.rebaja));
  const descuentosLegales = afp + salud + afcTrab + impuesto;

  // Otros descuentos y anticipos ya pagados
  const otros = (fila.descuento || 0) + (fila.movDes || 0);
  const anticipos = fila.movPag || 0;
  const liquido = imponible + asignacion - descuentosLegales - otros;
  const aPagar = liquido - anticipos;

  // Costo de la empresa
  const E = P.empleador;
  const aportes = [
    { concepto: 'Cuenta individual (reforma)', monto: r(baseAfp * E.cuentaIndividual / 100) },
    { concepto: 'Rentabilidad protegida', monto: r(baseAfp * E.rentabilidadProtegida / 100) },
    { concepto: 'Expectativa de vida', monto: r(baseAfp * E.expectativaVida / 100) },
    { concepto: 'SIS', monto: r(baseAfp * E.sis / 100) },
    { concepto: 'Seguro de cesantía', monto: r(baseAfc * P.afc[tipoAfc].empleador / 100) },
    { concepto: 'Mutual (Ley 16.744)', monto: r(imponible * (P.mutual.basica + P.mutual.adicional) / 100) },
  ];
  const costoEmpresa = imponible + aportes.reduce((s, a) => s + a.monto, 0);   // la asignación familiar la paga el Estado

  // Ingreso mínimo
  if (fijo && fila.condicion?.sueldo_base && fila.condicion.sueldo_base < P.ingresoMinimo) avisos.push(`Sueldo base de $${fila.condicion.sueldo_base} bajo el ingreso mínimo.`);
  if (!fijo && fila.vh) {
    const minHora = P.ingresoMinimo / (P.jornadaSemanal * 52 / 12);
    if (fila.vh < minHora) avisos.push(`Valor hora $${Math.round(fila.vh)} bajo el mínimo por hora ($${Math.round(minHora)}).`);
  }
  if (!persona.fecha_nacimiento) avisos.push('Sin fecha de nacimiento (cambia AFP y cesantía si tiene más de 65).');

  return {
    haberes, imponible, asignacion, tributable,
    descuentos: [
      { concepto: afpClave ? `AFP ${afpClave} (${tasaAfp} %)` : 'AFP', monto: afp },
      { concepto: `Salud (${P.salud} %)`, monto: salud },
      { concepto: `Seguro de cesantía (${P.afc[tipoAfc].trabajador} %)`, monto: afcTrab },
      { concepto: 'Impuesto único', monto: impuesto },
    ],
    descuentosLegales, otros, anticipos, liquido, aPagar, aportes, costoEmpresa, avisos,
  };
}
