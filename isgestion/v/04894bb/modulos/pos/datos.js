// Datos compartidos del POS.
export const MEDIOS = [['efectivo', 'Efectivo'], ['debito', 'Débito'], ['credito', 'Crédito'], ['transferencia', 'Transferencia'], ['otro', 'Otro']];
export const nombreMedio = Object.fromEntries(MEDIOS);
export const DOCS = [['boleta', 'Boleta'], ['factura', 'Factura'], ['sin', 'Sin documento']];
// Los precios del mesón llevan el IVA incluido: el neto y el IVA salen del total (igual que la base en el Estado de resultados)
export const desglose = (total) => { const neto = Math.round(Number(total || 0) / 1.19); return { neto, iva: Number(total || 0) - neto }; };
export const nombreDocVenta = Object.fromEntries(DOCS);
