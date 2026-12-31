// Factura electrónica con el diseño de la empresa (2026-12-31, pedido de Enzo): logo y color, el detalle agrupado por
// vehículo como la cotización y los abonos recibidos con el saldo por pagar. Es una representación impresa del mismo
// documento del SII: los datos, los montos y el timbre salen de su XML. El PDF original de OpenFactura sigue guardado.
// Los abonos van debajo del total, solo como información: no cambian el neto, el IVA ni el total de la factura.
import { cargarJsPdf, cargarLogo, rgb, sellar } from '../../core/pdf.js?v=d450de3c';
import { nombreEmpresa } from '../../core/empresas.js?v=d450de3c';
import { urlFirmada } from '../../core/adjuntos.js?v=d450de3c';
import { cargarConfig, verPatente } from './datos.js?v=d450de3c';
import { sumaAbonos } from './abonos-recibidos.js?v=d450de3c';

const BWIP = 'https://cdn.jsdelivr.net/npm/bwip-js@4.5.1/dist/bwip-js.mjs';
const M = 15;
const TEXTO = [28, 35, 48];
const GRIS = [91, 101, 118];
const LINEA = [221, 225, 231];
const SUAVE = [247, 248, 250];
const ROJO = [208, 2, 27];
const pesos = (n) => `$${Math.round(n).toLocaleString('es-CL')}`;
const fecha = (iso) => (iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '');
const verRut = (r) => { const [c, dv] = String(r ?? '').replace(/\./g, '').split('-'); return /^\d+$/.test(c) ? `${Number(c).toLocaleString('es-CL')}-${(dv ?? '').toUpperCase()}` : (r ?? ''); };
const TITULOS = { 33: 'FACTURA ELECTRÓNICA', 34: 'FACTURA NO AFECTA O EXENTA ELECTRÓNICA' };
const REFERENCIAS = { 801: 'Orden de compra', 802: 'Nota de pedido', 803: 'Contrato', HES: 'HES' };

// Quita la patente que cada ítem lleva en el SII (al inicio o al final): en el PDF ya está en el título del vehículo
const sinPatente = (nombre, p) => nombre.replace(new RegExp(`^${p}\\s*·\\s*`), '').replace(new RegExp(`[\\s·]+${p}$`), '').trim() || nombre;

// Lee el XML del SII (Latin-1). cot = cotización ligada, para poner el vehículo junto a su patente
export function leerXmlFactura(bytes, { cot = null } = {}) {
  const texto = new TextDecoder('iso-8859-1').decode(bytes);
  const xml = new DOMParser().parseFromString(texto.replace(/^<\?xml[^>]*\?>/, ''), 'text/xml');
  const doc = xml.getElementsByTagName('Documento')[0];
  if (!doc) throw new Error('El XML del SII no se pudo leer.');
  const t = (nodo, k) => nodo?.getElementsByTagName(k)[0]?.textContent?.trim() || null;
  const n = (nodo, k) => Number(t(nodo, k)) || 0;
  const parte = (k) => doc.getElementsByTagName(k)[0];
  const hijos = (k) => [...doc.children].filter((x) => x.localName === k);
  const [id, em, re, tot] = ['IdDoc', 'Emisor', 'Receptor', 'Totales'].map(parte);
  const titulos = new Map((cot?.cot_grupos ?? []).filter((g) => g.patente).map((g) => [verPatente(g.patente), g.titulo]));
  const lineas = hijos('Detalle').map((d) => {
    const nombre = t(d, 'NmbItem') ?? '';
    const grupo = nombre.match(/^([A-Z0-9]{2,4}-[A-Z0-9]{2,3}) · /)?.[1] ?? null;
    return { nombre, grupo, grupoTitulo: grupo ? [grupo, titulos.get(grupo)].filter(Boolean).join(' · ') : null, desc: grupo ? sinPatente(nombre, grupo) : nombre,
      cant: n(d, 'QtyItem') || 1, precio: n(d, 'PrcItem') || n(d, 'MontoItem'), monto: n(d, 'MontoItem') };
  });
  const ted = texto.match(/<TED[\s\S]*?<\/TED>/)?.[0].replace(/>\s+</g, '><') ?? null;   // como se firma: sin espacios entre etiquetas
  const neto = n(tot, 'MntNeto'); const exento = n(tot, 'MntExe');
  return {
    tipo: n(id, 'TipoDTE'), folio: n(id, 'Folio'), fecha: t(id, 'FchEmis'), vence: t(id, 'FchVenc'), forma: n(id, 'FmaPago'),
    emisor: { rut: t(em, 'RUTEmisor'), razon: t(em, 'RznSoc'), giro: t(em, 'GiroEmis'), direccion: t(em, 'DirOrigen'), comuna: t(em, 'CmnaOrigen') },
    receptor: { rut: t(re, 'RUTRecep'), razon: t(re, 'RznSocRecep'), giro: t(re, 'GiroRecep'), direccion: t(re, 'DirRecep'), comuna: t(re, 'CmnaRecep') },
    lineas, suma: lineas.reduce((s, l) => s + l.monto, 0), neto, exento, iva: n(tot, 'IVA'), total: n(tot, 'MntTotal'),
    referencias: hijos('Referencia').map((r) => ({ tipo: t(r, 'TpoDocRef'), folio: t(r, 'FolioRef'), fecha: t(r, 'FchRef') })),
    resolucion: { numero: t(xml, 'NroResol'), anio: (t(xml, 'FchResol') ?? '').slice(0, 4) }, ted,
  };
}

async function timbre(ted) {
  const { toCanvas } = await import(BWIP);
  const lienzo = document.createElement('canvas');
  // Norma del SII: PDF417 con corrección de errores 5 y los bytes del TED tal cual
  toCanvas(lienzo, { bcid: 'pdf417', text: ted, binarytext: true, eclevel: 5, columns: 16, rowmult: 3, scale: 3 });
  return { dataUrl: lienzo.toDataURL('image/png'), ancho: lienzo.width, alto: lienzo.height };
}

// d = lo que entrega leerXmlFactura, o lo mismo armado en el formulario con borrador: true (sin folio ni timbre)
export async function pdfFactura(ctx, d, { abonos = [], borrador = false } = {}) {
  const e = ctx.empresa;
  const [jsPDF, cfg, logo, sello] = await Promise.all([cargarJsPdf(), cargarConfig(ctx), cargarLogo(ctx.api, e.logo_url), d.ted ? timbre(d.ted) : null]);
  const color = rgb(e.color);
  const mezcla = (k) => color.map((x) => Math.round(x + (255 - x) * k));
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const letra = (peso, tam, tinta) => doc.setFont('helvetica', peso).setFontSize(tam).setTextColor(...tinta);

  // ---- Emisor
  let y = 12;
  if (logo) {
    const k = Math.min(48 / logo.ancho, 19 / logo.alto);
    doc.addImage(logo.dataUrl, logo.formato, M, y, logo.ancho * k, logo.alto * k);
    y += logo.alto * k + 5;
  } else { letra('bold', 17, color).text(nombreEmpresa(e), M, 21); y = 28; }
  letra('bold', 9, TEXTO).text(d.emisor.razon ?? e.razon_social ?? '', M, y); y += 4;
  letra('normal', 7.8, GRIS);
  for (const t of [...doc.splitTextToSize(d.emisor.giro ?? '', 104).slice(0, 2), [d.emisor.direccion, d.emisor.comuna].filter(Boolean).join(', ')].filter(Boolean)) { doc.text(t, M, y); y += 3.7; }

  // ---- Recuadro del SII (rojo, como pide la norma)
  const xr = W - M - 72;
  doc.setDrawColor(...ROJO).setLineWidth(0.7).rect(xr, 11, 72, 27);
  letra('bold', 11, ROJO).text(`R.U.T.: ${verRut(d.emisor.rut)}`, xr + 36, 18, { align: 'center' });
  doc.setFontSize(d.tipo === 34 ? 8.5 : 11).text(TITULOS[d.tipo], xr + 36, 25.5, { align: 'center' });
  doc.setFontSize(12).text(borrador ? 'N° BORRADOR' : `N° ${d.folio}`, xr + 36, 33.5, { align: 'center' });
  letra('bold', 8.5, ROJO);
  if (d.emisor.comuna) doc.text(`S.I.I. - ${d.emisor.comuna.toUpperCase()}`, xr + 36, 42.5, { align: 'center' });
  y = Math.max(y, 45) + 1;
  doc.setDrawColor(...color).setLineWidth(0.8).line(M, y, W - M, y);
  y += 5;

  // ---- Cliente y condiciones
  const oc = d.referencias?.length ? d.referencias : [];
  const anchoC = 112; const anchoD = W - 2 * M - anchoC - 6;
  const caja = (x, ancho, tituloCaja, filas, etiqueta) => {
    letra('bold', 8, color).text(tituloCaja.toUpperCase(), x + 4, y + 5.5);
    let yy = y + 11;
    for (const [k, v] of filas) {
      letra('normal', 7.5, GRIS).text(k, x + 4, yy);
      letra('bold', 8.3, TEXTO);
      const ls = doc.splitTextToSize(String(v || '—'), ancho - etiqueta - 7).slice(0, 2);
      doc.text(ls, x + etiqueta + 3, yy);
      yy += 5 + (ls.length - 1) * 3.6;
    }
    return yy;
  };
  const y1 = caja(M, anchoC, 'Cliente', [['Razón social', d.receptor.razon], ['RUT', verRut(d.receptor.rut)], ['Giro', d.receptor.giro], ['Dirección', [d.receptor.direccion, d.receptor.comuna].filter(Boolean).join(', ')]], 20);
  const y2 = caja(M + anchoC + 6, anchoD, 'Documento', [['Emisión', fecha(d.fecha)], ['Forma de pago', d.forma === 1 ? 'Contado' : 'Crédito'], ...(d.vence ? [['Vencimiento', fecha(d.vence)]] : []),
    ...oc.slice(0, 2).map((r) => [REFERENCIAS[r.tipo] ?? `Ref. ${r.tipo}`, `${r.folio}`])], 24);
  const finCajas = Math.max(y1, y2) - 1;
  doc.setDrawColor(...LINEA).setLineWidth(0.3).roundedRect(M, y, anchoC, finCajas - y, 2, 2, 'S').roundedRect(M + anchoC + 6, y, anchoD, finCajas - y, 2, 2, 'S');
  y = finCajas + 6;

  // ---- Detalle por vehículo, con su subtotal al lado (los ítems de un mismo vehículo van juntos)
  const sangria = { cellPadding: { top: 1.7, bottom: 1.7, left: 6, right: 2 } };
  const hayGrupos = d.lineas.some((l) => l.grupo);
  const grupos = new Map();
  for (const l of d.lineas) { const k = l.grupo ?? ''; if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(l); }
  const body = [];
  let i = 0;
  for (const [k, ls] of grupos) {
    i += 1;
    // El subtotal va en la fila del vehículo: nunca queda solo en la página siguiente
    const titulo = { fillColor: mezcla(0.88), fontStyle: 'bold' };
    if (hayGrupos) body.push([{ content: `${i}. ${k ? ls[0].grupoTitulo ?? k : 'Otros'}`, colSpan: 3, styles: titulo }, { content: pesos(ls.reduce((s, l) => s + l.monto, 0)), styles: titulo }]);
    for (const l of ls) body.push([hayGrupos ? { content: l.desc ?? l.nombre, styles: sangria } : l.desc ?? l.nombre, Number(l.cant ?? 1).toLocaleString('es-CL'), pesos(l.precio ?? l.monto), pesos(l.monto)]);
  }
  doc.autoTable({
    startY: y, head: [['Descripción', { content: 'Cant.', styles: { halign: 'center' } }, { content: 'Precio neto', styles: { halign: 'right' } }, { content: 'Valor neto', styles: { halign: 'right' } }]], body,
    margin: { left: M, right: M, top: 15, bottom: 24 }, theme: 'grid', rowPageBreak: 'avoid',
    styles: { font: 'helvetica', fontSize: 8.6, cellPadding: 1.7, textColor: TEXTO, lineColor: LINEA, lineWidth: 0.2 },
    headStyles: { fillColor: color, textColor: 255, fontStyle: 'bold' },
    columnStyles: { 1: { cellWidth: 16, halign: 'center' }, 2: { cellWidth: 30, halign: 'right' }, 3: { cellWidth: 32, halign: 'right' } },
  });
  y = doc.lastAutoTable.finalY + 7;

  // ---- Totales del documento y, aparte, los abonos con el saldo
  const abonado = sumaAbonos(abonos);
  const base = d.neto + (d.exento ?? 0);
  const filas = [...(d.suma > base ? [['Subtotal', pesos(d.suma)], ['Descuento', `- ${pesos(d.suma - base)}`]] : []),
    ...(d.neto ? [['Monto neto', pesos(d.neto)]] : []), ...(d.exento ? [['Monto exento', pesos(d.exento)]] : []), ...(d.tipo === 33 ? [['IVA 19 %', pesos(d.iva)]] : [])];
  const altoTot = 5 + filas.length * 5.3 + 8;
  const altoAbo = abonado ? 9 + abonos.length * 4.8 + 9 : 0;
  const pago = cfg.pago ?? [];
  const altoSello = 46;
  const altoIzq = altoSello + (pago.length ? 8 + pago.length * 4.3 : 0);
  if (y + Math.max(altoTot + (altoAbo ? altoAbo + 5 : 0), altoIzq) > H - 20) { doc.addPage(); y = 18; }
  const xT = W - M - 82; const aT = 82;
  doc.setFillColor(...SUAVE).setDrawColor(...LINEA).setLineWidth(0.3).roundedRect(xT, y, aT, altoTot, 2, 2, 'FD');
  filas.forEach(([k, v], j) => { letra('normal', 9, TEXTO).text(k, xT + 4, y + 6.3 + j * 5.3); doc.text(v, xT + aT - 4, y + 6.3 + j * 5.3, { align: 'right' }); });
  doc.setFillColor(...color).rect(xT, y + altoTot - 8, aT, 8, 'F');
  letra('bold', 10.5, [255, 255, 255]).text('TOTAL FACTURA', xT + 4, y + altoTot - 2.6).text(pesos(d.total), xT + aT - 4, y + altoTot - 2.6, { align: 'right' });
  if (abonado) {
    const ya = y + altoTot + 5;
    doc.setDrawColor(...LINEA).roundedRect(xT, ya, aT, altoAbo, 2, 2, 'S');
    letra('bold', 8, color).text('ABONOS RECIBIDOS', xT + 4, ya + 5.5);
    abonos.forEach((a, j) => { letra('normal', 8.6, TEXTO).text(fecha(a.fecha), xT + 4, ya + 10.5 + j * 4.8); doc.text(`- ${pesos(a.monto)}`, xT + aT - 4, ya + 10.5 + j * 4.8, { align: 'right' }); });
    const ys = ya + altoAbo - 3.4;
    doc.setDrawColor(...LINEA).line(xT + 4, ys - 5.2, xT + aT - 4, ys - 5.2);
    letra('bold', 10, TEXTO).text(d.total >= abonado ? 'Saldo por pagar' : 'Saldo a favor', xT + 4, ys).text(pesos(Math.abs(d.total - abonado)), xT + aT - 4, ys, { align: 'right' });
  }

  // ---- Timbre e información de pago
  let yi = y;
  if (sello) {
    const k = Math.min(80 / sello.ancho, 34 / sello.alto);
    const an = sello.ancho * k; const al = sello.alto * k;
    doc.addImage(sello.dataUrl, 'PNG', M, yi, an, al, undefined, 'FAST');
    yi += al + 3.6;
    letra('bold', 7.5, TEXTO).text('Timbre Electrónico SII', M + an / 2, yi, { align: 'center' });
    letra('normal', 7.2, GRIS).text(`Res. ${d.resolucion?.numero ?? ''} de ${d.resolucion?.anio ?? ''} · Verifique documento: www.sii.cl`, M + an / 2, yi + 3.5, { align: 'center' });
    yi += 11;
  } else {
    doc.setLineDashPattern([1, 1], 0).setDrawColor(...GRIS).setLineWidth(0.2).rect(M, yi, 78, 26).setLineDashPattern([], 0);
    letra('normal', 8, GRIS).text(['Timbre electrónico del SII:', 'se genera al emitir la factura'], M + 39, yi + 12, { align: 'center' });
    yi += 34;
  }
  if (pago.length) {
    letra('bold', 8, color).text('INFORMACIÓN DE PAGO', M, yi);
    letra('normal', 8.2, TEXTO); pago.forEach((p, j) => doc.text(p, M, yi + 4.8 + j * 4.3));
  }

  // ---- Pie y marca de borrador
  const pie = (cfg.contactos ?? []).join('   ·   ');
  const n = doc.getNumberOfPages();
  for (let p = 1; p <= n; p++) {
    doc.setPage(p);
    if (borrador) {
      doc.saveGraphicsState(); doc.setGState(new doc.GState({ opacity: 0.13 }));
      letra('bold', 88, color).text('BORRADOR', W / 2 + 12, H / 2 + 30, { align: 'center', angle: 35 });
      doc.restoreGraphicsState();
    }
    doc.setDrawColor(...color).setLineWidth(0.5).line(M, H - 14, W - M, H - 14);
    letra('normal', 8, GRIS).text(borrador ? 'Borrador sin validez tributaria: el folio y el timbre los da el SII al emitir.' : pie, W / 2, H - 9.5, { align: 'center' });
    if (n > 1) doc.text(`Página ${p} de ${n}`, W - M, H - 9.5, { align: 'right' });
  }
  return sellar(doc, { autor: d.emisor.razon ?? e.razon_social, titulo: borrador ? 'Borrador de factura' : `Factura N° ${d.folio}` });
}

// PDF de una factura emitida, desde su XML guardado. nombre = título del visor y nombre al descargar
export async function facturaEmitida(ctx, { xmlRuta, cot = null, abonos = [], nombre = null }) {
  const r = await fetch(await urlFirmada(ctx.api, xmlRuta, 120));
  if (!r.ok) throw new Error('No se pudo leer el XML de la factura.');
  const d = leerXmlFactura(await r.arrayBuffer(), { cot });
  const doc = await pdfFactura(ctx, d, { abonos: abonos.filter((a) => a.fecha <= d.fecha) });
  if (nombre) doc.setProperties({ title: nombre.replace(/\.pdf$/, '') });
  return doc;
}
