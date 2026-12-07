// Parámetros legales de la liquidación por mes (etapa 1 del plan para reemplazar a Buk: liquidación en sombra, solo
// en local). Mientras se prueba van en el código; cuando Enzo lo apruebe pasan a una tabla de la base que se carga cada
// mes. Cada valor lleva su fuente; lo que no se pudo confirmar va en `porConfirmar` y se muestra en la pantalla.
// Tasas en %, montos en pesos.

export const PARAMETROS = {
  '2026-11': {
    fuente: 'Previred, indicadores previsionales para remuneraciones de noviembre 2026 (previred.com/indicadores-previsionales) · SII, impuesto único de noviembre 2026 (sii.cl/valores_y_fechas/impuesto_2da_categoria/impuesto2026.htm) · Previred, gradualidad de la reforma (previred.com/reforma-de-pensiones-empresas)',
    uf: 41439.89,                 // UF al 30-nov-2026
    utm: 72440,
    ingresoMinimo: 553553,        // "Renta mínima imponible" de Previred (por confirmar que sea el ingreso mínimo)
    jornadaSemanal: 42,           // horas (Ley 21.561: 42 h desde abril de 2026)
    topeAfpUF: 90,                // tope imponible AFP y salud
    topeAfcUF: 135.2,             // tope imponible del Seguro de Cesantía
    // Cotización de cargo del trabajador (10 % + comisión de la AFP)
    afp: { Capital: 11.44, Cuprum: 11.44, Habitat: 11.27, PlanVital: 11.16, ProVida: 11.45, Modelo: 10.58, Uno: 10.46 },
    salud: 7,
    // Cargo del empleador (Ley 21.735, gradualidad desde agosto 2026: total 3,5 %)
    empleador: { cuentaIndividual: 0.1, rentabilidadProtegida: 0.9, expectativaVida: 0.71, sis: 1.79 },
    afc: {
      indefinido: { trabajador: 0.6, empleador: 2.4 },
      plazo: { trabajador: 0, empleador: 3.0 },
      indefinido11: { trabajador: 0, empleador: 0.8 },
    },
    mutual: { basica: 0.9, adicional: 0 },   // Ley 16.744; la adicional depende de la mutual de cada empresa (por confirmar)
    gratificacion: { tasa: 25, topeIngresosMinimos: 4.75 },   // art. 50: 25 % con tope anual de 4,75 ingresos mínimos (mensual = 1/12)
    asignacionFamiliar: [          // tramo por renta: monto por carga
      { tramo: 'A', hasta: 649039, monto: 22601 },
      { tramo: 'B', hasta: 947990, monto: 13870 },
      { tramo: 'C', hasta: 1478539, monto: 4382 },
      { tramo: 'D', hasta: Infinity, monto: 0 },
    ],
    // Impuesto único de segunda categoría, mensual (SII, noviembre 2026)
    impuesto: [
      { hasta: 977940, factor: 0, rebaja: 0 },
      { hasta: 2173200, factor: 0.04, rebaja: 39117.6 },
      { hasta: 3622000, factor: 0.08, rebaja: 126045.6 },
      { hasta: 5070800, factor: 0.135, rebaja: 325255.6 },
      { hasta: 6519600, factor: 0.23, rebaja: 806981.6 },
      { hasta: 8692800, factor: 0.304, rebaja: 1289432 },
      { hasta: 22456400, factor: 0.35, rebaja: 1689300.8 },
      { hasta: Infinity, factor: 0.4, rebaja: 2812120.8 },
    ],
    porConfirmar: [
      'Ingreso mínimo: se usa la "renta mínima imponible" de Previred ($553.553).',
      'Mutual: solo la cotización básica 0,90 %; falta la adicional de la mutual de cada empresa.',
      'Semana corrida de los trabajadores por hora: todavía no se calcula.',
    ],
  },
};

// Nombre de la AFP como viene en la ficha → clave de la tabla ("Vital" → PlanVital, "Provida" → ProVida)
export function claveAfp(nombre) {
  const n = String(nombre ?? '').trim().toLowerCase().replace(/\s+/g, '');
  if (!n) return null;
  if (n.includes('vital')) return 'PlanVital';
  if (n.includes('provida')) return 'ProVida';
  return Object.keys(PARAMETROS['2026-11'].afp).find((k) => k.toLowerCase() === n) ?? null;
}
