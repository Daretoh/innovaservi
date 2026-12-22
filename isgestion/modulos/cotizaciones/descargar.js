// Descargar cotizaciones con nombre (2026-12-01, pedido de Enzo: el PDF abierto en otra pestaña se bajaba como "document")
// y la cotización del mes con sus cotizaciones de cada vehículo en un solo ZIP.
import { avisar } from '../../core/ui/aviso.js?v=38615376';
import { numeroTexto } from './datos.js?v=38615376';

const seguro = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').toUpperCase();
const patenteDe = (c) => [...new Set((c.cot_grupos ?? []).map((g) => seguro(g.patente)).filter(Boolean))];

// Hasta 3 patentes: COT-N°000222-TGFH67.pdf · más o ninguna: COT-N°000231-INNOVACION-Y-SERVICIOS-SPA.pdf
export function nombrePdf(c) {
  const pats = patenteDe(c);
  const sufijo = pats.length && pats.length <= 3 ? pats.join('-') : seguro(c.cliente_nombre) || 'CLIENTE';
  return `COT-N°${numeroTexto(c.numero)}-${sufijo}.pdf`;
}

// Facturas y sus respaldos con el mismo orden (2026-12-01, pedido de Enzo): FAC-N°000090-TGFH67.pdf,
// FAC-N°000090-INNOVACION-Y-SERVICIOS-SPA.pdf; la OC, el pago y el XML llevan el N° de la factura
export function nombreFactura(f, { cot = null, patente = null, tipo = 'factura', ruta = '' } = {}) {
  const pats = cot ? patenteDe(cot) : patente ? [seguro(patente)] : [];
  const sufijo = pats.length && pats.length <= 3 ? pats.join('-') : seguro(f.cliente_nombre) || 'CLIENTE';
  const n = `FAC-N°${String(f.numero ?? '').replace(/\D/g, '').padStart(6, '0')}`;
  const ext = (String(ruta).match(/\.([a-z0-9]{2,5})$/i)?.[1] ?? 'pdf').toLowerCase();
  const pre = { oc: `OC-${seguro(f.oc_numero) || 'SN'}-`, pago: 'PAGO-', xml: '' }[tipo] ?? '';
  return `${pre}${n}-${sufijo}.${tipo === 'xml' ? 'xml' : ext}`;
}
// URL firmada que se abre con ese nombre (el Worker de archivos lo pone al guardar)
export const conNombre = (url, nombre) => (url && nombre ? `${url}${url.includes('?') ? '&' : '?'}nombre=${encodeURIComponent(nombre)}` : url);

async function generar(ctx, c) {
  const { pdfCotizacion } = await import('./documento.js?v=38615376');
  const doc = await pdfCotizacion(ctx, c);
  doc.setProperties({ title: nombrePdf(c).replace(/\.pdf$/, '') });
  return doc;
}

// Ver en otra pestaña (el visor muestra el título)
export async function verPdf(ctx, c, b) {
  if (b) b.disabled = true;
  try { const doc = await generar(ctx, c); window.open(doc.output('bloburl'), '_blank', 'noopener'); }
  catch (e) { avisar(`No se pudo generar: ${e.message}`, 'error'); } finally { if (b) b.disabled = false; }
}

export async function descargarPdf(ctx, c, b) {
  if (b) b.disabled = true;
  try { (await generar(ctx, c)).save(nombrePdf(c)); }
  catch (e) { avisar(`No se pudo generar: ${e.message}`, 'error'); } finally { if (b) b.disabled = false; }
}

// La cotización del mes y las de cada vehículo (hijas) en una carpeta comprimida
export async function descargarConHijas(ctx, c, hijas, b) {
  if (b) b.disabled = true;
  try {
    const { cargarCotizacion } = await import('./datos.js?v=38615376');
    if (!window.JSZip) await new Promise((ok, mal) => { const sc = document.createElement('script'); sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js'; sc.onload = ok; sc.onerror = () => mal(new Error('No se pudo cargar el generador de ZIP.')); document.head.append(sc); });
    const zip = new window.JSZip();
    const carpeta = `COT-N°${numeroTexto(c.numero)}-${seguro(c.cliente_nombre) || 'CLIENTE'}`;
    const dir = zip.folder(carpeta);
    dir.file(`00-${nombrePdf(c)}`, (await generar(ctx, c)).output('arraybuffer'));
    for (const h of hijas) {
      const q = await cargarCotizacion(ctx, h.id);
      if (q) dir.file(nombrePdf(q), (await generar(ctx, q)).output('arraybuffer'));
    }
    const blob = await zip.generateAsync({ type: 'blob' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${carpeta}.zip`;
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    avisar(`Descargada con ${hijas.length} ${hijas.length === 1 ? 'cotización' : 'cotizaciones'} de vehículo.`);
  } catch (e) { avisar(e.message, 'error'); } finally { if (b) b.disabled = false; }
}
