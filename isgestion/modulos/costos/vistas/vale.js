// Vale de entrega de material (Costos 016, 2026-11-26, pedido de Enzo): lo que un contratista con cuenta corriente (ej.: D&P)
// saca del taller queda en un vale numerado, con el precio y de dónde salió (costo del inventario, última factura de compra o
// estimado). Al entregarlo se genera el PDF (membrete de la empresa, firma de quien recibe), se descuenta de su cuenta, se anota
// como Otros ingresos y, si la línea es un producto del inventario, sale del almacén del taller. Después se sube el vale firmado.
// Rutas: #/costos.vale?t=<tercero> (nuevo) · #/costos.vale?id=<vale>
import { el } from '../../../core/ui/dom.js?v=5557880f';
import { icono } from '../../../core/ui/iconos.js?v=5557880f';
import { boton } from '../../../core/ui/tabla.js?v=5557880f';
import { abrirFormulario } from '../../../core/ui/modal.js?v=5557880f';
import { avisar } from '../../../core/ui/aviso.js?v=5557880f';
import { subirArchivo, urlFirmada, eliminarArchivo } from '../../../core/adjuntos.js?v=5557880f';
import { comprimirFoto, esPdf } from '../../../core/imagenes.js?v=5557880f';
import { dinero, fechaLarga, hoyISO } from '../../../core/ui/formato.js?v=5557880f';
import { nuevoPdf } from '../../../core/pdf.js?v=5557880f';
import { nombreTercero } from '../datos.js?v=5557880f';

const ORIGEN = { inventario: 'Costo del inventario', factura: 'Última factura', estimado: 'Estimado' };
const totalLinea = (l) => Math.round(Number(l.cantidad || 0) * Number(l.precio || 0));

export default async function vistaVale(ctx) {
  const e = ctx.empresa.id;
  const { id, t } = ctx.params;
  let vale = null;
  if (id) {
    const { data, error } = await ctx.api.from('fin_vales').select('*').eq('id', id).maybeSingle();
    if (error) throw error;
    vale = data;
  }
  const terceroId = vale?.tercero_id ?? t;
  const [{ data: ter }, lin, prods] = await Promise.all([
    ctx.api.from('terceros').select('id, razon_social, nombre_fantasia, rut').eq('id', terceroId).maybeSingle(),
    vale ? ctx.api.from('fin_vale_lineas').select('*').eq('vale_id', vale.id).order('orden') : Promise.resolve({ data: [] }),
    ctx.puede('inventario', 'ver') ? ctx.api.from('inv_productos').select('id, sku, nombre, costo, udm').eq('empresa_id', e).is('deleted_at', null).eq('activo', true).order('nombre') : Promise.resolve({ data: [] }),
  ]);
  const volver = el('a', { class: 'volver', href: ctx.ruta('costos.cuenta', { t: terceroId }) }, icono('volver', { tam: 16 }), ter ? `Cuenta de ${nombreTercero(ter)}` : 'Cuenta');
  if (!ter) return el('section', { class: 'listado' }, volver, el('h1', {}, 'Proveedor no encontrado'));
  const productos = prods.data ?? [];
  const borrador = !vale || vale.estado === 'borrador';
  const editable = borrador && ctx.puede('costos', 'crear');

  // ---- Estado de la pantalla
  const lineas = (lin.data ?? []).map((l) => ({ ...l }));
  if (!lineas.length && editable) lineas.push(nuevaLinea());
  const fecha = el('input', { class: 'campo', type: 'date', value: vale?.fecha ?? hoyISO(), disabled: !editable });
  const notas = Object.assign(el('textarea', { class: 'campo', rows: 2, disabled: !editable, placeholder: 'Opcional: para qué vehículo o trabajo, quién lo entregó…' }), { value: vale?.notas ?? '' });
  const cuerpo = el('tbody');
  const totalNodo = el('strong');
  const listaProd = el('datalist', { id: 'vale-productos' }, productos.map((p) => el('option', { value: p.nombre })));

  function nuevaLinea() { return { descripcion: '', cantidad: 1, precio: 0, origen_precio: 'estimado', origen_ref: null, producto_id: null }; }
  const pintarTotal = () => { totalNodo.textContent = dinero(lineas.reduce((s, l) => s + totalLinea(l), 0)); };

  // Precio sugerido: producto del inventario con costo, o la última factura de compra donde aparece
  async function sugerir(l, fila) {
    const p = productos.find((x) => x.nombre.toLowerCase() === l.descripcion.trim().toLowerCase());
    l.producto_id = p?.id ?? null;
    const nota = fila.querySelector('.vale-origen');
    if (p && p.costo > 0) {
      l.precio = Math.round(p.costo * 1.19); l.origen_precio = 'inventario'; l.origen_ref = `Inventario ${p.sku}`;
    } else if (l.descripcion.trim().length >= 3) {
      nota.textContent = 'Buscando el último precio de compra…';
      const { data } = await ctx.api.rpc('fin_precio_compra', { p_empresa: e, p_texto: l.descripcion });
      const c = data?.[0];
      if (c) { l.precio = c.unitario_con_iva; l.origen_precio = 'factura'; l.origen_ref = `${c.proveedor ?? ''} N° ${c.folio ?? ''} del ${fechaLarga(c.fecha)} · ${c.item}`.trim(); }
      else { l.origen_precio = 'estimado'; l.origen_ref = null; }
    }
    pintar();
  }

  function filaLinea(l, i) {
    const tr = el('tr', {});
    const desc = el('input', { class: 'campo', value: l.descripcion, list: 'vale-productos', placeholder: 'Producto (del inventario o escrito)', disabled: !editable,
      onchange: () => { l.descripcion = desc.value; sugerir(l, tr); } });
    const cant = el('input', { class: 'campo campo-num', type: 'number', min: '0.01', step: '0.01', value: l.cantidad, disabled: !editable,
      oninput: () => { l.cantidad = cant.value; tr.querySelector('.vale-total').textContent = dinero(totalLinea(l)); pintarTotal(); } });
    const precio = el('input', { class: 'campo campo-num', type: 'number', min: '0', step: '1', value: l.precio, disabled: !editable,
      oninput: () => { l.precio = precio.value; l.origen_precio = 'estimado'; l.origen_ref = 'Escrito a mano'; tr.querySelector('.vale-total').textContent = dinero(totalLinea(l));
        tr.querySelector('.vale-origen').textContent = 'Estimado · escrito a mano'; pintarTotal(); } });
    tr.append(
      el('td', {}, desc, l.producto_id ? el('span', { class: 'chip chip-ok texto-chico' }, 'Inventario') : null),
      el('td', {}, cant),
      el('td', {}, precio, el('div', { class: `texto-chico vale-origen ${l.origen_precio === 'estimado' ? 'texto-error' : 'texto-suave'}` },
        [ORIGEN[l.origen_precio], l.origen_ref].filter(Boolean).join(' · '))),
      el('td', { class: 'num vale-total' }, dinero(totalLinea(l))),
      el('td', {}, editable ? el('button', { type: 'button', class: 'boton-icono', title: 'Quitar línea', 'aria-label': 'Quitar línea', onclick: () => { lineas.splice(i, 1); pintar(); } }, icono('basura', { tam: 15 })) : null));
    return tr;
  }
  function pintar() { cuerpo.replaceChildren(...lineas.map(filaLinea)); pintarTotal(); }
  pintar();

  // ---- Guardar el borrador (vale y líneas)
  async function guardar() {
    const validas = lineas.filter((l) => l.descripcion.trim() && Number(l.cantidad) > 0);
    if (!validas.length) throw new Error('Agrega al menos un producto con cantidad.');
    let vid = vale?.id;
    if (!vid) {
      const { data, error } = await ctx.api.from('fin_vales').insert({ empresa_id: e, tercero_id: terceroId, fecha: fecha.value || hoyISO(), notas: notas.value.trim() || null }).select('*').single();
      if (error) throw new Error(error.message);
      vale = data; vid = data.id;
    } else {
      const { error } = await ctx.api.from('fin_vales').update({ fecha: fecha.value || hoyISO(), notas: notas.value.trim() || null }).eq('id', vid);
      if (error) throw new Error(error.message);
    }
    const { error: eb } = await ctx.api.from('fin_vale_lineas').delete().eq('vale_id', vid);
    if (eb) throw new Error(eb.message);
    const { error: ei } = await ctx.api.from('fin_vale_lineas').insert(validas.map((l, i) => ({
      vale_id: vid, empresa_id: e, orden: i, producto_id: l.producto_id, descripcion: l.descripcion.trim(), cantidad: Number(l.cantidad),
      precio: Math.round(Number(l.precio) || 0), origen_precio: l.origen_precio, origen_ref: l.origen_ref })));
    if (ei) throw new Error(ei.message);
    return vid;
  }

  // ---- PDF del vale (con el N° que tendrá al entregarlo)
  async function pdfVale(numero) {
    const validas = lineas.filter((l) => l.descripcion.trim() && Number(l.cantidad) > 0);
    const pdf = await nuevoPdf(ctx, { titulo: `Vale de entrega de material N° ${numero}`, subtitulo: `${fechaLarga(fecha.value || hoyISO())} · Recibe: ${nombreTercero(ter)}${ter.rut ? ` (RUT ${ter.rut})` : ''}` });
    pdf.tabla({ columnas: ['Producto', 'Cantidad', 'Precio unitario', 'Total', 'Precio según'],
      filas: validas.map((l) => [l.descripcion.trim(), String(l.cantidad).replace('.', ','), dinero(Number(l.precio)), dinero(totalLinea(l)), [ORIGEN[l.origen_precio], l.origen_ref].filter(Boolean).join(' · ')])
        .concat([['Total', '', '', dinero(validas.reduce((s, l) => s + totalLinea(l), 0)), 'Se descuenta de su cuenta corriente']]) });
    const { doc } = pdf;
    let y = pdf.y + 4;
    doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(60, 66, 77);
    if (notas.value.trim()) { doc.text(doc.splitTextToSize(`Nota: ${notas.value.trim()}`, 180), 14, y); y += 10; }
    doc.text(doc.splitTextToSize('Declaro recibir conforme el material detallado, sacado del taller, y acepto que su valor se descuente de lo que se me debe por mis trabajos.', 180), 14, y);
    y += 22;
    doc.setDrawColor(150).setLineWidth(0.3);
    [[14, 'Entrega (nombre y firma)'], [112, `Recibe conforme: ${nombreTercero(ter)}`]].forEach(([x, txt]) => {
      doc.line(x, y, x + 84, y); doc.setFontSize(8.5).text(txt, x, y + 5); doc.text('RUT:', x, y + 10);
    });
    return pdf.blob();
  }

  // ---- Acciones
  const guardarBorrador = async (ev) => {
    const b = ev.currentTarget; b.disabled = true;
    try { const vid = await guardar(); avisar('Borrador guardado.'); location.hash = ctx.ruta('costos.vale', { id: vid }); if (id === vid) ctx.refrescar(); }
    catch (err) { avisar(err.message, 'error'); b.disabled = false; }
  };
  const entregar = (ev) => {
    const total = lineas.reduce((s, l) => s + totalLinea(l), 0);
    const estimados = lineas.filter((l) => l.descripcion.trim() && l.origen_precio === 'estimado').length;
    abrirFormulario({
      titulo: 'Entregar material',
      mensaje: `${nombreTercero(ter)} recibe ${dinero(total)} en material. Se genera el vale en PDF, se descuenta de su cuenta y se anota como Otros ingresos.${estimados ? ` Ojo: ${estimados} ${estimados === 1 ? 'línea tiene' : 'líneas tienen'} precio estimado.` : ''}`,
      campos: [],
      textoGuardar: 'Entregar y generar vale',
      alGuardar: async () => {
        const vid = await guardar();
        const { data: numero, error: en } = await ctx.api.rpc('fin_vale_numero', { p_vale: vid });
        if (en) throw new Error(en.message);
        const blob = await pdfVale(numero);
        const archivo = new File([blob], `Vale-${numero}-${nombreTercero(ter)}.pdf`, { type: 'application/pdf' });
        const { ruta } = await subirArchivo(ctx.api, { empresaId: e, modulo: 'costos', archivo, tabla: 'fin_vales', registroId: vid });
        const { data: num, error } = await ctx.api.rpc('fin_vale_entregar', { p_vale: vid, p_archivo: ruta });
        if (error) { await eliminarArchivo(ctx.api, ruta).catch(() => {}); throw new Error(error.message); }
        avisar(`Vale N° ${num} entregado y descontado de la cuenta.`);
        location.hash = ctx.ruta('costos.vale', { id: vid }); ctx.refrescar();
      },
    });
  };
  const verArchivo = async (ruta) => { try { window.open(await urlFirmada(ctx.api, ruta, 300), '_blank', 'noopener'); } catch (err) { avisar(err.message, 'error'); } };
  const subirFirmado = () => {
    const entrada = el('input', { type: 'file', accept: 'image/*,application/pdf', hidden: true, onchange: async () => {
      const a = entrada.files?.[0]; if (!a) return;
      let ruta = null;
      try {
        const archivo = esPdf(a) ? a : await comprimirFoto(a, 2000);
        ({ ruta } = await subirArchivo(ctx.api, { empresaId: e, modulo: 'costos', archivo, tabla: 'fin_vales', registroId: vale.id }));
        const { error } = await ctx.api.rpc('fin_vale_firmado', { p_vale: vale.id, p_ruta: ruta });
        if (error) throw new Error(error.message);
        avisar('Vale firmado guardado.'); ctx.refrescar();
      } catch (err) { if (ruta) eliminarArchivo(ctx.api, ruta).catch(() => {}); avisar(err.message, 'error'); }
    } });
    entrada.click();
  };
  const anular = () => abrirFormulario({
    titulo: `Anular vale N° ${vale.numero}`,
    mensaje: 'Se quita el descuento de su cuenta y el ingreso, y vuelve al inventario lo que salió de ahí.',
    campos: [{ id: 'motivo', etiqueta: 'Motivo', requerido: true }],
    textoGuardar: 'Anular vale',
    alGuardar: async (x) => {
      const { error } = await ctx.api.rpc('fin_vale_anular', { p_vale: vale.id, p_motivo: x.motivo });
      if (error) throw new Error(error.message);
      avisar('Vale anulado.'); ctx.refrescar();
    },
  });
  const borrar = async () => {
    const { error } = await ctx.api.from('fin_vales').delete().eq('id', vale.id);
    if (error) { avisar(error.message, 'error'); return; }
    avisar('Borrador eliminado.'); location.hash = ctx.ruta('costos.cuenta', { t: terceroId });
  };

  const acciones = [];
  if (editable) {
    if (vale) acciones.push(boton('Eliminar borrador', { icono: 'basura', onclick: borrar }));
    acciones.push(boton('Guardar borrador', { icono: 'check', onclick: guardarBorrador }));
    acciones.push(boton('Entregar y generar vale', { icono: 'documento', tipo: 'primario', onclick: entregar }));
  }
  if (vale?.archivo) acciones.push(boton('Ver vale', { icono: 'ojo', onclick: () => verArchivo(vale.archivo) }));
  if (vale?.estado === 'entregado' && ctx.puede('costos', 'crear')) acciones.push(boton(vale.firmado ? 'Cambiar vale firmado' : 'Subir vale firmado', { icono: 'mas', tipo: vale.firmado ? 'secundario' : 'primario', onclick: subirFirmado }));
  if (vale?.firmado) acciones.push(boton('Ver firmado', { icono: 'ojo', onclick: () => verArchivo(vale.firmado) }));
  if (vale?.estado === 'entregado' && ctx.puede('costos', 'aprobar')) acciones.push(boton('Anular', { icono: 'basura', onclick: anular }));

  const estado = !vale ? null : vale.estado === 'anulado' ? el('span', { class: 'chip chip-venc' }, `Anulado: ${vale.anulado_motivo}`)
    : vale.estado === 'entregado' ? el('span', { class: `chip ${vale.firmado ? 'chip-ok' : 'chip-prox'}` }, vale.firmado ? 'Entregado y firmado' : 'Entregado · falta el vale firmado')
      : el('span', { class: 'chip' }, 'Borrador');
  return el('section', { class: 'listado' },
    volver, listaProd,
    el('header', { class: 'listado-cabecera' },
      el('div', {}, el('h1', {}, vale?.numero ? `Vale de material N° ${vale.numero}` : 'Entregar material del taller'),
        el('p', { class: 'texto-suave' }, `Para ${nombreTercero(ter)}. Lo que se lleva del taller queda con su precio y se descuenta de su cuenta.`), estado),
      el('div', { class: 'listado-acciones' }, acciones)),
    el('div', { class: 'ficha doc-grupo fin-form' },
      el('div', { class: 'rejilla-campos' }, el('div', { class: 'form-fila' }, el('label', {}, 'Fecha'), fecha), el('div', { class: 'form-fila' }, el('label', {}, 'Nota'), notas))),
    el('div', { class: 'ficha doc-grupo' },
      el('div', { class: 'tabla-contenedor' }, el('table', { class: 'tabla vale-tabla' },
        el('thead', {}, el('tr', {}, ['Producto', 'Cantidad', 'Precio unitario (con IVA)', 'Total', ''].map((h, i) => el('th', { class: i === 3 ? 'num' : null }, h)))),
        cuerpo,
        el('tfoot', {}, el('tr', {}, el('th', { colspan: 3 }, 'Total que se descuenta de su cuenta'), el('th', { class: 'num' }, totalNodo), el('th', {}))))),
      editable ? boton('Agregar producto', { icono: 'mas', onclick: () => { lineas.push(nuevaLinea()); pintar(); } }) : null,
      el('p', { class: 'texto-suave texto-chico' }, 'El precio se propone solo: el costo del inventario si el producto está ahí, o el precio unitario de la última factura de compra donde aparece (con IVA). Si no hay, queda como estimado y se escribe a mano. Los productos del inventario salen del almacén del taller al entregar.')));
}
