// Emitir factura electrónica (OpenFactura, Núcleo 021 + Cotizaciones 010, 2026-11-10). Mismo formulario que una
// factura registrada a mano, pero sin N°: el folio lo da el SII al emitir. Los datos del cliente se completan con el
// SII (RUT → razón social, giro, dirección y comuna) y el detalle sale de la cotización (una línea por vehículo o
// grupo) o de la orden del taller; se puede corregir: una línea por ítem con el monto neto al final.
// En producción la factura queda registrada en Facturas con el PDF del SII como respaldo y la OC como referencia.
// En pruebas se emite en el ambiente de desarrollo de Haulmer y solo se muestra el PDF de prueba.
// Anular: nota de crédito (anularConNota), que quita la factura de Facturas (la cotización queda libre).
import { el } from '../../core/ui/dom.js?v=369538c';
import { icono } from '../../core/ui/iconos.js?v=369538c';
import { abrirFormulario } from '../../core/ui/modal.js?v=369538c';
import { avisar } from '../../core/ui/aviso.js?v=369538c';
import { hoyISO, sumarDias, dinero } from '../../core/ui/formato.js?v=369538c';
import { llamarDte, nuevaLlave, estadoDte, ofrecerPdf } from '../../core/dte.js?v=369538c';
import { totales, totalLinea, numeroTexto, verPatente, nombreTercero, IVA } from './datos.js?v=369538c';
import { PLAZO_PAGO } from './facturas.js?v=369538c';
import { nombreFactura, conNombre } from './descargar.js?v=369538c';
// El SII no acepta rayas largas, comillas tipográficas ni otros signos fuera de Latin-1 (OpenFactura los cambiaba y avisaba)
const textoSii = (t) => String(t ?? '').replace(/[\u2012-\u2015]/g, '-').replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/\u2026/g, '...')
  .replace(/[^\x20-\x7E\u00A0-\u00FF]/g, '').replace(/\s+/g, ' ').trim();

const detalleCot = (c) => c.cot_grupos.map((g) => [g.titulo, verPatente(g.patente)].filter(Boolean).join(' · ')).join(', ');
const miles = (n) => Math.round(n).toLocaleString('es-CL');

// Líneas de una cotización: una por grupo (vehículo); el descuento adicional se reparte entre ellas
export function lineasCotizacion(c) {
  const t = totales(c, c.cot_grupos, c.cot_lineas);
  const grupos = c.cot_grupos.filter((g) => (t.porGrupo.get(g.id) ?? 0) > 0);
  if (!grupos.length) return [];
  let resto = t.neto;
  return grupos.map((g, i) => {
    const bruto = t.porGrupo.get(g.id);
    const monto = i === grupos.length - 1 ? resto : Math.round(bruto * (t.sub ? t.neto / t.sub : 1));
    resto -= monto;
    const nombre = [g.titulo || `Grupo ${i + 1}`, verPatente(g.patente)].filter(Boolean).join(' · ');
    return { nombre: `${nombre}${c.cot_grupos.length === 1 ? ` (cotización N° ${numeroTexto(c.numero)})` : ''}`.slice(0, 80), monto };
  });
}
// Ítems de la cotización tal cual (pedido de Enzo, 2026-11-12): cantidad, precio unitario y descuento de cada línea; con
// vehículo, cada ítem lleva su patente. El descuento adicional va aparte (descuento global de la factura).
export function itemsCotizacion(c) {
  const clave = (g) => verPatente(g.patente) || g.titulo || g.id;
  const ordenados = [...c.cot_grupos].sort((a, b) => a.orden - b.orden);
  const primero = new Map();
  ordenados.forEach((g, i) => { if (!primero.has(clave(g))) primero.set(clave(g), { i, g }); });
  const grupos = ordenados.map((g, i) => ({ g, i })).sort((a, b) => primero.get(clave(a.g)).i - primero.get(clave(b.g)).i || a.i - b.i).map((x) => x.g);
  const varios = primero.size > 1 || ordenados.some((g) => verPatente(g.patente));   // con un solo vehículo también va su patente (2026-12-07, pedido de Enzo)
  return grupos.flatMap((g) => c.cot_lineas.filter((l) => l.grupo_id === g.id && l.tipo !== 'seccion').sort((a, b) => a.orden - b.orden)
    .map((l) => ({ l, monto: totalLinea(l) })).filter(({ monto }) => monto > 0)
    .map(({ l, monto }) => {
      const grupo = varios ? verPatente(g.patente) || g.titulo || 'Vehículo' : null;
      const desc = (l.descripcion || 'Ítem').replace(/\s+/g, ' ').trim();
      // En el SII cada ítem lleva la patente al inicio (la factura no tiene grupos); en pantalla se agrupan
      return { nombre: `${grupo ? `${grupo} · ` : ''}${desc}`.slice(0, 80), desc, grupo,
        grupoTitulo: varios ? (() => { const p = primero.get(clave(g)).g; return [verPatente(p.patente), p.titulo].filter(Boolean).join(' · ') || 'Vehículo'; })() : null,
        cant: Number(l.cantidad) || 1, precio: Number(l.precio) || 0, monto };
    }));
}
const textoLineas = (ls) => ls.map((l) => `${l.nombre} ${miles(l.monto)}`).join('\n');
// Vista previa de los ítems (no se edita: para escribir otro detalle se elige "Escribir el detalle")
const textoItems = (ls) => ls.map((l) => `${l.nombre}  ·  ${l.cant} × ${miles(l.precio)} = ${miles(l.monto)}`).join('\n');
// "Mantención 10.000 km 120.000" → { nombre: 'Mantención 10.000 km', monto: 120000 }
export function leerLineas(texto) {
  return String(texto ?? '').split('\n').map((s) => s.trim()).filter(Boolean).map((s) => {
    const m = s.match(/^(.*?)[\s:;|=$-]+\$?\s*(\d{1,3}(?:\.\d{3})+|\d+)\s*$/);
    return m ? { nombre: m[1].trim(), monto: Number(m[2].replace(/\./g, '')) } : { nombre: s, monto: NaN };
  });
}

// Borrador (2026-11-17, pedido de Enzo): PDF local con el mismo diseño de la factura de Haulmer y lo mismo que se
// enviará al SII, marcado BORRADOR, sin folio ni timbre. No llama al SII.
async function verBorrador(ctx, v, lineas, descuentoPct, { emisor = null, ocFecha = null } = {}) {
  const { cargarJsPdf, cargarLogo, rgb } = await import('../../core/pdf.js?v=369538c');
  const jsPDF = await cargarJsPdf();
  const e = ctx.empresa;
  const em = { razon: emisor?.razon ?? e.razon_social, rut: emisor?.rut ?? e.rut, giro: emisor?.giro ?? e.giro ?? '',
    direccion: [emisor?.direccion ?? e.direccion, emisor?.comuna].filter(Boolean).join(', '), comuna: emisor?.comuna ?? '' };
  const suma = lineas.reduce((s, l) => s + l.monto, 0);
  const desc = Math.round(suma * descuentoPct / 100);
  const neto = suma - desc;
  const exenta = v.iva === 'no';
  const iva = exenta ? 0 : Math.round(neto * IVA);
  const pesos = (n) => `$ ${miles(n)}`;
  const rutPuntos = (r) => { const [c, dv] = String(r ?? '').split('-'); return c ? `${Number(c).toLocaleString('es-CL')}-${dv ?? ''}` : ''; };
  const ROJO = [226, 0, 26];
  const NEGRO = [20, 20, 20];
  const doc = new jsPDF({ unit: 'mm', format: 'letter' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 10;
  const punteado = (x, y0, w, h) => { doc.setLineDashPattern([0.5, 0.6], 0).setDrawColor(90).setLineWidth(0.2).rect(x, y0, w, h); doc.setLineDashPattern([], 0); };

  // Emisor: logo y datos
  const logo = await cargarLogo(ctx.api, e.logo_url);
  if (logo) { const k = Math.min(42 / logo.ancho, 26 / logo.alto); doc.addImage(logo.dataUrl, logo.formato, M, 9, logo.ancho * k, logo.alto * k); }
  let y = 12;
  doc.setTextColor(...NEGRO).setFont('helvetica', 'bold').setFontSize(9.5);
  doc.text(String(em.razon).toUpperCase(), 58, y); y += 4.6;
  doc.setFontSize(8.5);
  for (const t of doc.splitTextToSize(String(em.giro).toUpperCase(), 90)) { doc.text(t, 58, y); y += 4; }
  if (em.direccion) { doc.text(em.direccion.toUpperCase(), 58, y); y += 4.4; }
  if (e.email) doc.text(e.email, 58, y);

  // Recuadro rojo
  doc.setDrawColor(...ROJO).setLineWidth(0.6).rect(151, 8, 55, 30);
  doc.setTextColor(...ROJO).setFont('helvetica', 'bold').setFontSize(11);
  doc.text(`R.U.T.: ${rutPuntos(em.rut)}`, 178.5, 16, { align: 'center' });
  doc.text(exenta ? 'FACTURA EXENTA' : 'FACTURA ELECTRÓNICA', 178.5, 24.5, { align: 'center' });
  doc.text('N° BORRADOR', 178.5, 33, { align: 'center' });
  if (em.comuna) doc.text(`S.I.I. ${em.comuna.toUpperCase()}`, 178.5, 44, { align: 'center' });
  doc.setDrawColor(200).setLineWidth(0.3).line(M, 48, W - M, 48);

  // Fecha, receptor y condiciones
  const f = new Date(`${v.emision}T12:00:00`);
  const fechaTxt = f.toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).replace(',', '').replace(/ de (\d{4})$/, ' del $1');
  doc.setTextColor(...NEGRO).setFont('helvetica', 'normal').setFontSize(9);
  doc.text(fechaTxt.charAt(0).toUpperCase() + fechaTxt.slice(1), W - M, 53, { align: 'right' });
  const filasR = [['R.U.T.', rutPuntos(v.rut)], ['SEÑOR (ES)', v.razon], ['GIRO', v.giro], ['DIRECCIÓN', [v.direccion, v.comuna].filter(Boolean).join(', ')]];
  punteado(M, 56, 113, 4 + filasR.length * 4.6);
  filasR.forEach(([k, val], i) => {
    const yy = 60.5 + i * 4.6;
    doc.setFont('helvetica', 'bold').text(k, M + 2, yy);
    doc.text(':', M + 25, yy);
    doc.setFont('helvetica', 'normal').text(doc.splitTextToSize(String(val ?? '').toUpperCase(), 84)[0] ?? '', M + 28, yy);
  });
  [['Forma de pago', v.forma === '1' ? 'Contado' : 'Crédito'], ['Tipo Venta', 'Ventas del Giro.'], ['Tipo Compra', 'Compras del Giro.']].forEach(([k, val], i) => {
    const yy = 62 + i * 5;
    doc.setFont('helvetica', 'bold').text(`${k} :`, 140, yy);
    const x = 140 + doc.getTextWidth(`${k} : `) + 0.5;
    doc.setFont('helvetica', 'normal').text(val, x, yy);
  });

  // Detalle y referencias
  const titulo = (t, yy) => {
    doc.setDrawColor(...NEGRO).setLineWidth(0.4).line(M, yy, W - M, yy);
    doc.setFont('helvetica', 'bold').setFontSize(9.5).setTextColor(...NEGRO).text(t, W / 2, yy + 4, { align: 'center' });
    return yy + 5.5;
  };
  const tabla = (startY, head, body, columnStyles) => {
    doc.autoTable({ startY, head: [head], body, margin: { left: M, right: M, bottom: 60 }, theme: 'grid', columnStyles,
      styles: { font: 'helvetica', fontSize: 8.5, cellPadding: 1.2, textColor: NEGRO, lineColor: [120, 120, 120], lineWidth: 0.1, fillColor: false },
      headStyles: { fontStyle: 'bold', halign: 'center', fillColor: false, textColor: NEGRO }, bodyStyles: { fontStyle: 'bold' } });
    return doc.lastAutoTable.finalY;
  };
  y = titulo('DETALLE DE ITEMS', 81);
  y = tabla(y, ['Item', 'Cantidad', 'Precio', 'Subtotal'],
    lineas.map((l) => [String(l.nombre).toUpperCase(), String(l.cant ?? 1), pesos(l.precio ?? l.monto), pesos(l.monto)]),
    { 1: { cellWidth: 24, halign: 'center' }, 2: { cellWidth: 38, halign: 'right' }, 3: { cellWidth: 34, halign: 'right' } });
  if (v.oc && v.oc.trim()) {
    y = titulo('REFERENCIAS', y + 3);
    y = tabla(y, ['Documento', 'Folio', 'Fecha de emision'], [['ORDEN DE COMPRA', v.oc.trim(), ocFecha ?? '']],
      { 0: { halign: 'center' }, 1: { halign: 'center', cellWidth: 45 }, 2: { halign: 'center', cellWidth: 80 } });
  }

  // Pie: timbre (no existe en un borrador) y totales
  const yp = H - 52;
  punteado(25, yp, 70, 22);
  doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(120);
  doc.text(['Timbre electrónico S.I.I.', 'se genera al emitir la factura'], 60, yp + 9.5, { align: 'center' });
  const tot = [...(desc ? [['SUBTOTAL', suma], [`DESCUENTO ${descuentoPct} %`, -desc]] : []),
    [exenta ? 'MONTO EXENTO' : 'MONTO NETO', neto], ...(exenta ? [] : [['IVA 19%', iva]]), ['MONTO TOTAL', neto + iva]];
  punteado(137, yp, 69, 4 + tot.length * 4.6);
  doc.setTextColor(...NEGRO).setFontSize(9);
  tot.forEach(([k, n], i) => {
    const yy = yp + 4.5 + i * 4.6;
    if (i === tot.length - 1) doc.setDrawColor(...NEGRO).setLineWidth(0.3).line(138, yy - 3.6, 205, yy - 3.6);
    doc.text(k, 175, yy, { align: 'right' });
    doc.text('$', 180, yy);
    doc.text(miles(n), 204, yy, { align: 'right' });
  });

  // Marca BORRADOR
  doc.saveGraphicsState();
  doc.setGState(new doc.GState({ opacity: 0.16 }));
  doc.setFont('helvetica', 'bold').setFontSize(90).setTextColor(...rgb(e.color));
  doc.text('BORRADOR', W / 2, H / 2 + 20, { align: 'center', angle: 35 });
  doc.restoreGraphicsState();
  doc.setFont('helvetica', 'normal').setFontSize(7.5).setTextColor(150);
  doc.text('Borrador sin validez tributaria: el folio y el timbre los da el SII al emitir.', W / 2, H - 8, { align: 'center' });
  window.open(URL.createObjectURL(doc.output('blob')), '_blank', 'noopener');
}

// Líneas de una orden sin cotización (2026-12-04, pedido de Enzo): un ítem por servicio de la OT, con el vehículo y la OT;
// con descuento, un solo ítem por el neto con los servicios en el nombre (el SII no lleva descuentos por línea aquí)
export function lineasOrden(o) {
  const cola = [o.detalle, `OT N° ${o.numero}`].filter(Boolean).join(' · ');
  const servicios = (o.servicios ?? []).filter((s) => s.nombre);
  if (!servicios.length) return [{ nombre: `${o.detalle || 'Servicio de taller'} · OT N° ${o.numero}`.slice(0, 80), monto: o.neto }];
  const sinDescuento = servicios.reduce((t, s) => t + s.precio, 0) === o.neto;
  // Los servicios sin costo (precio 0) no van como línea: el SII y la validación del formulario piden monto mayor a 0
  const conPrecio = servicios.filter((s) => s.precio > 0);
  if (sinDescuento && conPrecio.length) return conPrecio.map((s) => ({ nombre: `${s.nombre} · ${cola}`.slice(0, 80), monto: s.precio }));
  if (!conPrecio.length) return [{ nombre: `${o.detalle || 'Servicio de taller'} · OT N° ${o.numero}`.slice(0, 80), monto: o.neto }];
  return [{ nombre: `${servicios.map((s) => s.nombre).join(' + ')} · ${cola}`.slice(0, 80), monto: o.neto }];
}

// Formulario. Igual que formFactura: cotizacion (desde el editor), cotizaciones y clientes (pestaña Facturas),
// ordenes del taller por facturar y orden ya elegida.
export async function formEmitir(ctx, { cotizacion = null, cotizaciones = [], clientes = [], ordenes = [], orden = null, alGuardar } = {}) {
  const est = await estadoDte(ctx);
  if (!est.conectado) { avisar(`OpenFactura no está conectado: ${est.error ?? `falta la clave ${est.falta_clave ?? ''}`}`, 'error'); return; }
  const llave = nuevaLlave();   // la misma en los reintentos de este formulario
  const cot0 = cotizacion;
  const fecha0 = hoyISO();
  const cliente0 = cot0?.tercero_id ?? orden?.tercero ?? '';
  const t0 = clientes.find((t) => t.id === cliente0);
  const lineas0 = cot0 ? lineasCotizacion(cot0) : orden ? lineasOrden(orden) : [];
  // Cómo va el detalle: ítems de la cotización (con cantidad y precio), un ítem por vehículo, o escrito a mano
  let cotActual = cot0;
  const items0 = cot0 ? itemsCotizacion(cot0) : [];
  const modo0 = cot0 && items0.length && items0.length <= 60 ? 'items' : cot0 ? 'vehiculos' : 'libre';
  const opcionesCot = [['', 'Sin cotización'], ...(cot0 ? [cot0] : cotizaciones).map((c) => [c.id, `N° ${numeroTexto(c.numero)} · ${c.cliente_nombre ?? ''} · ${detalleCot(c) || 'sin detalle'}`])];
  const opcionesOrden = [['', 'Sin vehículo del taller'], ...ordenes.map((o) => [o.id, o.texto])];
  let sii = null;   // datos del SII del último RUT consultado

  const traerSii = async (rutTexto, poner, estado) => {
    if (!rutTexto) return;
    estado?.('Buscando en el SII…');
    try {
      sii = await llamarDte(ctx, 'contribuyente', { rut: rutTexto });
      poner('rut', sii.rut);
      if (sii.razon) poner('razon', sii.razon);
      if (sii.giro) poner('giro', sii.giro);
      if (sii.direccion) poner('direccion', sii.direccion);
      if (sii.comuna) poner('comuna', sii.comuna);
      formaDeLaUltima(sii.rut);
      estado?.(`Datos del SII${sii.giros?.length > 1 ? `. Otros giros: ${sii.giros.slice(1, 4).join(' · ')}` : ''}.`, 'ok');
    } catch (err) { estado?.(err.message, 'error'); }
  };
  const resumenItems = (c) => {
    const t = totales(c, c.cot_grupos, c.cot_lineas);
    return `${itemsCotizacion(c).length} ítems${t.desc ? ` · descuento adicional ${Number(c.desc_adic_pct)} %` : ''} · Neto ${dinero(t.neto)} · IVA ${dinero(Math.round(t.neto * IVA))} · Total ${dinero(t.neto + Math.round(t.neto * IVA))}`;
  };
  const sumar = (texto) => {
    const ls = leerLineas(texto);
    if (!ls.length) return 'Sin líneas.';
    if (ls.some((l) => !l.nombre || !(l.monto > 0))) return 'Cada línea debe terminar en su monto neto (ej.: Mantención 120.000).';
    const neto = ls.reduce((s, l) => s + l.monto, 0);
    return `Neto ${dinero(neto)} · IVA ${dinero(Math.round(neto * IVA))} · Total ${dinero(neto + Math.round(neto * IVA))}`;
  };

  // Líneas escritas a mano (modo "Escribir el detalle"): se editan en la tabla de la pantalla
  let filasLibres = (modo0 === 'libre' ? lineas0 : []).map((l) => ({ nombre: l.nombre, cant: 1, precio: l.monto }));
  const lineasLibres = () => filasLibres.filter((f) => String(f.nombre ?? '').trim() || f.precio)
    .map((f) => { const cant = Number(f.cant) || 0; const precio = Math.round(Number(f.precio) || 0);
      const desc = String(f.nombre ?? '').trim();
      return { nombre: `${f.grupo ? `${f.grupo} · ` : ''}${desc}`.slice(0, 80), desc, grupo: f.grupo ?? null, grupoTitulo: f.grupoTitulo ?? null,
        cant, precio, monto: Math.round(cant * precio) }; });
  const lineasDe = (modo) => (modo === 'items' && cotActual ? itemsCotizacion(cotActual) : modo === 'vehiculos' && cotActual ? lineasCotizacion(cotActual) : lineasLibres());

  // Lo que se envía al SII (lo usan "Ver borrador" y "Emitir")
  const calcular = (v) => {
    const conItems = v.modo === 'items' && cotActual;
    const lineas = lineasDe(v.modo);
    if (!lineas.length || lineas.some((l) => !l.nombre || !(l.monto > 0))) throw new Error('Revisa el detalle: cada línea necesita descripción, cantidad y precio.');
    if (lineas.length > 60) throw new Error('El SII acepta hasta 60 ítems: elige "Un ítem por vehículo".');
    if (!v.rut || !v.razon || !v.giro || !v.direccion || !v.comuna) throw new Error('Completa RUT, razón social, giro, dirección y comuna.');
    return { lineas, descuentoPct: conItems ? Number(cotActual.desc_adic_pct) || 0 : 0 };
  };
  abrirFormulario({
    titulo: est.prueba_emision ? 'Emitir factura electrónica (prueba)' : 'Emitir factura electrónica',
    mensaje: est.prueba_emision
      ? 'Ambiente de pruebas de OpenFactura: se emite con timbre simulado y no se guarda en Facturas. Sirve para revisar el PDF.'
      : `Se emite en el SII como ${est.emisor?.razon ?? ctx.empresa.razon_social}. No se puede deshacer: se anula con una nota de crédito.`,
    campos: [
      ...(!cot0 && opcionesOrden.length > 1 ? [{ id: 'orden', etiqueta: 'Vehículo (orden del taller)', opciones: opcionesOrden, valor: orden?.id ?? '',
        alCambiar: ({ valor, poner }) => {
          const o = ordenes.find((x) => x.id === valor); if (!o) return;
          poner('cliente', o.tercero ?? ''); poner('detalle', o.detalle); poner('ejecucion', o.fecha ?? '');
          poner('lineas', textoLineas(lineasOrden(o)));
          const t = clientes.find((x) => x.id === o.tercero); if (t?.rut) traerSii(t.rut, poner);
        } }] : []),
      { id: 'cotizacion', etiqueta: 'Cotización', opciones: opcionesCot, valor: cot0?.id ?? '',
        alCambiar: ({ valor, poner }) => {
          const c = cotizaciones.find((x) => x.id === valor); if (!c) return;
          poner('cliente', c.tercero_id ?? ''); poner('oc', c.oc_numero ?? ''); poner('detalle', detalleCot(c)); poner('ejecucion', c.fecha ?? '');
          cotActual = c;
          const its = itemsCotizacion(c);
          const conItems = its.length && its.length <= 60;
          poner('modo', conItems ? 'items' : 'vehiculos');
          poner('lineas', conItems ? textoItems(its) : textoLineas(lineasCotizacion(c)));
          const t = clientes.find((x) => x.id === c.tercero_id); if (t?.rut) traerSii(t.rut, poner);
        } },
      { id: 'cliente', etiqueta: 'Cliente', opciones: [['', 'Elegir…'], ...clientes.map((t) => [t.id, nombreTercero(t)])], valor: cliente0,
        alCambiar: ({ valor, poner, estado }) => { const t = clientes.find((x) => x.id === valor); if (t?.rut) traerSii(t.rut, poner, estado); else if (t) { poner('rut', ''); poner('razon', t.razon_social ?? ''); } } },
      { id: 'rut', etiqueta: 'RUT del cliente', requerido: true, valor: t0?.rut ?? '',
        accion: { texto: 'Traer datos del SII', icono: 'buscar', alClic: ({ valores, poner, estado }) => traerSii(valores.rut, poner, estado) } },
      { id: 'razon', etiqueta: 'Razón social', requerido: true, valor: t0?.razon_social ?? '' },
      { id: 'giro', etiqueta: 'Giro', requerido: true, valor: t0?.giro ?? '', ayuda: 'Hasta 40 caracteres (así lo pide el SII).' },
      { id: 'direccion', etiqueta: 'Dirección', requerido: true, valor: '' },
      { id: 'comuna', etiqueta: 'Comuna', requerido: true, valor: '' },
      { id: 'modo', etiqueta: 'Detalle de la factura', opciones: [
          ...(cot0 || cotizaciones.length ? [['items', 'Ítems de la cotización (cantidad y precio)'], ['vehiculos', 'Un ítem por vehículo']] : []), ['libre', 'Escribir el detalle']], valor: modo0,
        alCambiar: ({ valor, poner }) => {
          const c = cotActual;
          if (valor === 'items' && c) {
            const its = itemsCotizacion(c);
            if (its.length > 60) { avisar('La cotización tiene más de 60 ítems (el máximo del SII): va un ítem por vehículo.', 'error'); poner('modo', 'vehiculos'); poner('lineas', textoLineas(lineasCotizacion(c))); return; }
            poner('lineas', textoItems(its));
          } else if (valor === 'vehiculos' && c) poner('lineas', textoLineas(lineasCotizacion(c)));
        } },
      { id: 'lineas', etiqueta: 'Líneas', tipo: 'textarea', filas: 6, requerido: true, valor: modo0 === 'items' ? textoItems(items0) : textoLineas(lineas0),
        ayuda: 'Con "Ítems de la cotización" esto es solo la vista previa. Para escribir: una línea por ítem con el monto neto al final (ej.: Mantención 10.000 km 120.000).',
        alCambiar: ({ valor, valores, estado }) => estado(valores.modo === 'items' && cotActual ? resumenItems(cotActual) : sumar(valor)) },
      { id: 'iva', etiqueta: 'IVA', opciones: [['si', 'Con IVA (19 %)'], ['no', 'Sin IVA (factura exenta)']], valor: cot0 && !cot0.con_iva ? 'no' : 'si' },
      { id: 'forma', etiqueta: 'Forma de pago', opciones: [['2', 'Crédito'], ['1', 'Contado']], valor: '2' },
      { id: 'oc', etiqueta: 'OC u orden de servicio (va como referencia)', valor: cot0?.oc_numero ?? '' },
      { id: 'detalle', etiqueta: 'Detalle de trabajos (para Facturas)', valor: cot0 ? detalleCot(cot0) : orden?.detalle ?? '' },
      { id: 'emision', etiqueta: 'Fecha de emisión', tipo: 'date', requerido: true, valor: fecha0,
        alCambiar: ({ valor, poner }) => { if (valor) poner('estimada', sumarDias(valor, PLAZO_PAGO)); } },
      { id: 'estimada', etiqueta: 'Fecha de pago estimada', tipo: 'date', valor: sumarDias(fecha0, PLAZO_PAGO) },
      { id: 'ejecucion', etiqueta: 'Fecha de ejecución del trabajo', tipo: 'date', valor: cot0?.fecha ?? orden?.fecha ?? '',
        accion: { texto: 'Ver borrador de la factura', icono: 'documento', alClic: async ({ valores, estado }) => {
          try {
            const { lineas, descuentoPct } = calcular(valores);
            await verBorrador(ctx, valores, lineas, descuentoPct, { emisor: est.emisor, ocFecha: cotActual?.oc_fecha ?? null });
            estado('Borrador abierto en otra pestaña. Si está bien, toca "Emitir".', 'ok');
          } catch (err) { estado(err.message, 'error'); }
        } } },
      { id: 'notas', etiqueta: 'Notas internas', tipo: 'textarea', valor: '' },
    ],
    textoGuardar: est.prueba_emision ? 'Emitir prueba' : 'Emitir en el SII',
    alGuardar: async (v) => {
      const calc = calcular(v);
      const lineas = calc.lineas.map((l) => ({ nombre: textoSii(l.nombre).slice(0, 80), cant: l.cant, precio: l.precio, monto: l.monto }));
      const { descuentoPct } = calc;
      const suma = lineas.reduce((s, l) => s + l.monto, 0);
      const neto = suma - Math.round(suma * descuentoPct / 100);
      const tercero = clientes.find((t) => t.id === v.cliente);
      const r = await llamarDte(ctx, 'emitir_factura', {
        idempotencia: llave, exenta: v.iva === 'no', forma_pago: Number(v.forma),
        receptor: { rut: v.rut, razon: v.razon, giro: v.giro, direccion: v.direccion, comuna: v.comuna },
        lineas, descuento_pct: descuentoPct,
        factura: { cotizacion_id: v.cotizacion || null, orden_id: v.orden || orden?.id || null, tercero_id: tercero?.id ?? null, oc_numero: v.oc.trim() || null,
          detalle: v.detalle.trim() || null, fecha_emision: v.emision, fecha_pago_estimada: v.estimada || null, fecha_ejecucion: v.ejecucion || null, notas: v.notas.trim() || null },
      });
      const total = v.iva === 'no' ? neto : neto + Math.round(neto * IVA);
      if (r.aviso) avisar(r.aviso, 'error');
      else avisar(r.prueba ? `Factura de prueba N° ${r.folio} emitida (${dinero(total)}). No se guardó en Facturas.` : `Factura N° ${r.folio} emitida en el SII y registrada (${dinero(total)}).`);
      ofrecerPdf(conNombre(r.pdf, nombreFactura({ numero: r.folio, cliente_nombre: v.razon }, { cot: cotActual })), { titulo: r.prueba ? `Factura de prueba N° ${r.folio}` : `Factura N° ${r.folio}`, texto: r.prueba ? 'Emitida en el ambiente de pruebas de Haulmer (timbre simulado): no vale en el SII y no queda en Facturas.' : 'Emitida en el SII y registrada en Facturas.' });
      alGuardar?.(r);
    },
  });
  // Forma de pago como la última factura emitida a ese cliente (2026-12-01, pedido de Enzo): de lo que guardó ISgestión
  // al emitir o, si se emitió afuera (TUU, Haulmer), leyéndola del documento en OpenFactura
  let rutForma = null;
  async function formaDeLaUltima(rutTexto) {
    const r = String(rutTexto ?? '').replace(/\./g, '').toUpperCase().trim();
    if (!/^\d{1,9}-[\dK]$/.test(r) || r === rutForma) return;
    rutForma = r;
    const dlg = [...document.querySelectorAll('dialog[open]')].pop();
    const sel = dlg?.querySelector('select[name="forma"]');
    if (!sel) return;
    const fila = sel.closest('.form-fila');
    let nota = fila.querySelector('.fe-forma-nota');
    if (!nota) { nota = el('span', { class: 'texto-suave texto-chico fe-forma-nota' }); fila.append(nota); }
    nota.textContent = '';
    try {
      const { data } = await ctx.api.from('dte_documentos').select('folio, fecha, token, datos')
        .eq('empresa_id', ctx.empresa.id).eq('prueba', false).eq('sentido', 'emitido').in('tipo', [33, 34]).eq('rut_receptor', r)
        .neq('estado', 'anulado').neq('estado', 'error').order('fecha', { ascending: false }).order('folio', { ascending: false }).limit(1);
      const d = data?.[0];
      if (!d || rutForma !== r) { if (!d) nota.textContent = 'Primera factura a este cliente: revisa la forma de pago.'; return; }
      let forma = Number(d.datos?.forma_pago) || null;
      if (!forma && d.token) forma = Number((await llamarDte(ctx, 'ver_emitida', { token: d.token, pdf: false })).forma_pago) || null;
      if (!forma || rutForma !== r) return;
      sel.value = String(forma);
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      nota.textContent = `Como la factura N° ${d.folio} a este cliente (${forma === 1 ? 'Contado' : 'Crédito'}).`;
    } catch { /* sin dato: queda lo elegido */ }
  }

  // Pantalla grande (2026-12-01, pedido de Enzo): datos por secciones a la izquierda y la factura en vista previa a
  // la derecha, que se pone al día con cada cambio
  armarPantalla(ctx, est, (form) => {
    const v = Object.fromEntries(new FormData(form));
    let lineas = [];
    try { lineas = lineasDe(v.modo); } catch { /* sin líneas */ }
    const descuentoPct = v.modo === 'items' && cotActual ? Number(cotActual.desc_adic_pct) || 0 : 0;
    return { v, lineas, descuentoPct, ocFecha: cotActual?.oc_fecha ?? null };
  });
  // Líneas como tabla (2026-12-01, pedido de Enzo): de la cotización se ven tal cual; escritas a mano se editan por celda
  tablaLineas({
    modo: () => [...document.querySelectorAll('dialog[open]')].pop()?.querySelector('form')?.elements.modo?.value ?? 'libre',
    lineasDe, filas: () => filasLibres,
    // Pasar a escribir a mano sin cambiar el monto: el descuento de cada línea y el adicional quedan en el precio unitario
    aEditables: (m) => {
      const pct = m === 'items' && cotActual ? Number(cotActual.desc_adic_pct) || 0 : 0;
      return lineasDe(m).map((l) => { const cant = Number(l.cant) || 1; const monto = l.monto * (1 - pct / 100);
        return { nombre: l.desc ?? l.nombre, grupo: l.grupo ?? null, grupoTitulo: l.grupoTitulo ?? null, cant, precio: Math.round(monto / cant) }; });
    },
    poner: (fs) => { filasLibres = fs; },
    // Al cambiar a "Escribir el detalle", se parte de lo que se estaba viendo; un texto puesto por otro campo (orden) se lee
    desdeTexto: (texto) => { filasLibres = leerLineas(texto).map((l) => ({ nombre: l.nombre, cant: 1, precio: Number.isFinite(l.monto) ? l.monto : 0 })); },
  });
  // Con el RUT del cliente ya puesto, completar dirección, comuna y giro con el SII al abrir
  if (t0?.rut) {
    setTimeout(() => {
      const dlg = [...document.querySelectorAll('dialog[open]')].pop();
      [...(dlg?.querySelectorAll('.campo-accion button') ?? [])].find((b) => /Traer datos del SII/.test(b.textContent))?.click();
    }, 0);
  }
}

// Tabla de líneas: Ítem · Cant. · Precio unitario · Subtotal. Con la cotización es de solo lectura ("Editar estas
// líneas" pasa a escribirlas a mano partiendo de lo que se ve); a mano, cada celda se edita y Enter agrega otra fila.
function tablaLineas({ modo, lineasDe, filas, poner, desdeTexto, aEditables }) {
  const dlg = [...document.querySelectorAll('dialog[open]')].pop();
  const form = dlg?.querySelector('form');
  const area = form?.elements.lineas;
  const filaArea = area?.closest('.form-fila');
  if (!filaArea) return;
  area.required = false;
  filaArea.classList.add('fe-oculto');
  const cuerpo = el('tbody');
  const pie = el('tfoot');
  const nota = el('p', { class: 'texto-suave texto-chico fe-lineas-nota' });
  const agregar = el('button', { type: 'button', class: 'boton boton-secundario boton-chico' }, icono('mas', { tam: 16 }), 'Agregar línea');
  const editar = el('button', { type: 'button', class: 'boton boton-secundario boton-chico' }, icono('lapiz', { tam: 16 }), 'Editar estas líneas');
  const caja = el('div', { class: 'form-fila fe-ancho fe-lineas' },
    el('label', {}, 'Líneas'),
    el('div', { class: 'fe-lineas-tabla' }, el('table', {},
      el('thead', {}, el('tr', {}, el('th', {}, 'Ítem'), el('th', {}, 'Cant.'), el('th', {}, 'Precio unit.'), el('th', {}, 'Subtotal'), el('th', {}))),
      cuerpo, pie)),
    el('div', { class: 'fe-lineas-acciones' }, agregar, editar), nota);
  filaArea.after(caja);
  const avisarCambio = () => form.dispatchEvent(new Event('input'));
  const numero = (t) => Number(String(t ?? '').replace(/\./g, '').replace(',', '.').replace(/[^\d.-]/g, '')) || 0;

  const pintar = (enfocar = null) => {
    const m = modo();
    const libre = m === 'libre';
    const ls = libre ? null : lineasDe(m);
    cuerpo.replaceChildren();
    if (libre) {
      const fs = filas();
      if (!fs.length) fs.push({ nombre: '', cant: 1, precio: 0 });
      const hayGrupos = fs.some((f) => f.grupo);
      fs.forEach((f, i) => {
        if (hayGrupos && (i === 0 || fs[i - 1].grupo !== f.grupo)) {
          // "+" en la cabecera agrega una línea al final de ese vehículo
          const ultimo = fs.reduce((u, x, j) => (x.grupo === f.grupo ? j : u), i);
          cuerpo.append(filaGrupo(f.grupoTitulo ?? f.grupo ?? 'Otros', fs.filter((x) => x.grupo === f.grupo), 5,
            el('button', { type: 'button', class: 'boton-icono', title: 'Agregar línea a este vehículo', 'aria-label': 'Agregar línea a este vehículo',
              onclick: () => { fs.splice(ultimo + 1, 0, { nombre: '', cant: 1, precio: 0, grupo: f.grupo, grupoTitulo: f.grupoTitulo }); poner(fs); pintar(ultimo + 1); avisarCambio(); } },
              icono('mas', { tam: 16 }))));
        }
        const sub = el('td', { class: 'fe-num' }, dinero(Math.round((Number(f.cant) || 0) * (Number(f.precio) || 0))));
        const recalcular = () => { sub.textContent = dinero(Math.round((Number(f.cant) || 0) * (Number(f.precio) || 0))); subtotalesGrupo(fs); totalPie(); avisarCambio(); };
        const nombre = el('input', { class: 'campo', value: f.nombre ?? '', maxlength: 80, placeholder: 'Descripción', 'aria-label': 'Ítem',
          oninput: () => { f.nombre = nombre.value; avisarCambio(); } });
        const cant = el('input', { class: 'campo fe-num', value: String(f.cant ?? 1), inputmode: 'decimal', 'aria-label': 'Cantidad',
          oninput: () => { f.cant = numero(cant.value); recalcular(); } });
        const precio = el('input', { class: 'campo fe-num', value: f.precio ? Math.round(f.precio).toLocaleString('es-CL') : '', inputmode: 'numeric', placeholder: '0', 'aria-label': 'Precio unitario neto',
          oninput: () => { f.precio = numero(precio.value); recalcular(); },
          onblur: () => { precio.value = f.precio ? Math.round(f.precio).toLocaleString('es-CL') : ''; } });
        const quitar = el('button', { type: 'button', class: 'boton-icono', title: 'Quitar línea', 'aria-label': 'Quitar línea',
          onclick: () => { fs.splice(i, 1); poner(fs); pintar(); avisarCambio(); } }, icono('basura', { tam: 16 }));
        // Enter: baja a la fila siguiente o agrega una nueva al final
        for (const inp of [nombre, cant, precio]) inp.addEventListener('keydown', (ev) => {
          if (ev.key !== 'Enter') return;
          ev.preventDefault();
          if (i === fs.length - 1) { fs.push({ nombre: '', cant: 1, precio: 0, grupo: f.grupo, grupoTitulo: f.grupoTitulo }); poner(fs); pintar(i + 1); }
          else cuerpo.querySelector(`tr[data-i="${i + 1}"] input`)?.focus();
        });
        cuerpo.append(el('tr', { 'data-i': i, class: hayGrupos ? 'fe-en-grupo' : '' }, el('td', {}, nombre), el('td', {}, cant), el('td', {}, precio), sub, el('td', {}, quitar)));
      });
      if (enfocar != null) cuerpo.querySelector(`tr[data-i="${enfocar}"] input`)?.focus();
    } else if (ls.length) {
      const hayGrupos = ls.some((l) => l.grupo);
      ls.forEach((l, i) => {
        if (hayGrupos && (i === 0 || ls[i - 1].grupo !== l.grupo)) cuerpo.append(filaGrupo(l.grupoTitulo ?? l.grupo, ls.filter((x) => x.grupo === l.grupo), 5));
        cuerpo.append(el('tr', { class: hayGrupos ? 'fe-en-grupo' : '' }, el('td', {}, hayGrupos ? l.desc ?? l.nombre : l.nombre), el('td', { class: 'fe-num' }, String(l.cant ?? 1)),
          el('td', { class: 'fe-num' }, dinero(l.precio ?? l.monto)), el('td', { class: 'fe-num' }, dinero(l.monto)), el('td')));
      });
    } else cuerpo.append(el('tr', {}, el('td', { colspan: 5, class: 'fe-vacio' }, 'Sin líneas.')));
    agregar.hidden = !libre;
    editar.hidden = libre;
    nota.textContent = libre ? 'Montos netos (sin IVA). Enter pasa a la fila siguiente o agrega una.' : 'Vienen de la cotización. Para cambiarlas, "Editar estas líneas".';
    totalPie();
  };
  const subtotalesGrupo = (fs) => {
    for (const tr of cuerpo.querySelectorAll('tr.fe-grupo')) {
      const g = tr.dataset.grupo;
      const sub = fs.filter((x) => String(x.grupo ?? '') === g).reduce((t, x) => t + Math.round((Number(x.cant) || 0) * (Number(x.precio) || 0)), 0);
      tr.querySelector('td.fe-num').textContent = dinero(sub);
    }
  };
  const totalPie = () => {
    const m = modo();
    const neto = (m === 'libre' ? lineasDe('libre') : lineasDe(m)).reduce((s, l) => s + (l.monto > 0 ? l.monto : 0), 0);
    pie.replaceChildren(el('tr', {}, el('td', { colspan: 3 }, 'Suma neta'), el('td', { class: 'fe-num' }, dinero(neto)), el('td')));
  };
  agregar.addEventListener('click', () => { const fs = filas(); fs.push({ nombre: '', cant: 1, precio: 0 }); poner(fs); pintar(fs.length - 1); });
  editar.addEventListener('click', () => {
    poner(aEditables(modo()));
    form.elements.modo.value = 'libre';
    anterior = 'libre';
    pintar(); avisarCambio();
  });
  // Cambio de modo (también con poner desde la cotización): al pasar a "Escribir", parte de lo que se veía
  let anterior = modo();
  const alModo = () => {
    const m = modo();
    if (m === anterior) return;
    if (m === 'libre' && anterior !== 'libre' && !lineasLibres(filas()).length) poner(aEditables(anterior));
    anterior = m;
    pintar();
  };
  form.elements.modo?.addEventListener('change', alModo);
  form.elements.modo?.addEventListener('input', alModo);
  // Texto puesto por otro campo (ej.: al elegir una orden del taller)
  area.addEventListener('input', () => { if (modo() === 'libre') { desdeTexto(area.value); pintar(); } else pintar(); });
  pintar();
}
// Fila de cabecera de un vehículo: patente y modelo, cuántas líneas y su subtotal
function filaGrupo(titulo, filas, columnas, accion = null) {
  const sub = filas.reduce((s, f) => s + (f.monto ?? Math.round((Number(f.cant) || 0) * (Number(f.precio) || 0))), 0);
  return el('tr', { class: 'fe-grupo', 'data-grupo': String(filas[0]?.grupo ?? '') },
    el('td', { colspan: columnas - (accion ? 2 : 1) }, el('strong', {}, titulo), el('span', {}, ` · ${filas.length} ${filas.length === 1 ? 'línea' : 'líneas'}`)),
    el('td', { class: 'fe-num' }, dinero(sub)), accion ? el('td', {}, accion) : null);
}
const lineasLibres = (fs) => fs.filter((f) => String(f.nombre ?? '').trim() || f.precio);

// Secciones de la pantalla y vista previa de la factura (HTML, mismo contenido que el borrador en PDF)
const SECCIONES = [
  ['Venta', ['orden', 'cotizacion', 'oc', 'detalle']],
  ['Cliente', ['cliente', 'rut', 'razon', 'giro', 'direccion', 'comuna']],
  ['Detalle de la factura', ['modo', 'lineas', 'iva', 'forma']],
  ['Fechas y registro', ['emision', 'estimada', 'ejecucion', 'notas']],
];
const ANCHOS = new Set(['orden', 'cotizacion', 'detalle', 'cliente', 'razon', 'giro', 'direccion', 'modo', 'lineas', 'notas']);

function cargarCss() {
  if (document.getElementById('cot-factura-css')) return;
  document.head.append(el('link', { id: 'cot-factura-css', rel: 'stylesheet', href: new URL('./factura.css?v=369538c', import.meta.url).href }));
}

function armarPantalla(ctx, est, leer) {
  cargarCss();
  const dlg = [...document.querySelectorAll('dialog[open]')].pop();
  const form = dlg?.querySelector('form');
  if (!form) return;
  dlg.classList.add('modal-factura');
  const fila = (id) => { const c = form.elements[id]; return c?.closest ? c.closest('.form-fila') : null; };
  const mensaje = form.querySelector('.modal-mensaje');
  const error = form.querySelector('.texto-error');
  const pie = form.querySelector('.modal-pie');
  const datos = el('div', { class: 'fe-datos' });
  for (const [titulo, ids] of SECCIONES) {
    const presentes = ids.filter((id) => fila(id));
    if (!presentes.length) continue;
    const filas = presentes.map((id) => { const f = fila(id); if (ANCHOS.has(id)) f.classList.add('fe-ancho'); return f; });
    datos.append(el('section', { class: 'fe-seccion' }, el('h3', {}, titulo), el('div', { class: 'fe-grilla' }, filas)));
  }
  // El botón del borrador en PDF pasa a la cabecera de la vista previa (con su mensaje de estado)
  const hoja = el('div', { class: 'fe-hoja' });
  const total = el('strong', { class: 'fe-total' });
  const lugarPdf = el('div', { class: 'fe-estado-pdf' });
  const accionPdf = () => [...form.querySelectorAll('.campo-accion')].find((a) => /borrador/i.test(a.textContent));
  const previa = el('aside', { class: 'fe-previa' },
    el('div', { class: 'fe-previa-cabecera' },
      el('div', { class: 'fe-previa-titulo' }, el('span', { class: 'texto-suave texto-chico' }, 'Vista previa'), total),
      el('button', { type: 'button', class: 'boton boton-secundario boton-chico', onclick: () => accionPdf()?.querySelector('button')?.click() },
        icono('documento', { tam: 16 }), 'Abrir borrador en PDF')),
    lugarPdf, hoja);
  // El mensaje del borrador (abierto, o qué falta) se muestra sobre la vista previa
  setTimeout(() => { const a = accionPdf(); if (a) { a.classList.add('fe-accion-pdf'); lugarPdf.append(a); } }, 0);
  form.prepend(el('div', { class: 'fe-cuerpo' }, el('div', { class: 'fe-izq' }, mensaje, datos, error), previa));
  if (pie) form.append(pie);

  let logo = null;
  const pintar = () => {
    const { v, lineas, descuentoPct, ocFecha } = leer(form);
    const r = vistaFactura(ctx, est, v, lineas, descuentoPct, ocFecha, logo);
    hoja.replaceChildren(r.nodo);
    total.textContent = r.total > 0 ? `Total ${dinero(r.total)}` : 'Sin monto';
  };
  let pendiente = 0;
  const repintar = () => { clearTimeout(pendiente); pendiente = setTimeout(pintar, 40); };
  form.addEventListener('input', repintar);
  form.addEventListener('change', repintar);
  pintar();
  import('../../core/pdf.js?v=369538c').then(({ cargarLogo }) => cargarLogo(ctx.api, ctx.empresa.logo_url)).then((l) => { logo = l; repintar(); }).catch(() => {});
}

function vistaFactura(ctx, est, v, lineas, descuentoPct, ocFecha, logo) {
  const e = ctx.empresa;
  const em = est.emisor ?? {};
  const validas = lineas.filter((l) => l.nombre && l.monto > 0);
  const suma = validas.reduce((s, l) => s + l.monto, 0);
  const desc = Math.round(suma * descuentoPct / 100);
  const neto = suma - desc;
  const exenta = v.iva === 'no';
  const iva = exenta ? 0 : Math.round(neto * IVA);
  const rutPuntos = (r) => { const [c, dv] = String(r ?? '').replace(/\./g, '').split('-'); return c && /^\d+$/.test(c) ? `${Number(c).toLocaleString('es-CL')}-${dv ?? ''}` : (r ?? ''); };
  const falta = (t) => (t ? t : el('span', { class: 'fe-falta' }, 'Falta'));
  const fecha = v.emision ? new Date(`${v.emision}T12:00:00`).toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : '';
  const malas = lineas.length - validas.length;
  const nodo = el('div', { class: 'fe-doc' },
    el('div', { class: 'fe-doc-cab' },
      el('div', { class: 'fe-emisor' },
        logo ? el('img', { src: logo.dataUrl, alt: '' }) : null,
        el('div', {}, el('strong', {}, String(em.razon ?? e.razon_social ?? '').toUpperCase()),
          el('span', {}, String(em.giro ?? e.giro ?? '').toUpperCase()),
          el('span', {}, [em.direccion ?? e.direccion, em.comuna].filter(Boolean).join(', ').toUpperCase()))),
      el('div', { class: 'fe-folio' },
        el('span', {}, `R.U.T.: ${rutPuntos(em.rut ?? e.rut)}`),
        el('span', {}, exenta ? 'FACTURA EXENTA' : 'FACTURA ELECTRÓNICA'),
        el('span', {}, est.prueba_emision ? 'N° DE PRUEBA' : 'N° LO DA EL SII'))),
    el('p', { class: 'fe-fecha' }, fecha ? fecha.charAt(0).toUpperCase() + fecha.slice(1) : falta('')),
    el('div', { class: 'fe-partes' },
      el('dl', { class: 'fe-receptor' },
        ...[['R.U.T.', rutPuntos(v.rut)], ['Señor (es)', v.razon], ['Giro', v.giro], ['Dirección', v.direccion], ['Comuna', v.comuna]]
          .flatMap(([k, t]) => [el('dt', {}, k), el('dd', {}, falta(String(t ?? '').trim()))])),
      el('dl', { class: 'fe-condiciones' },
        el('dt', {}, 'Forma de pago'), el('dd', {}, v.forma === '1' ? 'Contado' : 'Crédito'),
        el('dt', {}, 'Tipo venta'), el('dd', {}, 'Del giro'))),
    el('table', { class: 'fe-items' },
      el('thead', {}, el('tr', {}, el('th', {}, 'Ítem'), el('th', {}, 'Cant.'), el('th', {}, 'Precio'), el('th', {}, 'Subtotal'))),
      el('tbody', {}, validas.length ? validas.flatMap((l, i) => {
        const hay = validas.some((x) => x.grupo);
        const fila = el('tr', { class: hay ? 'fe-en-grupo' : '' },
          el('td', {}, hay ? l.desc ?? l.nombre : l.nombre), el('td', {}, String(l.cant ?? 1)), el('td', {}, dinero(l.precio ?? l.monto)), el('td', {}, dinero(l.monto)));
        return hay && (i === 0 || validas[i - 1].grupo !== l.grupo) ? [filaGrupo(l.grupoTitulo ?? l.grupo ?? 'Otros', validas.filter((x) => x.grupo === l.grupo), 4), fila] : [fila];
      })
        : el('tr', {}, el('td', { colspan: 4, class: 'fe-vacio' }, 'Sin ítems: elige la cotización o escribe el detalle.')))),
    malas > 0 ? el('p', { class: 'fe-alerta' }, `${malas} línea${malas > 1 ? 's' : ''} sin monto al final: no ${malas > 1 ? 'van' : 'va'} en la factura.`) : null,
    validas.length > 60 ? el('p', { class: 'fe-alerta' }, 'El SII acepta hasta 60 ítems: elige "Un ítem por vehículo".') : null,
    v.oc?.trim() ? el('table', { class: 'fe-items fe-ref' },
      el('thead', {}, el('tr', {}, el('th', {}, 'Referencia'), el('th', {}, 'Folio'), el('th', {}, 'Fecha'))),
      el('tbody', {}, el('tr', {}, el('td', {}, 'Orden de compra'), el('td', {}, v.oc.trim()), el('td', {}, ocFecha ?? '')))) : null,
    el('div', { class: 'fe-pie' },
      el('div', { class: 'fe-timbre' }, 'Timbre electrónico S.I.I.', el('br'), 'se genera al emitir'),
      el('dl', { class: 'fe-totales' },
        ...(desc ? [el('dt', {}, 'Subtotal'), el('dd', {}, dinero(suma)), el('dt', {}, `Descuento ${descuentoPct} %`), el('dd', {}, `− ${dinero(desc)}`)] : []),
        el('dt', {}, exenta ? 'Monto exento' : 'Monto neto'), el('dd', {}, dinero(neto)),
        ...(exenta ? [] : [el('dt', {}, 'IVA 19 %'), el('dd', {}, dinero(iva))]),
        el('dt', { class: 'fe-gran' }, 'Total'), el('dd', { class: 'fe-gran' }, dinero(neto + iva)))));
  return { nodo, total: neto + iva };
}

// Anular una factura emitida con una nota de crédito (documento de dte_documentos)
export function anularConNota(ctx, f, doc, { alGuardar } = {}) {
  let llave = nuevaLlave();
  abrirFormulario({
    titulo: `Anular la factura N° ${f.numero}`,
    mensaje: `Se emite en el SII una nota de crédito por el total (${dinero(f.total)}) que anula la factura. La factura sale de Facturas${f.cotizacion_id ? ' y la cotización queda libre para facturarla de nuevo' : ''}. No se puede deshacer.`,
    campos: [{ id: 'motivo', etiqueta: 'Motivo', requerido: true, valor: '', ayuda: 'Ej.: error en el RUT del cliente, monto mal calculado.' }],
    textoGuardar: 'Emitir nota de crédito',
    alGuardar: async (v) => {
      const r = await llamarDte(ctx, 'nota_credito', { documento_id: doc.id, motivo: v.motivo, idempotencia: llave }).catch((e) => {
        if (/Validación de Campos/.test(e.message)) llave = nuevaLlave();   // rechazada antes de emitir: el reintento va con otra llave
        throw /esperando respuesta del SII/.test(e.message) ? new Error('El SII todavía está procesando esta factura: no se anuló. Inténtalo de nuevo en unos minutos.') : e;
      });
      ofrecerPdf(r.pdf, { titulo: `Nota de crédito N° ${r.folio}` });
      if (r.aviso) avisar(r.aviso, 'error'); else avisar(`Nota de crédito N° ${r.folio} emitida: la factura N° ${f.numero} quedó anulada.`);
      alGuardar?.(r);
    },
  });
}
