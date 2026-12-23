// PDFs de Cierres y cuentas, con el diseño de la cotización (encabezado con N°, caja del cliente, tabla,
// información de pago, totales, firma, contactos y sello de ISgestión):
// - Resumen del período (cierre mensual)
// - Estado de cuenta (cuenta corriente)
import { cargarJsPdf, cargarLogo, rgb, sellar } from '../../core/pdf.js?v=9615797d';
import { nombreEmpresa } from '../../core/empresas.js?v=9615797d';
import { hoyISO } from '../../core/ui/formato.js?v=9615797d';
import { cargarConfig } from '../cotizaciones/datos.js?v=9615797d';
import { numeroTexto, verPatente, nombreMesLargo, nombreMedio, totalCotizacion, totalesCierre } from './datos.js?v=9615797d';
import { resumenTareas } from '../taller/tareas-avance.js?v=9615797d';

const M = 15;
const TEXTO = [28, 35, 48];
const GRIS = [91, 101, 118];
const LINEA = [221, 225, 231];
const SUAVE = [247, 248, 250];
const pesos = (n) => `${n < 0 ? '-' : ''}$${Math.abs(Math.round(n)).toLocaleString('es-CL')}`;
const fecha = (iso) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '');

// Encabezado, caja del cliente y pie comunes
async function base(ctx, { etiqueta, numero, lineas, cliente, filasCaja }) {
  const [jsPDF, cfg] = await Promise.all([cargarJsPdf(), cargarConfig(ctx)]);
  const e = ctx.empresa;
  const color = rgb(e.color);
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const logo = await cargarLogo(ctx.api, e.logo_url);
  if (logo) {
    const k = Math.min(55 / logo.ancho, 22 / logo.alto);
    doc.addImage(logo.dataUrl, logo.formato, M, 12, logo.ancho * k, logo.alto * k);
  } else {
    doc.setFont('helvetica', 'bold').setFontSize(18).setTextColor(...color).text(nombreEmpresa(e), M, 24);
  }
  doc.setFillColor(...SUAVE).setDrawColor(...LINEA).roundedRect(W - M - 62, 10, 62, 28, 2, 2, 'FD');
  doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(...GRIS).text(etiqueta, W - M - 31, 16, { align: 'center' });
  doc.setFont('helvetica', 'bold').setFontSize(numero.length > 8 ? 12 : 17).setTextColor(...color).text(numero, W - M - 31, 24, { align: 'center' });
  doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(...TEXTO);
  lineas.forEach((t, i) => doc.text(t, W - M - 31, 30 + i * 5, { align: 'center' }));
  doc.setDrawColor(...color).setLineWidth(0.8).line(M, 42, W - M, 42);
  // Caja del cliente
  const alto = 10 + Math.ceil(filasCaja.length / 2) * 5.5;
  doc.setDrawColor(...LINEA).setLineWidth(0.3).roundedRect(M, 47, W - 2 * M, alto, 2, 2, 'S');
  doc.setFont('helvetica', 'bold').setFontSize(8).setTextColor(...color).text('CLIENTE', M + 4, 52.5);
  filasCaja.forEach(([k, v], i) => {
    const x = M + 4 + (i % 2) * ((W - 2 * M) / 2), y = 58.5 + Math.floor(i / 2) * 5.5;
    doc.setFont('helvetica', 'normal').setFontSize(7.5).setTextColor(...GRIS).text(k, x, y);
    doc.setFont('helvetica', 'bold').setFontSize(8.5).setTextColor(...TEXTO).text(doc.splitTextToSize(String(v || '—'), (W - 2 * M) / 2 - 32)[0], x + 26, y);
  });
  return { doc, cfg, color, W, H: doc.internal.pageSize.getHeight(), y: 47 + alto + 6, e, cliente };
}

// Información de pago, totales, firma, nota y pie
function cierrePdf(p, filasTotales, totalTexto, nota) {
  const { doc, cfg, color, W, H, e } = p;
  let y = doc.lastAutoTable.finalY + 8;
  if (y > H - 85) { doc.addPage(); y = 20; }
  const pago = cfg.pago ?? [];
  if (pago.length) {
    doc.setFont('helvetica', 'bold').setFontSize(8.5).setTextColor(...color).text('INFORMACIÓN DE PAGO', M, y + 4);
    doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(...TEXTO);
    pago.forEach((x, i) => doc.text(x, M, y + 9.5 + i * 4.6));
  }
  const xT = W - M - 75;
  doc.setFillColor(...SUAVE).setDrawColor(...LINEA).roundedRect(xT, y, 75, 8 + filasTotales.length * 5.5 + 9, 2, 2, 'FD');
  filasTotales.forEach(([k, v], i) => {
    doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(...TEXTO).text(k, xT + 4, y + 6.5 + i * 5.5);
    doc.text(v, xT + 71, y + 6.5 + i * 5.5, { align: 'right' });
  });
  const yTot = y + 8.5 + filasTotales.length * 5.5;
  doc.setFillColor(...color).rect(xT, yTot - 4.6, 75, 7.6, 'F');
  doc.setFont('helvetica', 'bold').setFontSize(10.5).setTextColor(255, 255, 255).text(totalTexto[0], xT + 4, yTot + 0.5).text(totalTexto[1], xT + 71, yTot + 0.5, { align: 'right' });
  y = Math.max(y + 10 + pago.length * 4.6, yTot + 10);
  doc.setDrawColor(...TEXTO).setLineWidth(0.3).line(W / 2 - 35, y + 16, W / 2 + 35, y + 16);
  doc.setFont('helvetica', 'bold').setFontSize(9).setTextColor(...TEXTO).text(nombreEmpresa(e), W / 2, y + 20.5, { align: 'center' });
  if (cfg.firma) doc.setFont('helvetica', 'normal').setFontSize(8.5).text(cfg.firma, W / 2, y + 25, { align: 'center' });
  if (nota) doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(...GRIS).text(doc.splitTextToSize(nota, W - 2 * M), M, y + 33);
  const pie = (cfg.contactos ?? []).join('   ·   ');
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    doc.setDrawColor(...color).setLineWidth(0.5).line(M, H - 14, W - M, H - 14);
    doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(...GRIS);
    if (pie) doc.text(pie, W / 2, H - 9.5, { align: 'center' });
    if (n > 1) doc.text(`Página ${i} de ${n}`, W - M, H - 9.5, { align: 'right' });
  }
}

const estilosTabla = (color) => ({
  margin: { left: M, right: M, bottom: 24 }, theme: 'grid',
  styles: { font: 'helvetica', fontSize: 8.6, cellPadding: 1.8, textColor: TEXTO, lineColor: LINEA, lineWidth: 0.2 },
  headStyles: { fillColor: color, textColor: 255, fontStyle: 'bold' },
});

// ---- Resumen del período (cierre mensual)
export async function pdfCierre(ctx, c, lineas, cliente, nota) {
  const vivas = lineas.filter((l) => !l.excluida).sort((a, b) => a.orden - b.orden);
  const t = totalesCierre(c, lineas);
  const p = await base(ctx, {
    etiqueta: c.numero ? 'CIERRE' : 'BORRADOR', numero: c.numero ? nombreMesLargo(c.mes).toUpperCase() : 'SIN EMITIR',
    lineas: [`Período: ${nombreMesLargo(c.mes)}`, `Fecha: ${fecha(c.emitido_at ? c.emitido_at.slice(0, 10) : hoyISO())}`],
    cliente,
    filasCaja: [['Empresa', cliente?.razon_social], ['RUT', cliente?.rut], ['Período', nombreMesLargo(c.mes)], ['Líneas', String(vivas.length)],
      ...(c.oc_numero ? [['Orden de compra', c.oc_numero]] : []), ...(c.factura_numero ? [['Factura', c.factura_numero]] : [])],
  });
  p.doc.autoTable({
    startY: p.y,
    head: [['#', 'Vehículo o servicio', 'Patente', 'Detalle', 'Valor neto']],
    body: vivas.map((l, i) => [String(i + 1), l.descripcion || '—', verPatente(l.patente) || '—', [l.detalle, l.notas].filter(Boolean).join(' · '), pesos(l.monto)]),
    ...estilosTabla(p.color),
    columnStyles: { 0: { cellWidth: 9, halign: 'center' }, 1: { cellWidth: 42 }, 2: { cellWidth: 22 }, 4: { cellWidth: 28, halign: 'right' } },
  });
  const filas = c.afecto_iva ? [['Neto', pesos(t.neto)], ['IVA 19 %', pesos(t.iva)]] : [['Neto', pesos(t.neto)]];
  cierrePdf(p, filas, ['TOTAL A PAGAR', pesos(t.total)], nota || 'Cierre mensual de servicios. Los valores corresponden a los servicios realizados en el período indicado.');
  return sellar(p.doc, { autor: p.e.razon_social, titulo: `Cierre ${nombreMesLargo(c.mes)}` });
}

// ---- Estado de cuenta (cuenta corriente)
export async function pdfCuenta(ctx, k, items, abonos, t, cliente, ordenes = new Map(), ESTADO_ORDEN = {}) {
  // Avance de las órdenes de cada cotización (2026-12-09): columna en la tabla y detalle por vehículo al final
  const filasAvance = items.map((i) => {
    const c = i.cot_cotizaciones; const grupos = c?.cot_grupos ?? [];
    return { c, vehiculo: grupos.map((g) => [g.titulo, verPatente(g.patente)].filter(Boolean).join(' ')).join(', ') || 'sin detalle',
      ords: grupos.map((g) => g.orden_id && ordenes.get(g.orden_id)).filter(Boolean).map((o) => ({ o, r: resumenTareas(o) })) };
  });
  const textoAv = (f) => (f.ords.length ? f.ords.map(({ o, r }) => `OT N° ${o.numero} · ${ESTADO_ORDEN[o.estado] ?? o.estado}${r.total ? `\n${r.listas.length} de ${r.total} listos (${Math.round((r.listas.length / r.total) * 100)}%)` : ''}`).join('\n') : 'Sin orden');
  const p = await base(ctx, {
    etiqueta: 'ESTADO DE CUENTA', numero: fecha(hoyISO()), lineas: [k.nombre.slice(0, 34)], cliente,
    filasCaja: [['Empresa', cliente?.razon_social], ['RUT', cliente?.rut], ['Cuenta', k.nombre], ['Cotizaciones', String(items.length)],
      ...(k.oc_numero ? [['Orden de compra', k.oc_numero]] : []), ...(k.factura_numero ? [['Factura', k.factura_numero]] : [])],
  });
  p.doc.autoTable({
    startY: p.y,
    head: [['Cotización', 'Fecha', 'Vehículos o trabajo', 'Avance', 'Total', 'Abonado', 'Saldo']],
    body: items.map((i, n) => {
      const c = i.cot_cotizaciones, x = t.porCot.get(i.cotizacion_id);
      const det = (c.cot_grupos ?? []).map((g) => [g.titulo, verPatente(g.patente)].filter(Boolean).join(' ')).join(', ');
      return [`N° ${numeroTexto(c.numero)}`, fecha(c.fecha), det || '—', textoAv(filasAvance[n]), pesos(x.total), pesos(x.abonado), pesos(x.saldo)];
    }),
    ...estilosTabla(p.color),
    columnStyles: { 0: { cellWidth: 22 }, 1: { cellWidth: 19 }, 3: { cellWidth: 36 }, 4: { cellWidth: 23, halign: 'right' }, 5: { cellWidth: 23, halign: 'right' }, 6: { cellWidth: 23, halign: 'right' } },
    didParseCell: (d) => { if (d.section === 'head' && d.column.index >= 4) d.cell.styles.halign = 'right'; },
  });
  // Abonos: una fila por abono (fecha, glosa y monto) y su suma
  const vivos = abonos.filter((a) => !a.deleted_at).sort((a, b) => (a.fecha ?? '9999').localeCompare(b.fecha ?? '9999') || (a.created_at ?? '').localeCompare(b.created_at ?? ''));
  const sumaAbonos = vivos.reduce((s, a) => s + Number(a.monto || 0), 0);
  let yAb = p.doc.lastAutoTable.finalY + 8;
  if (yAb > p.H - 50) { p.doc.addPage(); yAb = 20; }
  p.doc.setFont('helvetica', 'bold').setFontSize(9).setTextColor(...p.color).text('ABONOS', M, yAb);
  p.doc.autoTable({
    startY: yAb + 2,
    head: [['Fecha', 'Detalle', 'Monto']],
    body: vivos.length ? vivos.map((a) => [a.fecha ? fecha(a.fecha) : 'Sin fecha', glosaAbono(a, items), pesos(a.monto)])
      : [[{ content: 'Sin abonos registrados.', colSpan: 3, styles: { textColor: GRIS, fontStyle: 'italic' } }]],
    foot: [[{ content: `Total abonos${vivos.length ? ` (${vivos.length})` : ''}`, colSpan: 2 }, pesos(sumaAbonos)]],
    showFoot: 'lastPage',
    ...estilosTabla(p.color),
    footStyles: { fillColor: SUAVE, textColor: TEXTO, fontStyle: 'bold' },
    columnStyles: { 0: { cellWidth: 22 }, 2: { cellWidth: 30, halign: 'right' } },
    didParseCell: (d) => { if (d.section !== 'body' && d.column.index === 2) d.cell.styles.halign = 'right'; },
  });
  tablasAvance(p, filasAvance, ESTADO_ORDEN);
  cierrePdf(p, [['Total aprobado', pesos(t.total)], ['Abonado', `- ${pesos(t.abonado)}`]], t.saldo < 0 ? ['SALDO A FAVOR', pesos(-t.saldo)] : ['SALDO A PAGAR', pesos(t.saldo)],
    'Estado de cuenta de los trabajos aprobados. Los montos incluyen IVA cuando la cotización lo indica.');
  return sellar(p.doc, { autor: p.e.razon_social, titulo: `Estado de cuenta ${k.nombre}` });
}

// Título en el color de la empresa sobre una tabla (salta de página si queda poco espacio); devuelve el startY
function tituloTabla(p, t) {
  let y = p.doc.lastAutoTable.finalY + 8;
  if (y > p.H - 45) { p.doc.addPage(); y = 20; }
  p.doc.setFont('helvetica', 'bold').setFontSize(9).setTextColor(...p.color).text(t, M, y);
  return y + 2;
}
// Avance de cada vehículo con orden: una tabla por orden con sus trabajos por sección (Listo en verde, Pendiente en naranjo).
// filas: [{ c (cotización), vehiculo, ords: [{ o, r = resumenTareas(o) }] }]
function tablasAvance(p, filas, ESTADO_ORDEN) {
  const { doc, color } = p;
  const titulo = (t) => tituloTabla(p, t);
  for (const f of filas) for (const { o, r } of f.ords) {
    if (!r.total) continue;
    doc.autoTable({
      startY: titulo(`AVANCE · N° ${numeroTexto(f.c?.numero)} · ${f.vehiculo} · OT N° ${o.numero} (${ESTADO_ORDEN[o.estado] ?? o.estado}) · ${r.listas.length} de ${r.total} listos`.toUpperCase().slice(0, 110)),
      head: [['#', 'Trabajo', 'Estado']],
      body: r.secciones.flatMap((sec) => [
        ...(sec.titulo ? [[{ content: `${sec.titulo}   (${sec.items.filter((x) => x.ok).length} de ${sec.items.length} listos)`, colSpan: 3, styles: { fillColor: SUAVE, textColor: color, fontStyle: 'bold' } }]] : []),
        ...sec.items.map((x, n) => [String(n + 1), x.t, x.ok ? 'Listo' : 'Pendiente'])]),
      ...estilosTabla(color),
      columnStyles: { 0: { cellWidth: 9, halign: 'center' }, 2: { cellWidth: 24, halign: 'center' } },
      didParseCell: (d) => {
        if (d.section === 'body' && d.column.index === 2) {
          const ok = d.cell.raw === 'Listo';
          d.cell.styles.textColor = ok ? [22, 128, 61] : [180, 83, 9];
          d.cell.styles.fillColor = ok ? [236, 253, 243] : [255, 247, 237];
          d.cell.styles.fontStyle = 'bold';
        }
      },
    });
  }
}

// ---- Resumen de la cuenta (2026-12-09): cotizaciones elegidas con total, abonado, saldo y avance; abonos; y por cada
// vehículo con orden, la tabla de trabajos (pendientes primero) con su estado.
export async function pdfResumen(ctx, k, filas, abonos, s, ESTADO_ORDEN) {
  const p = await base(ctx, {
    etiqueta: 'RESUMEN', numero: fecha(hoy()), lineas: [k.nombre.slice(0, 34)], cliente: k.terceros,
    filasCaja: [['Empresa', k.terceros?.razon_social], ['RUT', k.terceros?.rut], ['Cuenta', k.nombre], ['Cotizaciones', String(filas.length)]],
  });
  const { doc, color } = p;
  const avance = (f) => (f.ords.length ? f.ords.map(({ o, r }) => `OT N° ${o.numero} · ${ESTADO_ORDEN[o.estado] ?? o.estado}${r.total ? `\n${r.listas.length} de ${r.total} listos (${Math.round((r.listas.length / r.total) * 100)}%)` : ''}`).join('\n') : 'Sin orden');
  doc.autoTable({
    startY: p.y,
    head: [['Cotización', 'Vehículo', 'Avance', 'Total', 'Abonado', 'Saldo']],
    body: filas.map((f) => [`N° ${numeroTexto(f.c?.numero)}`, f.vehiculo, avance(f), pesos(f.x.total), pesos(f.x.abonado), pesos(f.x.saldo)]),
    foot: [[{ content: 'Total', colSpan: 3 }, pesos(s.total), pesos(s.abonado), pesos(s.saldo)]],
    showFoot: 'lastPage',
    ...estilosTabla(color),
    footStyles: { fillColor: SUAVE, textColor: TEXTO, fontStyle: 'bold' },
    columnStyles: { 0: { cellWidth: 22 }, 2: { cellWidth: 42 }, 3: { cellWidth: 24, halign: 'right' }, 4: { cellWidth: 24, halign: 'right' }, 5: { cellWidth: 24, halign: 'right' } },
    didParseCell: (d) => { if (d.section !== 'body' && d.column.index >= 3) d.cell.styles.halign = 'right'; },
  });
  doc.autoTable({
    startY: tituloTabla(p, 'ABONOS'),
    head: [['Fecha', 'Cotización', 'Detalle', 'Monto']],
    body: abonos.length ? abonos.map((a) => [a.fecha ? fecha(a.fecha) : 'Sin fecha', a.cotizacion_id ? `N° ${numeroTexto(filas.find((f) => f.i.cotizacion_id === a.cotizacion_id)?.c?.numero)}` : 'General',
      [nombreMedio[a.medio] ?? a.medio, a.referencia, a.nota].filter(Boolean).join(' · '), pesos(a.monto)])
      : [[{ content: 'Sin abonos registrados.', colSpan: 4, styles: { textColor: GRIS, fontStyle: 'italic' } }]],
    foot: [[{ content: `Total abonos${abonos.length ? ` (${abonos.length})` : ''}`, colSpan: 3 }, pesos(abonos.reduce((t, a) => t + Number(a.monto || 0), 0))]],
    showFoot: 'lastPage',
    ...estilosTabla(color),
    footStyles: { fillColor: SUAVE, textColor: TEXTO, fontStyle: 'bold' },
    columnStyles: { 0: { cellWidth: 22 }, 1: { cellWidth: 24 }, 3: { cellWidth: 30, halign: 'right' } },
    didParseCell: (d) => { if (d.section !== 'body' && d.column.index === 3) d.cell.styles.halign = 'right'; },
  });
  tablasAvance(p, filas, ESTADO_ORDEN);
  cierrePdf(p, [['Total aprobado', pesos(s.total)], ['Abonado', `- ${pesos(s.abonado)}`]], s.saldo < 0 ? ['SALDO A FAVOR', pesos(-s.saldo)] : ['SALDO A PAGAR', pesos(s.saldo)],
    'Resumen de abonos, saldo y avance de los trabajos según lo marcado en cada orden de trabajo.');
  return sellar(doc, { autor: p.e.razon_social, titulo: `Resumen ${k.nombre}` });
}

// Glosa de un abono: medio, N° de transferencia o comprobante, cotización a la que va y nota
export function glosaAbono(a, items = []) {
  const medio = nombreMedio[a.medio] ?? a.medio ?? '';
  const ref = (a.referencia ?? '').trim();
  const c = a.cotizacion_id ? items.find((i) => i.cotizacion_id === a.cotizacion_id)?.cot_cotizaciones : null;
  return [
    [medio, ref ? `N° ${ref.replace(/^n[°º.]?\s*/i, '')}` : ''].filter(Boolean).join(' '),
    c ? `Cotización N° ${numeroTexto(c.numero)}` : 'Abono general',
    (a.nota ?? '').trim(),
  ].filter(Boolean).join(' · ');
}

// Cotización: total para mostrar
export { totalCotizacion };
