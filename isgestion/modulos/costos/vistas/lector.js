// Leer boleta o factura (migrado del lector beta de InnovaGestión): el timbre electrónico con la cámara o
// desde fotos, PDF o XML; se revisan los datos y se registra el gasto (proveedor por RUT, documento, neto e IVA,
// faena, fotos). Cada dato muestra de dónde salió: Timbre SII, XML, IA, Revisar (texto de la foto) o Calculado.
// IA (como InnovaGestión, 2026-10-29): al agregar fotos, Gemini las lee en el servidor (core/lector-ia.js) y sus datos
// mandan sobre el texto de la foto; el timbre y el XML siguen mandando. Si la IA no está o falla, queda el lector local.
// Si el documento es un gasto a cuenta de un trabajador (compra que se le descuenta), se marca "Descontar a un
// trabajador": además del gasto queda un descuento en Remuneraciones (semana o mes según la empresa), ligado al
// documento (remu_items.origen_id). Requiere poder crear en Remuneraciones.
// Bandeja "Por cargar" (Costos 008, 2026-11-10): con ?bandeja=<id> abre un documento ya subido a la bandeja, lo lee
// igual y al registrar lo marca registrado y sigue con el siguiente pendiente (Saltar / Descartar de la bandeja).
// Posiciones (Costos 025, 2026-12-15): cada ítem con su destino; el documento se guarda de una vez, entero o repartido, con
// fin_registrar_repartido (posiciones.js). En prueba solo en el servidor local hasta el VB de Enzo (CON_POSICIONES).
// Ruta: #/costos.lector · #/costos.lector?bandeja=<id>
import { el } from '../../../core/ui/dom.js?v=53b87a42';
import { icono } from '../../../core/ui/iconos.js?v=53b87a42';
import { boton } from '../../../core/ui/tabla.js?v=53b87a42';
import { avisar } from '../../../core/ui/aviso.js?v=53b87a42';
import { subirArchivo, almacen, urlFirmada } from '../../../core/adjuntos.js?v=53b87a42';
import { pendientesBandeja, descartarDeBandeja } from './bandeja.js?v=53b87a42';
import { dinero, hoyISO, sumarDias, fechaLarga, lunesDe } from '../../../core/ui/formato.js?v=53b87a42';
import { TIPOS_DTE, docTipoDe, CAMPOS_DTE, leerParte, combinar, validar, escanearCamara, aJPEG, fmtRut, limpioRut, rutValido, num } from '../../../core/lector-dte.js?v=53b87a42';
import { cargarBase, nombreTercero, opcionesACuenta } from '../datos.js?v=53b87a42';
import { enlaceNuevoProveedor } from '../proveedor-nuevo.js?v=53b87a42';
import { bloquePosiciones, destinosPosiciones, tercerosConCuenta, CON_POSICIONES } from '../posiciones.js?v=53b87a42';
import { leerArchivosConIA, iaDisponible, numIA, fechaIA, pagadoAlComprar, textoModelo } from '../../../core/lector-ia.js?v=53b87a42';
import { esImagen } from '../../../core/imagenes.js?v=53b87a42';
import { tomarFotos } from '../../../core/ui/camara.js?v=53b87a42';
import { elegirFaena } from '../faena-calendario.js?v=53b87a42';

const esPdf = (a) => a.type === 'application/pdf' || /\.pdf$/i.test(a.name || '');
const ETIQUETA = { timbre: ['Timbre SII', 'chip-ok'], xml: ['XML', 'chip-ok'], ia: ['IA', 'chip-ok'], ocr: ['Revisar', 'chip-prox'], calc: ['Calculado', 'chip-pend'] };

export default async function vista(ctx) {
  const e = ctx.empresa.id;
  const conFaenas = ctx.puede('ope', 'ver');
  const conDescuento = ctx.puede('remu', 'crear');
  const conTaller = ctx.puede('taller', 'ver');
  // (Costos 016) Compra para una venta cotizada (equipamiento): el gasto queda ligado al vehículo de la cotización
  const conCot = ctx.puede('cotizaciones', 'ver');
  // (Inventario 005) La compra que es stock entra al almacén en el mismo paso, ligada al gasto
  const conInv = ctx.puede('inventario', 'crear');
  const invMod = conInv ? await import('../../inventario/entrada-gasto.js?v=53b87a42') : null;
  const invDatos = conInv ? await invMod.datosEntrada(ctx) : null;
  const [base, ruts, faenas, personas, remuCfg, vehiculos, ordenes, cotGrupos, recs, rinden, coloresCli, equipo] = await Promise.all([
    cargarBase(ctx),
    ctx.api.from('terceros').select('id, rut, razon_social, nombre_fantasia, tipo').eq('empresa_id', e).is('deleted_at', null).not('rut', 'is', null),
    conFaenas ? ctx.api.from('ope_faenas').select('id, titulo, fecha_inicio, fecha_fin, dias, tercero_id, terceros(razon_social, nombre_fantasia)').eq('empresa_id', e).is('deleted_at', null).neq('estado', 'cancelada')
      .gte('fecha_fin', sumarDias(hoyISO(), -60)).lte('fecha_inicio', sumarDias(hoyISO(), 14)).order('fecha_inicio', { ascending: false }) : Promise.resolve({ data: [] }),
    conDescuento ? ctx.api.from('persona_empresa').select('persona_id, personas(nombres, apellido_paterno, apellido_materno, rut)').eq('empresa_id', e).eq('estado', 'activo').is('deleted_at', null) : Promise.resolve({ data: [] }),
    conDescuento ? ctx.api.from('remu_config').select('periodo').eq('empresa_id', e).maybeSingle() : Promise.resolve({ data: null }),
    conTaller ? ctx.api.from('tal_vehiculos').select('id, patente, marca, modelo, terceros(razon_social, nombre_fantasia)').eq('empresa_id', e).is('deleted_at', null).order('patente') : Promise.resolve({ data: [] }),
    conTaller ? ctx.api.from('tal_ordenes').select('id, vehiculo_id').eq('empresa_id', e).not('estado', 'in', '(entregado,anulada)') : Promise.resolve({ data: [] }),
    conCot ? ctx.api.from('cot_grupos').select('id, titulo, patente, orden_id, cot_cotizaciones!inner(id, numero, cliente_nombre, estado, fecha, madre_id, deleted_at)')
      .eq('empresa_id', e).in('cot_cotizaciones.estado', ['borrador', 'enviada', 'aceptada']).is('cot_cotizaciones.deleted_at', null)
      .is('cot_cotizaciones.madre_id', null).gte('cot_cotizaciones.fecha', sumarDias(hoyISO(), -180)) : Promise.resolve({ data: [] }),
    ctx.api.from('fin_recurrentes').select('id, concepto, tercero_id').eq('empresa_id', e).eq('activo', true).order('concepto'),
    // Rendiciones (Costos 027): quiénes pueden rendir (vacío si la empresa no usa Remuneraciones)
    ctx.api.rpc('fin_rinden', { p_empresa: e }),
    // Color de cada cliente (el del calendario de Faenas) para elegir la faena en el calendario
    conFaenas ? ctx.api.from('ope_clientes').select('tercero_id, color').eq('empresa_id', e) : Promise.resolve({ data: [] }),
    ctx.api.rpc('es_equipo'),
  ]);
  const gruposCot = (cotGrupos.data ?? []).sort((a, b) => b.cot_cotizaciones.numero - a.cot_cotizaciones.numero);
  const mensual = remuCfg.data?.periodo === 'mensual';
  const volver = el('a', { class: 'volver', href: ctx.ruta(ctx.puede('costos', 'ver') ? 'costos.registros' : 'costos.bandeja') }, icono('volver', { tam: 16 }), ctx.puede('costos', 'ver') ? 'Gastos' : 'Bandeja');
  const categorias = base.categorias.filter((c) => c.activo && c.clase !== 'ingreso');
  if (!categorias.length) return el('section', { class: 'listado' }, volver, el('h1', {}, 'Primero crea una categoría de gasto en Categorías y centros'));
  const terceroPorRut = new Map((ruts.data ?? []).map((t) => [limpioRut(t.rut), t]));
  const propios = [ctx.empresa.rut];

  // Bandeja "Por cargar" (Costos 008): ?bandeja=<id> abre el documento ya subido; su archivo pasa a ser el del gasto
  // (no se sube de nuevo) y al registrar sigue con el siguiente pendiente.
  const idBandeja = ctx.params.bandeja ?? null;
  // Modo corto (2026-12-21, pedido de Enzo: ya no está Luisa para cargar la Bandeja): "Escanear documento" sube la foto y
  // abre esto con ?corto=1: lo leído ya puesto y solo lo necesario (quién lo pagó, faena, categoría). "Ver todo el detalle"
  // abre el lector completo con lo mismo (?rinde=, ?faena=). Los escaneados de esa vez van seguidos (sessionStorage isg.escaneo).
  const enEscaneo = ctx.params.corto === '1' && !!idBandeja;   // vino de Escanear documento: sigue con lo escaneado
  let corto = enEscaneo;   // "Más detalle" lo pasa al lector completo ahí mismo, sin volver a cargar ni leer
  const escaneo = (() => { try { return JSON.parse(sessionStorage.getItem('isg.escaneo') || '[]'); } catch { return []; } })();
  // Compra de una orden del taller (2026-11-12, desde Cobro de la orden): ?orden=<id> deja el gasto con la patente y
  // ligado a esa orden (Costos de este vehículo y margen) y al guardar vuelve a la orden
  const { data: deOrden } = conTaller && ctx.params.orden
    ? await ctx.api.from('tal_ordenes').select('id, numero, vehiculo_id, tal_vehiculos(patente)').eq('id', ctx.params.orden).eq('empresa_id', e).maybeSingle()
    : { data: null };
  // Desde la ventana de costos de una cotización: ?grupo=<id> deja la compra ligada a ese vehículo y vuelve a la cotización
  const deGrupo = ctx.params.grupo ? gruposCot.find((g) => g.id === ctx.params.grupo) ?? null : null;
  const pendientes = idBandeja ? (await pendientesBandeja(ctx)).data ?? [] : [];
  const deBandeja = pendientes.find((x) => x.id === idBandeja) ?? null;
  const otroPendiente = () => {
    // Modo corto: solo los documentos que se escanearon esa vez
    if (enEscaneo) return escaneo.map((id) => pendientes.find((x) => x.id === id)).find((x) => x && x !== deBandeja) ?? null;
    const i = pendientes.indexOf(deBandeja); return pendientes[i + 1] ?? pendientes.find((x) => x !== deBandeja) ?? null;
  };
  const irA = (registroId, siguiente) => {
    location.hash = deGrupo ? ctx.ruta('cotizaciones.editor', { id: deGrupo.cot_cotizaciones.id })
      : deOrden ? `${ctx.ruta('taller.orden', { id: deOrden.id })}`
      : !idBandeja ? ctx.ruta('costos.registro', { id: registroId })
      : siguiente ? ctx.ruta('costos.lector', { bandeja: siguiente.id, ...(enEscaneo ? { corto: '1' } : {}) })
      : enEscaneo && ctx.puede('costos', 'ver') ? ctx.ruta('costos.registros') : ctx.ruta('costos.bandeja');
  };
  if (idBandeja) { volver.replaceChildren(icono('volver', { tam: 16 }), 'Bandeja'); volver.setAttribute('href', ctx.ruta('costos.bandeja')); }
  if (deOrden) { volver.replaceChildren(icono('volver', { tam: 16 }), `Orden N° ${deOrden.numero}`); volver.setAttribute('href', ctx.ruta('taller.orden', { id: deOrden.id })); }
  if (deGrupo) { volver.replaceChildren(icono('volver', { tam: 16 }), `Cotización N° ${String(deGrupo.cot_cotizaciones.numero).padStart(6, '0')}`); volver.setAttribute('href', ctx.ruta('cotizaciones.editor', { id: deGrupo.cot_cotizaciones.id })); }

  const partes = [];     // { id, archivo, nombre, thumb, estado, ted, xml, texto, foto }
  let datos = { origen: {}, items: [] };
  const editados = new Set();
  let camara = null;

  // ---- 1. Documento: cámara, fotos o archivos
  const fotos = el('div', { class: 'lec-fotos' });
  const estado = el('div', {});
  const iaEstado = el('p', { class: 'texto-chico lec-ia', hidden: true });
  let ia = null; let tokIA = 0;
  const leerIA = async () => {
    // Fotos y PDF (2026-12-15: el PDF de una factura no pasaba por la IA y quedaba sin ítems). Con el XML del SII no hace falta.
    const conXml = partes.some((p) => p.xml || p.sinLeer || /\.xml$/i.test(p.nombre));
    const imgs = conXml ? [] : partes.filter((p) => p.archivo && (esImagen(p.archivo) || esPdf(p.archivo))).map((p) => p.archivo);
    ia = null;
    if (!imgs.length || !iaDisponible()) { iaEstado.hidden = true; return; }
    const t = ++tokIA; iaEstado.hidden = false; iaEstado.textContent = 'Leyendo el documento…';
    // Lo leído de un documento de la bandeja se guarda en la pestaña: volver a abrirlo no lo lee (ni lo cobra) de nuevo
    const clave = idBandeja && partes.length === 1 ? `isg.lec.ia.${idBandeja}` : null;
    try {
      let r = null;
      try { r = clave ? JSON.parse(sessionStorage.getItem(clave) ?? 'null') : null; } catch { r = null; }
      if (!r) {
        r = await leerArchivosConIA(ctx.api, { empresaId: e, modulo: 'costos', modo: 'compra', fuentes: imgs });
        try { if (clave) sessionStorage.setItem(clave, JSON.stringify({ datos: r.datos, modelo: r.modelo })); } catch { /* sin espacio */ }
      }
      if (t !== tokIA) return;
      // Corto (2026-12-21, Enzo: "mucho texto"): solo que se leyó; el comentario de la IA queda al pasar el mouse
      const nada = !r.datos || ['total', 'rut', 'fecha', 'folio'].every((k) => r.datos[k] == null || r.datos[k] === '');
      ia = r; iaEstado.textContent = nada ? 'No se pudo leer (foto borrosa o sin documento): completa a mano o sácala de nuevo.' : 'Leído. Revisa los montos antes de guardar.';
      iaEstado.title = [textoModelo(r), r.datos?.observaciones].filter(Boolean).join('. ');
      recombinar();
    } catch (err) { if (t === tokIA) { iaEstado.textContent = 'No se pudo leer: completa los datos a mano.'; iaEstado.title = err.message; } }
  };
  const aviso = (txt, tipo = 'pend') => estado.replaceChildren(txt ? el('p', { class: `aviso-bandeja lec-${tipo}` }, txt) : '');
  const pintarFotos = () => fotos.replaceChildren(...partes.map((p) => el('div', { class: 'lec-foto' },
    p.thumb ? el('img', { src: p.thumb, alt: p.nombre }) : el('span', { class: 'lec-doc' }, p.xml || /xml/i.test(p.nombre) ? 'XML' : 'PDF'),
    el('span', { class: 'lec-estado' }, p.estado),
    el('button', { type: 'button', class: 'boton-icono', 'aria-label': 'Quitar', onclick: () => { partes.splice(partes.indexOf(p), 1); pintarFotos(); recombinar(); leerIA(); } }, icono('cerrar', { tam: 14 })))));
  let cola = Promise.resolve();
  const agregar = (archivos, extra = {}) => {
    for (const a of archivos) {
      const p = { id: crypto.randomUUID(), archivo: a, nombre: a.name, estado: 'En cola', thumb: a.type.startsWith('image/') ? URL.createObjectURL(a) : null, ...extra };
      partes.push(p);
      if (extra.sinLeer) { p.estado = 'PDF del SII'; continue; }   // los datos salen de su XML
      cola = cola.then(async () => {
        if (!partes.includes(p)) return;
        try {
          const r = await leerParte(a, { propios, avance: (t) => { p.estado = t; pintarFotos(); } });
          Object.assign(p, r);
          if (r.foto && !p.thumb) p.thumb = URL.createObjectURL(r.foto);
          p.estado = r.xml ? 'XML leído' : r.ted ? 'Timbre y texto' : 'Texto leído';
        } catch (err) { p.estado = 'No se pudo leer'; p.error = err.message; }
        pintarFotos(); recombinar();
      });
    }
    pintarFotos(); formulario.hidden = false;
    aviso('Leyendo… la primera vez tarda un poco más (se descargan los lectores).');
    leerIA();
  };
  const inFoto = el('input', { type: 'file', accept: 'image/*', capture: 'environment', multiple: true, hidden: true });
  const inArch = el('input', { type: 'file', accept: 'image/*,application/pdf,.xml,text/xml,application/xml', multiple: true, hidden: true });
  inFoto.addEventListener('change', () => { agregar([...inFoto.files]); inFoto.value = ''; });
  inArch.addEventListener('change', () => { agregar([...inArch.files]); inArch.value = ''; });
  const video = el('video', { class: 'lec-video', playsinline: true, muted: true });
  const cajaCam = el('div', { class: 'lec-camara', hidden: true }, video,
    el('div', { class: 'lec-marco' }),
    el('div', { class: 'listado-acciones' }, boton('Cerrar cámara', { icono: 'cerrar', onclick: () => { camara?.detener(); cajaCam.hidden = true; aviso(''); } })));
  const escanear = async () => {
    cajaCam.hidden = false; aviso('Apunta al timbre (el código de barras grande) y mantén el teléfono quieto.');
    camara = await escanearCamara(video, (ted, blob) => {
      cajaCam.hidden = true;
      partes.push({ id: crypto.randomUUID(), archivo: new File([blob], 'timbre.jpg', { type: 'image/jpeg' }), nombre: 'timbre.jpg', thumb: URL.createObjectURL(blob), foto: blob, estado: 'Timbre leído', ted, texto: '' });
      pintarFotos(); formulario.hidden = false; recombinar();
      aviso('Timbre leído. Para completar neto e IVA, agrega una foto del documento completo.', 'ok');
    }, (msg) => { cajaCam.hidden = true; aviso(msg, 'mal'); });
  };

  // ---- 2. Revisar
  const campos = {};
  const tags = {};
  const ctl = (k, etiqueta, attrs = {}) => {
    const c = attrs.opciones
      ? el('select', { class: 'campo', id: `lec-${k}` }, attrs.opciones.map(([v, t]) => el('option', { value: v }, t)))
      : el('input', { class: `campo ${attrs.num ? 'campo-num' : ''}`, id: `lec-${k}`, type: attrs.tipo ?? 'text', inputmode: attrs.num ? 'numeric' : null });
    c.addEventListener('input', () => { editados.add(k); tags[k].hidden = true; revisarLuego(); });
    campos[k] = c; tags[k] = el('span', { class: 'chip', hidden: true });
    return el('div', { class: 'form-fila' }, el('label', { for: `lec-${k}` }, etiqueta, ' ', tags[k]), c);
  };
  const filaTipos = ctl('td', 'Tipo de documento', { opciones: [['', 'Elige…'], ...Object.entries(TIPOS_DTE).map(([k, t]) => [k, `${k !== '0' ? `${k} · ` : ''}${t}`])] });
  const proveedor = el('p', { class: 'texto-chico' });
  // Otro proveedor que el emisor (2026-11-27): ej.: la luz de Saesa pagada en Servipag se sube con el comprobante de Servipag
  const otroProv = el('select', { class: 'campo', id: 'lec-otro' }, el('option', { value: '' }, 'El emisor del documento'),
    base.terceros.filter((t) => t.tipo?.includes('proveedor')).map((t) => el('option', { value: t.id }, nombreTercero(t))));
  const filaOtro = el('div', { class: 'form-fila', style: 'display:none' }, el('label', { for: 'lec-otro' }, 'Proveedor del gasto'), otroProv,
    enlaceNuevoProveedor(ctx, (t) => {
      if (![...otroProv.options].some((o) => o.value === t.id)) otroProv.append(el('option', { value: t.id }, nombreTercero(t)));
      if (!base.terceros.some((x) => x.id === t.id)) base.terceros.push(t);
      otroProv.value = t.id; otroProv.dispatchEvent(new Event('change'));
    }));
  const abrirOtro = el('a', { href: '#', class: 'texto-chico', onclick: (ev) => { ev.preventDefault(); filaOtro.style.display = ''; abrirOtro.style.display = 'none'; } },
    '¿Es de otro proveedor? (ej.: la luz pagada en Servipag)');
  const categoria = el('select', { class: 'campo', id: 'lec-cat' }, categorias.map((c) => el('option', { value: c.id }, c.nombre)));
  // Entra a inventario: almacén y líneas editables (ítem del documento → producto, cantidad y costo)
  const catInv = categorias.find((c) => c.clase === 'inventario');
  const entraInv = el('input', { type: 'checkbox', class: 'interruptor', id: 'lec-inv' });
  const edInv = !CON_POSICIONES && conInv && invDatos.almacenes.length ? invMod.editorEntrada(ctx, invDatos) : null;
  const notaInv = el('p', { class: 'texto-suave texto-chico' });
  const cajaInv = el('div', { class: 'lec-inventario', hidden: true }, notaInv, edInv?.nodo);
  const pintarNotaInv = () => {
    const c = categorias.find((x) => x.id === categoria.value);
    notaInv.replaceChildren(c?.clase === 'inventario'
      ? `Categoría "${c.nombre}": es stock, su costo va al resultado cuando se usa (salida o baja), no al comprar.`
      : el('span', { class: 'texto-error' }, `Ojo: la categoría "${c?.nombre ?? ''}" va al resultado al comprar y además cuando se use del inventario (se contaría dos veces).${catInv ? ` Usa "${catInv.nombre}".` : ''}`));
  };
  const cargarInv = () => {
    if (!edInv || !entraInv.checked) return;
    if (!edInv.tocado) edInv.cargarItems(datos.items ?? []);
    const v = valores(); edInv.ponerNeto(v.neto ?? v.total);
  };
  entraInv.addEventListener('change', () => {
    cajaInv.hidden = !entraInv.checked;
    if (entraInv.checked && catInv && categorias.find((x) => x.id === categoria.value)?.clase !== 'inventario') categoria.value = catInv.id;
    pintarNotaInv(); cargarInv();
  });
  categoria.addEventListener('change', () => { if (entraInv.checked) pintarNotaInv(); });
  const centro = el('select', { class: 'campo', id: 'lec-cen' }, el('option', { value: '' }, 'Sin centro de costo'), base.centros.filter((c) => c.activo).map((c) => el('option', { value: c.id }, c.nombre)));
  const hoy = hoyISO();
  const aCuenta = el('select', { class: 'campo', id: 'lec-acu' }, opcionesACuenta(base).map(([v, t]) => el('option', { value: v }, t)));
  // Pago recurrente (Costos 017): se elige solo si el proveedor tiene uno; también a mano (arriendo, internet, luz…)
  const listaRec = recs.data ?? [];
  const recurrente = el('select', { class: 'campo', id: 'lec-rec' }, el('option', { value: '' }, 'No es un pago recurrente'), listaRec.map((x) => el('option', { value: x.id }, x.concepto)));
  let recTocado = false;
  recurrente.addEventListener('change', () => { recTocado = true; });
  // Propone el recurrente del proveedor del gasto (el elegido en "Proveedor del gasto" o el emisor)
  const elegirRecurrente = (emisor) => {
    if (recTocado) return;
    const id = otroProv.value || emisor?.id;
    const delProv = id ? listaRec.filter((x) => x.tercero_id === id) : [];
    recurrente.value = delProv.length === 1 ? delProv[0].id : '';
  };
  otroProv.addEventListener('change', () => { const v = valores(); elegirRecurrente(v.rut ? terceroPorRut.get(limpioRut(v.rut)) : null); });
  const exigirDestino = !!ctx.config?.exigir_destino;
  const destino = el('select', { class: 'campo', id: 'lec-dest' }, [['', 'Elige…'],
    ...(conTaller ? [['vehiculo', 'Un vehículo del taller (patente)']] : []),
    ...(conCot ? [['cotizacion', 'Una venta cotizada (equipamiento)']] : []),
    ['tercero', 'Un tercero, a su cuenta (ej.: D&P)'],
    ...(conFaenas ? [['faena', 'Una faena']] : []),
    ['general', 'Gasto general de la empresa']].map(([v, t]) => el('option', { value: v }, t)));
  // Faenas ordenadas por la fecha del documento: primero las de ese día (con días a elección, solo sus días), después
  // las de esa semana y al final las demás. Con una sola faena ese día, se propone sola (si nadie eligió otra).
  const faena = el('select', { class: 'campo', id: 'lec-fae' });
  // Color del cliente de la faena elegida (el del calendario de Faenas)
  const colorCliente = new Map((coloresCli.data ?? []).map((c) => [c.tercero_id, c.color]));
  const marcaFaena = el('span', { class: 'lec-faena-color' });
  const pintarFaena = () => {
    const f = (faenas.data ?? []).find((x) => x.id === faena.value);
    marcaFaena.style.background = f ? colorCliente.get(f.tercero_id) || 'var(--texto-suave)' : 'transparent';
  };
  faena.addEventListener('change', pintarFaena);
  let faenaTocada = !!ctx.params.faena;
  faena.addEventListener('change', () => { faenaTocada = true; });
  const enDia = (f, d) => f.fecha_inicio <= d && f.fecha_fin >= d && (!f.dias?.length || f.dias.includes(d));
  const textoFaena = (f) => [`${fechaLarga(f.fecha_inicio)}${f.fecha_fin > f.fecha_inicio ? ` al ${fechaLarga(f.fecha_fin)}` : ''}`, f.titulo,
    f.terceros?.nombre_fantasia || f.terceros?.razon_social].filter(Boolean).join(' · ');
  const ordenarFaenas = (fecha) => {
    const d = fecha || hoy; const valor = faena.value;
    const lun = lunesDe(d); const dom = sumarDias(lun, 6);
    const todas = faenas.data ?? [];
    const delDia = todas.filter((f) => enDia(f, d));
    const semana = todas.filter((f) => !delDia.includes(f) && f.fecha_inicio <= dom && f.fecha_fin >= lun);
    const otras = todas.filter((f) => !delDia.includes(f) && !semana.includes(f));
    const grupo = (t, l) => (l.length ? el('optgroup', { label: t }, l.map((f) => el('option', { value: f.id }, textoFaena(f)))) : null);
    faena.replaceChildren(el('option', { value: '' }, 'Sin faena (gasto general)'),
      ...[grupo(`Faenas del ${fechaLarga(d)}`, delDia), grupo('Esa semana', semana), grupo('Otras', otras)].filter(Boolean));
    faena.value = faenaTocada ? valor : delDia.length === 1 ? delDia[0].id : '';
    pintarFaena();
  };
  ordenarFaenas(hoy);
  if (ctx.params.faena) { faena.value = ctx.params.faena; pintarFaena(); }
  // ¿Quién lo pagó? (Costos 027): la empresa o un trabajador con su plata, que lo rinde: la base le carga la devolución
  // en Remuneraciones (semana o mes de la boleta)
  const listaRinden = rinden.data ?? [];
  const nombreCorto = (n) => { const p = n.split(' '); return p.length > 2 ? `${p[0]} ${p[p.length - 2]}` : n; };
  // Lista completa solo para el equipo de ISgestión (Enzo, que sube documentos de otros). Los demás, administradores
  // incluidos (Jorge, Cristopher, Ignacio), ven La empresa y su nombre, y buscan a otro trabajador escribiendo: la lista
  // no se les muestra entera (2026-12-21, pedido de Enzo: lo normal es que pague la empresa).
  const listaCompleta = equipo.data === true;
  const textoRinde = (x) => `${x.soy_yo ? 'Yo, ' : ''}${nombreCorto(x.nombre)} (lo rinde)${x.cargo ? ` · ${x.cargo}` : ''}`;
  const quien = el('select', { class: 'campo', id: 'lec-quien', 'data-nativo': '' });
  const buscarOtro = el('input', { class: 'campo', id: 'lec-quien-otro', type: 'search', placeholder: 'Escribe el nombre del trabajador…', hidden: true, autocomplete: 'off' });
  const sugerencias = el('div', { class: 'lec-quien-sug', hidden: true });
  let otroElegido = null;
  const pintarOpciones = () => {
    const valor = quien.value;
    const visibles = listaCompleta ? [...listaRinden].sort((a, b) => Number(b.soy_yo) - Number(a.soy_yo))
      : listaRinden.filter((x) => x.soy_yo || x.persona_id === otroElegido);
    quien.replaceChildren(el('option', { value: '' }, 'La empresa'), ...visibles.map((x) => el('option', { value: x.persona_id }, textoRinde(x))),
      listaCompleta ? null : el('option', { value: '__otro' }, 'Otro trabajador (buscar)…'));
    quien.value = valor && [...quien.options].some((o) => o.value === valor) ? valor : '';
  };
  pintarOpciones();
  const normal = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  buscarOtro.addEventListener('input', () => {
    const q = normal(buscarOtro.value.trim());
    const hay = q.length < 2 ? [] : listaRinden.filter((x) => !x.soy_yo && normal(x.nombre).includes(q)).slice(0, 6);
    sugerencias.hidden = !hay.length;
    sugerencias.replaceChildren(...hay.map((x) => el('button', { type: 'button', class: 'lec-quien-op', onclick: () => {
      otroElegido = x.persona_id; buscarOtro.hidden = true; sugerencias.hidden = true; buscarOtro.value = '';
      pintarOpciones(); quien.value = x.persona_id; quien.dispatchEvent(new Event('change'));
    } }, x.nombre, x.cargo ? el('span', { class: 'texto-suave texto-chico' }, ` · ${x.cargo}`) : null)));
  });
  quien.addEventListener('change', () => {
    if (quien.value !== '__otro') return;
    quien.value = ''; buscarOtro.hidden = false; buscarOtro.focus();
  });
  if (ctx.params.rinde && listaRinden.some((x) => x.persona_id === ctx.params.rinde)) { otroElegido = ctx.params.rinde; pintarOpciones(); quien.value = ctx.params.rinde; }
  const notaQuien = el('p', { class: 'texto-suave texto-chico' });
  const pintarQuien = () => {
    const x = listaRinden.find((r) => r.persona_id === quien.value);
    notaQuien.textContent = x ? `Se le devuelve a ${nombreCorto(x.nombre)} con su pago en Remuneraciones (${conDescuento ? (mensual ? 'mes' : 'semana') : 'período'} de la boleta). El gasto queda pagado y en su faena.` : '';
  };
  // Vehículo del taller: el gasto queda con su patente y, si tiene una sola orden abierta, ligado a esa orden
  const vehiculo = el('select', { class: 'campo', id: 'lec-veh' }, el('option', { value: '' }, 'Sin vehículo'),
    (vehiculos.data ?? []).map((x) => el('option', { value: x.id }, [x.patente, [x.marca, x.modelo].filter(Boolean).join(' '), x.terceros?.nombre_fantasia || x.terceros?.razon_social].filter(Boolean).join(' · '))));
  const nCot = (n) => String(n).padStart(6, '0');
  const cotizacion = el('select', { class: 'campo', id: 'lec-cot' }, el('option', { value: '' }, 'Sin cotización'),
    gruposCot.map((g) => el('option', { value: g.id }, [`N° ${nCot(g.cot_cotizaciones.numero)}`, g.titulo, g.patente, g.cot_cotizaciones.cliente_nombre].filter(Boolean).join(' · '))));
  const concepto = el('input', { class: 'campo', id: 'lec-con', placeholder: 'Se completa con el proveedor y el documento' });
  const pagado = el('input', { type: 'checkbox', id: 'lec-pag' });
  let pagadoTocado = false;
  pagado.addEventListener('change', () => { pagadoTocado = true; });
  // (Costos 015) Comprobante de pago que espera la factura del proveedor
  const esperaFactura = el('input', { type: 'checkbox', id: 'lec-espera' });
  // Descuento a un trabajador (compra a su cuenta)
  const descontar = el('input', { type: 'checkbox', class: 'interruptor', id: 'lec-desc' });
  const trabajador = el('select', { class: 'campo', id: 'lec-trab', disabled: true }, el('option', { value: '' }, 'Elige el trabajador…'),
    (personas.data ?? []).map((p) => [p.persona_id, [p.personas?.nombres, p.personas?.apellido_paterno, p.personas?.apellido_materno].filter(Boolean).join(' ')])
      .sort((a, b) => a[1].localeCompare(b[1])).map(([id, n]) => el('option', { value: id }, n)));
  descontar.addEventListener('change', () => { trabajador.disabled = !descontar.checked; if (descontar.checked) trabajador.focus(); });
  const cuadre = el('div', {});

  // ---- Posiciones: cada ítem con su destino
  let bloque = null; let pos = null; let provCat = null; let catTocada = false;
  categoria.addEventListener('change', () => { catTocada = true; });
  // Categoría propuesta: la del último gasto de ese proveedor
  const proponerCategoria = async (id) => {
    if ((!pos && !corto) || !id || id === provCat || deGrupo) return;
    provCat = id;
    const { data } = await ctx.api.from('fin_registros').select('categoria_id, fin_categorias!inner(clase)').eq('empresa_id', e).eq('tercero_id', id).eq('tipo', 'gasto')
      .is('deleted_at', null).neq('fin_categorias.clase', 'inventario').order('created_at', { ascending: false }).limit(1);
    if (provCat !== id || !data?.[0]) return;
    if (pos && !corto) pos.proponerCategoria(data[0].categoria_id);
    else if (!catTocada && categorias.some((c) => c.id === data[0].categoria_id)) categoria.value = data[0].categoria_id;
  };
  const conCuentaPos = CON_POSICIONES ? await tercerosConCuenta(ctx) : null;
  // (Al pasar de Cargar documento a Más detalle se vuelve a armar con lo elegido: destino y categoría)
  const crearBloque = (catInicial = '') => {
    const lista = destinosPosiciones({ almacenes: invDatos?.almacenes ?? [], vehiculos: vehiculos.data ?? [], ordenes: ordenes.data ?? [], gruposCot, faenas: faenas.data ?? [], terceros: base.terceros, conCuenta: conCuentaPos, deOrden });
    const eq = deGrupo ? categorias.find((c) => c.nombre === 'Equipamiento para venta') : null;
    const elegido = exigirDestino && destino?.value === 'vehiculo' && vehiculo?.value ? `veh:${vehiculo.value}`
      : exigirDestino && destino?.value === 'cotizacion' && cotizacion?.value ? `cot:${cotizacion.value}` : null;
    const inicial = deOrden ? `veh:${deOrden.vehiculo_id}` : deGrupo ? `cot:${deGrupo.id}` : elegido ?? (faena.value ? `fae:${faena.value}` : exigirDestino ? null : 'general');
    bloque = bloquePosiciones(ctx, { destinos: lista, categorias, categoriaInicial: eq?.id ?? catInicial, destinoInicial: lista.find((x) => x.id === inicial) ?? null, inv: invMod ? { mod: invMod, datos: invDatos } : null });
    pos = bloque.pos;
  };
  if (CON_POSICIONES) crearBloque();
  const detalle = el('tbody');
  const textoLeido = el('pre', { class: 'lec-texto' });

  const recombinar = () => {
    datos = combinar(partes, propios); ivaCalculado = false;
    // IA: manda sobre el texto de la foto (no sobre el timbre ni el XML)
    if (ia?.datos) {
      const d = ia.datos;
      const m = { td: d.tipo == null ? null : Number(d.tipo), folio: d.folio ? String(d.folio) : null, fecha: fechaIA(d.fecha), rut: d.rut ? limpioRut(d.rut) : null, razon: d.razon || null,
        neto: numIA(d.neto), iva: numIA(d.iva), otros: numIA(d.otros), total: numIA(d.total) };
      for (const [k, v] of Object.entries(m)) if (v != null && v !== '' && !['timbre', 'xml'].includes(datos.origen[k])) { datos[k] = v; datos.origen[k] = 'ia'; }
      // El timbre solo trae el nombre del primer ítem, sin monto: el detalle es el que leyó la IA
      if (!datos.items?.some((i) => i.monto > 0) && Array.isArray(d.items) && d.items.length) datos.items = d.items.map((i) => ({ nombre: i.descripcion, cant: i.cantidad, monto: numIA(i.total) }));
      if (!pagadoTocado && pagadoAlComprar(d)) pagado.checked = true;
    }
    for (const k of CAMPOS_DTE) {
      if (!editados.has(k)) { const v = datos[k]; campos[k].value = v == null ? '' : k === 'rut' ? fmtRut(v) : String(v); }
      const o = editados.has(k) ? null : datos.origen[k];
      tags[k].hidden = !o; if (o) { tags[k].textContent = ETIQUETA[o][0]; tags[k].className = `chip ${ETIQUETA[o][1]}`; }
    }
    detalle.replaceChildren(...(datos.items?.length ? datos.items.map((l) => el('tr', {}, el('td', {}, l.nombre ?? ''), el('td', { class: 'num' }, l.cant ?? ''), el('td', { class: 'num' }, l.precio != null ? dinero(l.precio) : ''), el('td', { class: 'num' }, l.monto != null ? dinero(l.monto) : '')))
      : [el('tr', {}, el('td', { colspan: 4, class: 'tabla-vacia' }, 'El detalle de ítems solo viene en el XML.'))]));
    textoLeido.textContent = datos.texto || '';
    cargarInv();
    calcularIva();
    if (pos) { const v = valores(); pos.cargar(datos.items, v, docTipoDe(v.td) === 'factura'); }
    const leyendo = partes.some((p) => /Buscando|Leyendo|cola/.test(p.estado));
    if (corto) aviso(leyendo ? 'Leyendo…' : '');   // modo corto: una sola línea, la de la lectura (Enzo: "mucho texto")
    else if (leyendo) aviso('Leyendo… la primera vez tarda un poco más (se descargan los lectores).');
    else if (partes.length && Object.values(datos.origen).includes('ocr')) aviso('Listo. Revisa los datos marcados con "Revisar": salen del texto de la foto y pueden tener errores. Si el documento es largo, agrega otra foto.');
    else if (partes.length) aviso(`Listo: datos leídos ${datos.origen.total === 'xml' ? 'del XML' : 'del timbre electrónico'}.`, 'ok');
    revisar();
  };
  const valores = () => ({
    td: campos.td.value === '' ? null : Number(campos.td.value), folio: campos.folio.value.trim() || null, fecha: campos.fecha.value || null,
    rut: campos.rut.value.trim() || null, razon: campos.razon.value.trim() || null,
    neto: num(campos.neto.value), iva: num(campos.iva.value), exento: num(campos.exento.value), otros: num(campos.otros.value), total: num(campos.total.value),
  });
  let duplicado = null;
  // Posibles duplicados (2026-11-18, pedido de Enzo): del mismo proveedor (RUT del documento o ficha) con el mismo
  // total cerca de la fecha, o el mismo N° aunque esté anotado con otro tipo de documento. No impide guardar: avisa y
  // pide tocar Guardar otra vez.
  let parecidos = [];
  let confirmado = '';
  const buscarParecidos = async (v) => {
    if (!v.rut || (!v.total && !v.folio)) return [];
    const t = terceroPorRut.get(limpioRut(v.rut));
    const quien = [`dte->>rut.eq.${fmtRut(v.rut)}`, t ? `tercero_id.eq.${t.id}` : null].filter(Boolean).join(',');
    let q = ctx.api.from('fin_registros').select('id, concepto, fecha, total, doc_total, doc_tipo, doc_numero, dte').eq('empresa_id', e).is('deleted_at', null).is('parte_de', null).eq('tipo', 'gasto').or(quien).limit(50);
    if (v.fecha) q = q.gte('fecha', sumarDias(v.fecha, -60)).lte('fecha', sumarDias(v.fecha, 60));
    const { data } = await q;
    const sinCeros = (x) => String(x ?? '').replace(/\D/g, '').replace(/^0+/, '');
    // Dos facturas del SII con distinto N° son dos compras, aunque el monto sea el mismo (en una foto el N° puede estar mal leído)
    const otraDelSii = (r) => deBandeja?.origen === 'sii' && r.dte?.origen === 'xml' && v.folio && r.dte.folio && sinCeros(r.dte.folio) !== sinCeros(v.folio);
    return (data ?? []).filter((r) => !otraDelSii(r)).filter((r) => (v.folio && [r.doc_numero, r.dte?.folio].some((n) => n && sinCeros(n) === sinCeros(v.folio)))
      || (v.total && Number(r.doc_total ?? r.total) === v.total && (!v.fecha || Math.abs(new Date(r.fecha) - new Date(v.fecha)) <= 45 * 864e5)));
  };
  // Factura con el total escrito a mano: neto e IVA se calculan (si nadie los escribió), para no guardarla sin IVA
  let ivaCalculado = false;
  const calcularIva = () => {
    const x = valores();
    if (x.td !== 33 || !x.total || x.exento || x.otros || editados.has('neto') || editados.has('iva') || !(ivaCalculado || (x.neto == null && x.iva == null))) return;
    ivaCalculado = true; const neto = Math.round(x.total / 1.19);
    for (const [k, n] of [['neto', neto], ['iva', x.total - neto]]) { campos[k].value = String(n); tags[k].hidden = false; tags[k].textContent = ETIQUETA.calc[0]; tags[k].className = `chip ${ETIQUETA.calc[1]}`; }
  };
  let fechaFaenas = hoy;
  // Fluidez (2026-12-21, Enzo: "falta fluidez"): al escribir se revisa cuando se deja de teclear, no con cada tecla
  // (cada revisión consulta duplicados y la categoría del proveedor); una revisión vieja no pisa a una nueva
  let tRevisar = null; let tokRev = 0;
  const revisarLuego = () => { clearTimeout(tRevisar); tRevisar = setTimeout(() => { tRevisar = null; revisar(); }, 350); };
  const revisar = async () => {
    clearTimeout(tRevisar); tRevisar = null; const tok = ++tokRev;
    calcularIva();
    const v = valores();
    if (conFaenas && (v.fecha || hoy) !== fechaFaenas) { fechaFaenas = v.fecha || hoy; ordenarFaenas(fechaFaenas); }
    pos?.montos(v, docTipoDe(v.td) === 'factura');
    const t = v.rut ? terceroPorRut.get(limpioRut(v.rut)) : null;
    elegirRecurrente(t); proponerCategoria(otroProv.value || t?.id);
    proveedor.replaceChildren(v.rut ? (t ? el('span', {}, icono('check', { tam: 14 }), ` Proveedor: ${nombreTercero(t)}`) : el('span', { class: 'texto-suave' }, ctx.puede('terceros', 'crear') ? 'Proveedor nuevo: se crea en Clientes y proveedores al guardar.' : 'Proveedor no registrado: se guarda sin proveedor.')) : '');
    if (!concepto.dataset.editado) concepto.value = [v.razon ?? (t ? nombreTercero(t) : null), v.td != null ? `${(TIPOS_DTE[v.td] ?? 'Documento').replace(' electrónica', '')}${v.folio ? ` N° ${v.folio}` : ''}` : null].filter(Boolean).join(' · ');
    const avisos = validar(v);
    campos.rut.classList.toggle('campo-error', !!v.rut && !rutValido(v.rut));
    duplicado = null;
    if (v.rut && v.folio && v.td != null) {
      const { data } = await ctx.api.from('fin_registros').select('id, concepto').eq('empresa_id', e).is('deleted_at', null)
        .eq('dte->>rut', fmtRut(v.rut)).eq('dte->>folio', v.folio).eq('dte->>td', String(v.td)).limit(1);
      duplicado = data?.[0] ?? null;
      if (duplicado) avisos.push('Este documento ya está registrado (mismo emisor, tipo y folio).');
    }
    parecidos = duplicado ? [] : await buscarParecidos(v);
    if (tok !== tokRev) return;
    if (parecidos.length) avisos.push(`Posible duplicado: ya hay ${parecidos.length === 1 ? 'un gasto' : `${parecidos.length} gastos`} de este proveedor con el mismo total o el mismo N°.`);
    if (v.total == null && partes.length && !partes.some((p) => /Buscando|Leyendo|cola/.test(p.estado))) avisos.push('No se encontró el total: escríbelo a mano.');
    cuadre.replaceChildren(avisos.length ? el('p', { class: 'aviso-bandeja lec-mal' }, avisos.join(' ')) : v.total != null ? el('p', { class: 'aviso-bandeja lec-ok' }, icono('check', { tam: 16 }), 'Montos y RUT cuadran.') : '');
    if (duplicado) cuadre.append(el('a', { href: ctx.ruta('costos.registro', { id: duplicado.id }) }, `Ver el registro: ${duplicado.concepto}`));
    if (parecidos.length) cuadre.append(el('ul', { class: 'lec-parecidos' }, parecidos.map((r) => el('li', {},
      el('a', { href: ctx.ruta('costos.registro', { id: r.id }), target: '_blank', rel: 'noopener' }, r.concepto),
      ` · ${fechaLarga(r.fecha)} · ${dinero(r.doc_total ?? r.total)} · ${r.doc_numero ? `N° ${r.doc_numero}` : 'sin N°'}`))));
  };
  concepto.addEventListener('input', () => { concepto.dataset.editado = '1'; });

  // ---- Guardar
  const guardar = async (ev) => {
    const b = ev.currentTarget;
    if (partes.some((p) => /Buscando|Leyendo|cola/.test(p.estado))) { avisar('Espera a que terminen de leerse los archivos.', 'error'); return; }
    if (tRevisar) { tRevisar = null; await revisar(); }   // lo último que se escribió, revisado (duplicados) antes de guardar
    const v = valores();
    if (!v.total || v.total <= 0) { avisar('Falta el total.', 'error'); return; }
    if (duplicado) { avisar('Este documento ya está registrado.', 'error'); return; }
    const clave = parecidos.map((r) => r.id).join();
    if (parecidos.length && confirmado !== clave) {
      confirmado = clave;
      avisar('Posible duplicado: revisa la lista bajo los montos. Si es otro documento, toca Guardar otra vez.', 'error');
      cuadre.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    if (!concepto.value.trim()) { avisar('Escribe el concepto.', 'error'); return; }
    let reparto = null;
    const usarBloque = !!bloque && !corto;   // modo corto: un solo destino (faena o el que pida exigir_destino)
    if (usarBloque) { try { reparto = bloque.partes(concepto.value.trim()); } catch (err) { avisar(err.message, 'error'); return; } }
    // Lo que entra a inventario va al almacén: no se pide a qué va
    if (!usarBloque && exigirDestino && !(edInv && entraInv.checked)) {
      const d = destino.value;
      const falta = !d ? 'Elige a qué va este gasto.' : d === 'vehiculo' && !vehiculo.value ? 'Elige el vehículo (patente).'
        : d === 'tercero' && !aCuenta.value ? 'Elige el tercero.' : d === 'faena' && !faena.value ? 'Elige la faena.'
        : d === 'cotizacion' && !cotizacion.value ? 'Elige la cotización.' : null;
      if (falta) { avisar(falta, 'error'); destino.focus(); return; }
    }
    // Lo que cobra el mismo proveedor no es una compra a su cuenta (se le descontaría en vez de sumarse)
    const provElegido = otroProv.value || (v.rut ? terceroPorRut.get(limpioRut(v.rut))?.id : null);
    if (provElegido && (usarBloque ? reparto.some((x) => x.a_cuenta_de === provElegido) : aCuenta.value === provElegido)) { avisar('El tercero es el mismo proveedor que cobra. "A cuenta de un tercero" es para lo que compramos nosotros y le descontamos: elige otro destino.', 'error'); if (!usarBloque) destino.focus(); return; }
    if (quien.value && descontar.checked && trabajador.value === quien.value) { avisar('No se puede rendir y descontar a la misma persona.', 'error'); return; }
    if (descontar.checked && !trabajador.value) { avisar('Elige a qué trabajador se le descuenta.', 'error'); return; }
    let aInventario = null;
    if (edInv && entraInv.checked) { try { aInventario = edInv.valores(); } catch (err) { avisar(err.message, 'error'); cajaInv.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; } }
    b.disabled = true; b.classList.add('cargando');
    const subidas = [];   // archivos subidos ahora (se borran si falla)
    const rutas = [];     // todos los del gasto, en orden (incluye el de la bandeja, que ya estaba subido)
    try {
      // Proveedor por RUT (si no existe y se puede, se crea)
      let tercero = otroProv.value ? (base.terceros.find((x) => x.id === otroProv.value) ?? { id: otroProv.value })
        : v.rut ? terceroPorRut.get(limpioRut(v.rut)) ?? null : null;
      if (!tercero && v.rut && rutValido(v.rut) && ctx.puede('terceros', 'crear')) {
        const { data, error } = await ctx.api.from('terceros').insert({ empresa_id: e, rut: `${limpioRut(v.rut).slice(0, -1)}-${limpioRut(v.rut).slice(-1)}`, razon_social: v.razon || fmtRut(v.rut), tipo: ['proveedor'] }).select('id, rut, razon_social, nombre_fantasia, tipo').single();
        if (error) throw new Error(`No se pudo crear el proveedor: ${error.message}`);
        tercero = data; terceroPorRut.set(limpioRut(v.rut), data);
      }
      // Fotos y XML: el primero es el archivo principal, el resto va a adjuntos
      for (const p of partes) {
        if (p.ruta) { rutas.push(p.ruta); continue; }
        const esXml = /\.xml$/i.test(p.nombre);
        const blob = esXml ? p.archivo : await aJPEG(p.foto ?? p.archivo, 1800);
        const archivo = new File([blob], esXml ? p.nombre : `${p.nombre.replace(/\.\w+$/, '')}.jpg`, { type: esXml ? 'text/xml' : 'image/jpeg' });
        const r = (await subirArchivo(ctx.api, { empresaId: e, modulo: 'costos', archivo, tabla: 'fin_registros' })).ruta;
        subidas.push(r); rutas.push(r);
      }
      const o = datos.origen.total;
      const origen = editados.has('total') ? 'manual' : o === 'timbre' ? 'timbre' : o === 'xml' ? 'xml' : o === 'ocr' ? 'ocr' : o === 'ia' ? 'ia' : 'manual';
      const doc = docTipoDe(v.td);
      const grp = gruposCot.find((g) => g.id === cotizacion.value) ?? null;
      const veh = (vehiculos.data ?? []).find((x) => x.id === vehiculo.value);
      const abiertas = veh ? (ordenes.data ?? []).filter((x) => x.vehiculo_id === veh.id) : [];
      const iva = doc === 'factura' ? v.iva ?? 0 : 0;
      const gasto = {
        empresa_id: e, tipo: 'gasto', fecha: v.fecha || hoyISO(), concepto: concepto.value.trim(), categoria_id: categoria.value, centro_id: centro.value || null,
        tercero_id: tercero?.id ?? null, doc_tipo: doc, doc_numero: v.folio, total: v.total, neto: v.total - iva, iva,
        // Boleta o ticket: pagado al comprar (salvo que se desmarque a mano); factura: por pagar
        // Rendido: lo pagó el trabajador (se le devuelve en Remuneraciones), así que el proveedor ya está pagado
        ...(!ctx.puede('costos', 'editar') ? { estado_pago: 'pendiente' } : quien.value || (pagadoTocado ? pagado.checked : pagado.checked || doc !== 'factura') ? { estado_pago: 'pagado', fecha_pago: v.fecha || hoyISO() } : { estado_pago: 'listo' }),
        rinde_persona_id: quien.value || null, archivo: rutas[0] ?? null, adjuntos: rutas.slice(1), faena_id: faena.value || null, a_cuenta_de: aCuenta.value || null,
        patente: veh?.patente ?? grp?.patente ?? null, orden_id: deOrden && veh?.id === deOrden.vehiculo_id ? deOrden.id : abiertas.length === 1 ? abiertas[0].id : grp?.orden_id ?? null,
        cot_grupo_id: grp?.id ?? null,
        dte: { ...v, rut: v.rut ? fmtRut(v.rut) : null, td: v.td == null ? null : String(v.td), items: (usarBloque ? pos?.corregidos() : null) ?? datos.items ?? [], origen },
        espera_factura: doc !== 'factura' && esperaFactura.checked,
        ...(recTocado && recurrente.value ? { recurrente_id: recurrente.value } : {}),   // sin tocar: la base lo liga sola (y no choca si el mes ya tiene uno)
      };
      // Con posiciones: el gasto, sus partes y la entrada al inventario quedan en un solo paso (o no queda nada)
      const r = reparto ? await ctx.api.rpc('fin_registrar_repartido', { p_datos: gasto, p_partes: reparto }) : await ctx.api.from('fin_registros').insert(gasto).select('id').single();
      const { error } = r; const data = reparto ? { id: r.data } : r.data;
      if (error) throw new Error(error.code === '23505' ? 'Este documento ya estaba registrado (mismo emisor, tipo y folio).' : error.message);
      if (aInventario) {
        const { error: ei } = await ctx.api.rpc('inv_entrada_de_gasto', { p_registro: data.id, p_almacen: aInventario.almacen, p_lineas: aInventario.lineas });
        if (ei) {
          if (deBandeja) await ctx.api.from('fin_bandeja').update({ estado: 'registrado', registro_id: data.id }).eq('id', deBandeja.id);
          avisar(`Gasto registrado, pero no entró al inventario: ${ei.message}. Pásalo desde el gasto.`, 'error');
          location.hash = ctx.ruta('costos.registro', { id: data.id }); return;
        }
      }
      // Bandeja: el documento queda registrado y se sigue con el siguiente
      let siguiente = null; let nota = '';
      if (deBandeja) {
        const { error: eb } = await ctx.api.from('fin_bandeja').update({ estado: 'registrado', registro_id: data.id }).eq('id', deBandeja.id);
        if (eb) avisar(`Gasto registrado, pero no se pudo sacar de la bandeja: ${eb.message}`, 'error');
        siguiente = otroPendiente();
        const quedan = pendientes.length - 1;
        nota = quedan ? ` Quedan ${quedan} por cargar.` : ' La bandeja quedó vacía.';
      }
      if (descontar.checked) {
        const fecha = v.fecha || hoyISO();
        const { error: e2 } = await ctx.api.from('remu_items').insert({
          empresa_id: e, persona_id: trabajador.value, tipo: 'descuento', concepto: `Descuento: ${concepto.value.trim()}`.slice(0, 200), monto: v.total,
          origen_id: data.id, ...(mensual ? { mes: fecha.slice(0, 7) } : { semana: lunesDe(fecha) }),
        });
        if (e2) { avisar(`Gasto registrado, pero no se pudo cargar el descuento: ${e2.message}`, 'error'); location.hash = ctx.ruta('costos.registro', { id: data.id }); return; }
        avisar(`Gasto registrado y descuento de ${dinero(v.total)} cargado en Remuneraciones (${mensual ? 'mes' : 'semana'} del documento).${nota}`);
        irA(data.id, siguiente);
        return;
      }
      const rindio = listaRinden.find((x) => x.persona_id === quien.value);
      if (rindio) nota = ` La devolución de ${dinero(v.total)} quedó a nombre de ${nombreCorto(rindio.nombre)} en Remuneraciones.${nota}`;
      avisar(`Gasto registrado${reparto?.length > 1 ? ` y repartido en ${reparto.length} destinos` : ' desde el documento'}${aInventario || reparto?.some((x) => x.almacen_id) ? '; la compra entró al inventario' : ''}.${nota}`);
      irA(data.id, siguiente);
    } catch (err) {
      for (const r of subidas) await almacen(ctx.api).remove([r]).catch(() => {});
      avisar(err.message, 'error'); b.disabled = false; b.classList.remove('cargando');
    }
  };

  const fila = (etq, c) => el('div', { class: 'form-fila' }, el('label', { for: c.id }, etq), c);
  // ¿A qué va? (opción del módulo exigir_destino): muestra solo el campo que corresponde y lo pide al guardar
  const filaVehiculo = fila(exigirDestino ? 'Vehículo (patente · cliente)' : 'Vehículo (opcional)', vehiculo);
  const filaACuenta = fila(exigirDestino ? 'Tercero (a su cuenta)' : '¿Por cuenta de un tercero?', aCuenta);
  // Faena en el calendario (2026-12-21, pedido de Enzo): la semana de la boleta con los trabajos en el color de su cliente
  const botonCal = boton('Calendario', { icono: 'calendario', title: 'Elegir la faena en el calendario de la semana de la boleta', onclick: async () => {
    const id = await elegirFaena({ faenas: faenas.data ?? [], colores: colorCliente, fecha: campos.fecha.value || hoy, actual: faena.value });
    if (id == null) return;
    faena.value = id; faenaTocada = true; faena.dispatchEvent(new Event('change'));
  } });
  const filaFaena = el('div', { class: 'form-fila' }, el('label', { for: 'lec-fae' }, 'Faena'), el('div', { class: 'lec-faena' }, marcaFaena, faena, botonCal));
  const filaCot = fila(exigirDestino ? 'Cotización (N° · vehículo · cliente)' : '¿Es para una venta cotizada?', cotizacion);
  const mostrarDestino = () => {
    if (!exigirDestino) return;
    const d = destino.value;
    filaVehiculo.hidden = d !== 'vehiculo'; filaACuenta.hidden = d !== 'tercero'; filaFaena.hidden = d !== 'faena'; filaCot.hidden = d !== 'cotizacion';
  };
  destino.addEventListener('change', () => {
    // Solo queda el dato del destino elegido
    if (destino.value !== 'vehiculo') vehiculo.value = '';
    if (destino.value !== 'tercero') aCuenta.value = '';
    if (destino.value !== 'faena') faena.value = '';
    if (destino.value !== 'cotizacion') cotizacion.value = '';
    mostrarDestino();
  });
  // Desde una orden: va a su vehículo (se puede cambiar)
  if (deOrden) { if (exigirDestino) destino.value = 'vehiculo'; vehiculo.value = deOrden.vehiculo_id; }
  if (deGrupo) {
    if (exigirDestino) destino.value = 'cotizacion';
    cotizacion.value = deGrupo.id;
    const eq = categorias.find((c) => c.nombre === 'Equipamiento para venta');
    if (eq) categoria.value = eq.id;
  }
  mostrarDestino();
  quien.addEventListener('change', () => { pintarQuien(); if (quien.value && quien.value !== '__otro') pagado.checked = true; });
  pintarQuien();
  // Campos del documento (cada uno una vez: el modo corto y el completo los ordenan distinto)
  const fFolio = ctl('folio', 'N° (folio)', { num: true }); const fFecha = ctl('fecha', 'Fecha', { tipo: 'date' });
  const fRut = ctl('rut', 'RUT del emisor'); const fRazon = ctl('razon', 'Razón social');
  const fNeto = ctl('neto', 'Neto', { num: true }); const fIva = ctl('iva', 'IVA', { num: true }); const fExento = ctl('exento', 'Exento', { num: true });
  const fOtros = ctl('otros', 'Otros impuestos', { num: true }); const fTotal = ctl('total', 'Total', { num: true });
  const filaQuien = listaRinden.length ? el('div', { class: 'form-fila' }, el('label', { for: 'lec-quien' }, '¿Quién lo pagó?'), quien, buscarOtro, sugerencias, notaQuien) : null;
  const casillaPagado = el('label', { class: 'casilla' }, pagado, 'Ya está pagado (boletas y tickets quedan pagados solos; la factura queda por pagar)');
  // Más detalle (2026-12-21, Enzo: "voy a detalle y carga de nuevo"): pasa al lector completo ahí mismo, con lo leído y lo
  // elegido, sin navegar ni volver a leer; las posiciones parten con la faena y la categoría elegidas
  const verTodo = () => {
    corto = false;
    if (CON_POSICIONES) crearBloque(categoria.value);
    formulario.replaceChildren(armarCompleto());
    cabecera.replaceChildren(...armarCabecera());
    recombinar();
    window.scrollTo({ top: 0 });
  };
  const armarCorto = () => el('div', { class: 'ficha doc-grupo lec-form lec-corto' },
    estado, iaEstado, fotos,
    el('div', { class: 'rejilla-campos' }, fTotal, fFecha),
    el('div', { class: 'rejilla-campos' }, fRut, fRazon),
    proveedor,
    el('div', { class: 'rejilla-campos' }, filaTipos, fFolio),
    cuadre,
    filaQuien,
    exigirDestino ? fila('¿A qué va este gasto?', destino) : null,
    conFaenas ? filaFaena : null,
    exigirDestino && conTaller ? filaVehiculo : null, exigirDestino && conCot ? filaCot : null, exigirDestino ? filaACuenta : null,
    fila('Categoría', categoria),
    el('details', { class: 'lec-mas' }, el('summary', {}, 'Neto, IVA, concepto y pago'),
      el('div', { class: 'rejilla-campos lec-montos' }, fNeto, fIva, fExento, fOtros),
      fila('Concepto', concepto), casillaPagado),
    el('div', { class: 'listado-acciones lec-corto-acciones' },
      ctx.puede('costos', 'crear') ? boton('Guardar', { icono: 'check', tipo: 'primario', onclick: guardar }) : null,
      boton('Más detalle', { icono: 'lista', onclick: verTodo, title: 'Abrir el lector completo: repartir en varios destinos, inventario, descuento a un trabajador…' })));
  const armarCompleto = () => el('div', { class: 'ficha doc-grupo lec-form' },
    el('h2', {}, '2. Revisar y guardar'),
    estado, iaEstado,
    el('div', { class: 'rejilla-campos' }, filaTipos, fFolio, fFecha),
    el('div', { class: 'rejilla-campos' }, fRut, fRazon),
    proveedor, abrirOtro, filaOtro,
    el('div', { class: 'rejilla-campos lec-montos' }, fNeto, fIva, fExento, fOtros, fTotal),
    cuadre,
    bloque ? bloque.nodo : null,
    pos && ctx.config?.centros ? fila('Centro de costo', centro) : null,
    exigirDestino && !pos ? fila('¿A qué va este gasto?', destino) : null,
    pos ? null : el('div', { class: 'rejilla-campos' }, fila('Categoría', categoria), ctx.config?.centros ? fila('Centro de costo', centro) : null, conFaenas ? filaFaena : null),
    pos ? null : el('div', { class: 'rejilla-campos' }, conTaller ? filaVehiculo : null, conCot ? filaCot : null, filaACuenta),
    edInv && !pos ? el('div', { class: 'lec-descuento' },
      el('label', { class: 'casilla' }, entraInv, 'Entra a inventario (es stock: la compra entra al almacén en el mismo paso)'),
      cajaInv) : null,
    fila('Concepto', concepto),
    listaRec.length ? fila('Pago recurrente', recurrente, el('span', { class: 'texto-suave texto-chico' }, 'Arriendo, internet, luz, asesorías…: queda marcado en Recurrentes. Si es del proveedor del recurrente se elige solo.')) : null,
    filaQuien,
    casillaPagado,
    el('label', { class: 'casilla' }, esperaFactura, 'Es un comprobante de pago y falta la factura (queda en la Bandeja → Esperando factura)'),
    conDescuento ? el('div', { class: 'lec-descuento' },
      el('label', { class: 'casilla' }, descontar, 'Descontar a un trabajador (compra a su cuenta)'),
      el('div', { class: 'form-fila' }, trabajador),
      el('p', { class: 'texto-suave texto-chico' }, `Se carga como descuento en Remuneraciones, en ${mensual ? 'el mes' : 'la semana'} de la fecha del documento, por el total.`)) : null,
    el('details', { class: 'lec-mas' }, el('summary', {}, 'Detalle y texto leído'),
      el('div', { class: 'tabla-contenedor' }, el('table', { class: 'tabla' }, el('thead', {}, el('tr', {}, el('th', {}, 'Ítem'), el('th', { class: 'num' }, 'Cant.'), el('th', { class: 'num' }, 'Precio'), el('th', { class: 'num' }, 'Monto'))), detalle)),
      textoLeido),
    el('div', { class: 'listado-acciones' },
      ctx.puede('costos', 'crear') ? boton('Registrar gasto', { icono: 'check', tipo: 'primario', onclick: guardar }) : null,
      idBandeja ? null : boton('Descartar', { onclick: () => ctx.refrescar() })));
  const formulario = el('div', { hidden: true }, corto ? armarCorto() : armarCompleto());

  // ---- Documento de la bandeja: se baja la foto ya subida y se lee como si se acabara de sacar
  let cabezaBandeja = null;
  if (idBandeja) {
    const lista = enEscaneo ? escaneo.map((id) => pendientes.find((x) => x.id === id)).filter(Boolean) : pendientes;
    const i = lista.indexOf(deBandeja);
    const saltar = () => irA(null, otroPendiente());
    const quitar = async (ev) => {
      const b = ev.currentTarget;
      if (b.dataset.seguro !== '1') { b.dataset.seguro = '1'; b.lastChild.textContent = '¿Seguro? Toca de nuevo'; setTimeout(() => { b.dataset.seguro = ''; b.lastChild.textContent = 'Descartar de la bandeja'; }, 3000); return; }
      b.disabled = true;
      try { await descartarDeBandeja(ctx, deBandeja); avisar('Documento descartado.'); irA(null, otroPendiente()); } catch (err) { avisar(err.message, 'error'); b.disabled = false; }
    };
    cabezaBandeja = deBandeja
      ? el('div', { class: 'aviso-bandeja ban-cabeza' },
        el('span', {}, icono('lista', { tam: 16 }), ` ${enEscaneo ? 'Escaneado' : 'Por cargar'}: documento ${i + 1} de ${lista.length}`),
        el('div', { class: 'listado-acciones' },
          lista.length > 1 && !deOrden ? boton('Saltar', { icono: 'derecha', onclick: saltar }) : null,
          boton('Descartar de la bandeja', { icono: 'basura', onclick: quitar })))
      : el('p', { class: 'aviso-bandeja' }, icono('alerta', { tam: 16 }), 'Ese documento ya no está en la bandeja (ya se cargó o se descartó). ',
        el('a', { href: ctx.ruta('costos.bandeja') }, 'Volver a Por cargar'));
    if (deBandeja) {
      (async () => {
        try {
          const bajar = async (ruta) => { const r = await fetch(await urlFirmada(ctx.api, ruta, 300)); if (!r.ok) throw new Error(`Error ${r.status}`); return r.blob(); };
          // Factura del SII (OpenFactura): el PDF queda como archivo del gasto sin leerlo y los datos salen del XML
          if (deBandeja.origen === 'sii' && deBandeja.xml_ruta) {
            const [pdf, xml] = await Promise.all([bajar(deBandeja.ruta), bajar(deBandeja.xml_ruta)]);
            agregar([new File([pdf], deBandeja.nombre || 'factura.pdf', { type: 'application/pdf' })], { ruta: deBandeja.ruta, sinLeer: true });
            agregar([new File([xml], (deBandeja.nombre || 'factura.pdf').replace(/\.pdf$/i, '.xml'), { type: 'text/xml' })], { ruta: deBandeja.xml_ruta });
            return;
          }
          const blob = await bajar(deBandeja.ruta);
          const tipo = deBandeja.tipo_mime || blob.type || 'image/jpeg';
          agregar([new File([blob], deBandeja.nombre || 'documento.jpg', { type: tipo })], { ruta: deBandeja.ruta });
        } catch (err) { formulario.hidden = false; aviso(`No se pudo abrir el documento de la bandeja (${err.message}). Revisa la conexión y vuelve a abrirlo.`, 'mal'); }
      })();
    }
  }

  // Cabecera: la del modo corto o la del lector completo con el paso 1 (se cambia con Más detalle)
  function armarCabecera() {
    return [
      corto ? el('header', { class: 'listado-cabecera' }, el('div', {}, el('h1', {}, 'Cargar documento'),
      el('p', { class: 'texto-suave' }, 'Revisa, di quién lo pagó y a qué faena va.'))) : null,
      corto ? null : el('header', { class: 'listado-cabecera' }, el('div', {}, el('h1', {}, 'Leer boleta o factura'),
      el('p', { class: 'texto-suave' }, deOrden
        ? `Compra para la orden N° ${deOrden.numero}${deOrden.tal_vehiculos?.patente ? ` (${deOrden.tal_vehiculos.patente})` : ''}: queda como costo de ese vehículo.`
        : deGrupo ? `Compra para la cotización N° ${nCot(deGrupo.cot_cotizaciones.numero)} (${[deGrupo.titulo, deGrupo.patente].filter(Boolean).join(' · ')}): queda como costo real de esa venta.`
        : 'Lee el timbre electrónico, el XML o el texto de la foto y registra el gasto. Todo se procesa en este equipo.'))),
      corto ? null : el('div', { class: 'ficha doc-grupo' },
      el('h2', {}, '1. Documento'),
      el('div', { class: 'listado-acciones lec-botones' },
        boton('Escanear timbre', { icono: 'camara', tipo: 'primario', onclick: escanear }),
        // Cámara en la página: varias fotos del mismo documento sin salir (boleta larga); si no hay, la del teléfono
        boton('Tomar foto', { icono: 'camara', onclick: async () => { const l = await tomarFotos({ titulo: 'Fotos del documento', textoListo: 'Usar' }); if (l.length) agregar(l); } }),
        boton('Subir PDF, XML o imagen', { icono: 'descargar', onclick: () => inArch.click() }), inFoto, inArch),
      cajaCam, fotos,
      el('p', { class: 'texto-suave texto-chico' }, 'Puedes agregar varias fotos del mismo documento (por ejemplo, una boleta larga). El XML trae todos los datos y el detalle.')),
    ].filter(Boolean);
  }
  const cabecera = el('div', { class: 'lec-cabecera' }, ...armarCabecera());
  return el('section', { class: 'listado' },
    volver,
    cabezaBandeja,
    cabecera,
    formulario);
}
