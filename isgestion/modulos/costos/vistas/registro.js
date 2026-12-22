// Gasto u otro ingreso.
// - Nuevo:  #/costos.registro?tipo=gasto|ingreso
// - Ver y editar: #/costos.registro?id=<id>
import { el } from '../../../core/ui/dom.js?v=a871fc9a';
import { icono } from '../../../core/ui/iconos.js?v=a871fc9a';
import { boton } from '../../../core/ui/tabla.js?v=a871fc9a';
import { abrirFormulario } from '../../../core/ui/modal.js?v=a871fc9a';
import { avisar } from '../../../core/ui/aviso.js?v=a871fc9a';
import { subirArchivo, urlFirmada, eliminarArchivo } from '../../../core/adjuntos.js?v=a871fc9a';
import { dinero, hoyISO, fechaLarga, sumarDias } from '../../../core/ui/formato.js?v=a871fc9a';
import { leerConIA, iaDisponible, numIA, fechaIA, pagadoAlComprar, textoModelo } from '../../../core/lector-ia.js?v=a871fc9a';
import { cargarBase, nombreTercero, DOCS, MEDIOS, netoDe, estadosDe, estadoInicial, nombreEstado, opcionesACuenta, esRepartido } from '../datos.js?v=a871fc9a';
import { seccionReparto } from '../repartir.js?v=a871fc9a';
import { enlaceNuevoProveedor } from '../proveedor-nuevo.js?v=a871fc9a';


const ARCHIVOS = ['application/pdf', 'image/jpeg', 'image/png'];

export default async function vista(ctx) {
  // Quien carga sin ver Costos (Costos 028) no tiene la lista de Gastos: vuelve a su Bandeja
  const volver = ctx.puede('costos', 'ver') ? el('a', { class: 'volver', href: ctx.ruta('costos.registros') }, icono('volver', { tam: 16 }), 'Gastos')
    : el('a', { class: 'volver', href: ctx.ruta('costos.bandeja') }, icono('volver', { tam: 16 }), 'Bandeja');
  const conTaller = ctx.puede('taller', 'ver');
  const conFaenas = ctx.puede('ope', 'ver');
  const [base, reg, ordenes, faenas, recs, rinden, devolucion, equipo] = await Promise.all([
    cargarBase(ctx),
    ctx.params.id ? ctx.api.from('fin_registros').select('*, fin_recurrentes(concepto)').eq('id', ctx.params.id).maybeSingle() : Promise.resolve({ data: null }),
    conTaller ? ctx.api.from('tal_ordenes').select('id, numero, fecha_cita, tal_vehiculos(patente, marca, modelo)').eq('empresa_id', ctx.empresa.id)
      .neq('estado', 'anulada').order('numero', { ascending: false }).limit(150) : Promise.resolve({ data: [] }),
    conFaenas ? ctx.api.from('ope_faenas').select('id, titulo, fecha_inicio, fecha_fin').eq('empresa_id', ctx.empresa.id).is('deleted_at', null).neq('estado', 'cancelada')
      .gte('fecha_fin', sumarDias(hoyISO(), -120)).lte('fecha_inicio', sumarDias(hoyISO(), 30)).order('fecha_inicio', { ascending: false }) : Promise.resolve({ data: [] }),
    ctx.api.from('fin_recurrentes').select('id, concepto, tercero_id, activo').eq('empresa_id', ctx.empresa.id).order('concepto'),
    // Rendición (Costos 027): quiénes pueden rendir y, si se ve Remuneraciones, la devolución ya cargada
    ctx.api.rpc('fin_rinden', { p_empresa: ctx.empresa.id }),
    ctx.params.id && ctx.puede('remu', 'ver') ? ctx.api.from('remu_items').select('semana, mes, monto, nota').eq('gasto_id', ctx.params.id).maybeSingle() : Promise.resolve({ data: null }),
    ctx.api.rpc('es_equipo'),
  ]);
  if (reg.error) throw reg.error;
  const r = reg.data;
  if (ctx.params.id && !r) return el('section', { class: 'listado' }, volver, el('h1', {}, 'Registro no encontrado'));
  const tipo = r?.tipo ?? (ctx.params.tipo === 'ingreso' ? 'ingreso' : 'gasto');
  const esIngreso = tipo === 'ingreso';
  const puedeGuardar = r ? ctx.puede('costos', 'editar') || (ctx.puede('costos', 'crear') && r.created_by === ctx.usuario?.id && r.estado_pago === 'pendiente') : ctx.puede('costos', 'crear');
  const cats = base.categorias.filter((c) => (esIngreso ? c.clase === 'ingreso' : c.clase !== 'ingreso') && (c.activo || c.id === r?.categoria_id));
  if (!cats.length) {
    return el('section', { class: 'listado' }, volver, el('h1', {}, esIngreso ? 'Nuevo ingreso' : 'Nuevo gasto'),
      el('p', { class: 'aviso-bandeja' }, icono('alerta', { tam: 16 }), `Primero crea una categoría de ${esIngreso ? 'ingreso' : 'gasto'}. `,
        el('a', { href: ctx.ruta('costos.config') }, 'Ir a Categorías y centros')));
  }

  // Controles
  const campo = (id, attrs = {}, valor = '') => Object.assign(el('input', { class: 'campo', id: `r-${id}`, ...attrs }), { value: valor ?? '' });
  const select = (id, opciones, valor) => el('select', { class: 'campo', id: `r-${id}` }, opciones.map(([v, t]) => el('option', { value: v, selected: v === (valor ?? '') }, t)));
  const fecha = campo('fecha', { type: 'date', required: true }, r?.fecha ?? hoyISO());
  const concepto = campo('concepto', { required: true, placeholder: esIngreso ? 'Ej.: servicio de limpieza de septiembre' : 'Ej.: pintura y lija' }, r?.concepto);
  const categoria = select('categoria', cats.map((c) => [c.id, c.nombre + (c.clase === 'inventario' ? ' (stock)' : c.clase === 'personal' ? ' (personal)' : '')]), r?.categoria_id ?? cats[0].id);
  const centro = select('centro', [['', 'Sin centro'], ...base.centros.filter((c) => c.activo || c.id === r?.centro_id).map((c) => [c.id, c.nombre])], r?.centro_id);
  const tercero = select('tercero', [['', esIngreso ? 'Sin cliente del maestro' : 'Sin proveedor del maestro'],
    ...base.terceros.filter((t) => t.tipo?.includes(esIngreso ? 'cliente' : 'proveedor') || t.id === r?.tercero_id).map((t) => [t.id, nombreTercero(t)])], r?.tercero_id);
  const doc = select('doc', DOCS, r?.doc_tipo ?? (esIngreso ? 'factura' : 'factura'));
  // Tributario (Costos 011 y 012): declarado = factura a nuestro RUT; boleta, ticket, guía u otro y sin documento no
  // (Costos 015) Pago con comprobante que espera la factura del proveedor: se sigue en la Bandeja → Esperando factura
  const esperaFactura = el('input', { type: 'checkbox', id: 'r-espera', checked: !!r?.espera_factura });
  const filaEspera = el('label', { class: 'casilla', for: 'r-espera' }, esperaFactura, ' Falta la factura (se pagó con comprobante y el proveedor debe enviarla)');
  const pintarEspera = () => { filaEspera.hidden = esIngreso || doc.value === 'factura'; };
  doc.addEventListener('change', pintarEspera); pintarEspera();
  const tributario = select('tributario', [['si', 'Declarado (factura a nuestro RUT)'], ['no', 'No declarado']], r ? (r.declarable ? 'si' : 'no') : 'si');
  const pintarTributario = () => { const noFactura = doc.value !== 'factura'; if (noFactura) tributario.value = 'no'; else if (tributario.disabled) tributario.value = 'si'; tributario.disabled = noFactura; };
  doc.addEventListener('change', pintarTributario); pintarTributario();
  const docNum = campo('docnum', { placeholder: 'N° (opcional)' }, r?.doc_numero);
  const total = campo('total', { type: 'number', min: 1, step: 1, required: true }, r?.total);
  if (esRepartido(r)) { total.disabled = true; total.title = 'Es una parte de una factura repartida: el monto se cambia en "Cambiar reparto"'; }
  const desglose = el('span', { class: 'texto-suave texto-chico' });
  const pintarDesglose = () => {
    const { neto, iva } = esRepartido(r) ? r : netoDe(total.value, doc.value);
    desglose.textContent = Number(total.value) > 0 ? (iva ? `Neto ${dinero(neto)} + IVA ${dinero(iva)}` : `Neto ${dinero(neto)} (sin IVA separado)`) : '';
  };
  total.addEventListener('input', pintarDesglose); doc.addEventListener('change', pintarDesglose); pintarDesglose();
  // Pago recurrente (Costos 017): el gasto del proveedor de un recurrente se liga solo; aquí se ve, se elige o se quita
  const listaRec = (recs.data ?? []).filter((x) => x.activo || x.id === r?.recurrente_id);
  const recurrente = esIngreso ? null : select('recurrente', [['', 'No es un pago recurrente'], ...listaRec.map((x) => [x.id, x.concepto])], r?.recurrente_id);
  let recTocado = !!r;
  // Mes al que corresponde el pago (Costos 019): por omisión el de la fecha; se elige si se paga otro mes (ej.: octubre en noviembre)
  const mesesOpc = (() => { const out = []; const [a0, m0] = hoyISO().slice(0, 7).split('-').map(Number);
    for (let i = 2; i >= -14; i--) { const d = new Date(a0, m0 - 1 + i, 1); out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`); }
    if (r?.periodo && !out.includes(r.periodo)) out.push(r.periodo); return out; })();
  const NOMBRES_MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const periodo = esIngreso ? null : select('periodo', [['', 'El mes de la fecha'], ...mesesOpc.map((m) => [m, `${NOMBRES_MES[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`])], r?.periodo ?? '');
  const filaPeriodo = periodo ? fila('Mes que paga', periodo) : null;
  const pintarPeriodo = () => { if (filaPeriodo) filaPeriodo.style.display = recurrente.value ? '' : 'none'; };   // .form-fila tiene display propio: hidden no basta
  let periodoTocado = false;
  if (periodo) periodo.addEventListener('change', () => { periodoTocado = true; });
  if (recurrente) {
    recurrente.addEventListener('change', () => { recTocado = true; pintarPeriodo(); });
    tercero.addEventListener('change', () => {
      if (recTocado) return;
      const delProv = listaRec.filter((x) => x.activo && x.tercero_id && x.tercero_id === tercero.value);
      recurrente.value = delProv.length === 1 ? delProv[0].id : '';
      pintarPeriodo();
    });
  }
  pintarPeriodo();

  // + Nuevo proveedor (ej.: Saesa, cuando se sube el comprobante de Servipag): se crea y queda elegido
  const nuevoProv = esIngreso || !puedeGuardar ? null : enlaceNuevoProveedor(ctx, (t) => {
    if (![...tercero.options].some((o) => o.value === t.id)) tercero.append(el('option', { value: t.id }, nombreTercero(t)));
    if (!base.terceros.some((x) => x.id === t.id)) base.terceros.push(t);
    tercero.value = t.id; tercero.dispatchEvent(new Event('change'));
  });
  const patente = campo('patente', { placeholder: 'Opcional, para la utilidad por vehículo' }, r?.patente);
  // Compra por cuenta de un tercero (no es gasto de la empresa: se le descuenta de su pago)
  const aCuenta = esIngreso ? null : select('acuenta', opcionesACuenta(base, r?.a_cuenta_de), r?.a_cuenta_de);
  const orden = conTaller && !esIngreso ? select('orden', [['', 'Sin orden'], ...(ordenes.data ?? []).map((o) => [o.id,
    `N° ${o.numero} · ${[o.tal_vehiculos?.patente, o.tal_vehiculos?.marca, o.tal_vehiculos?.modelo].filter(Boolean).join(' ')}`])], r?.orden_id) : null;
  // Faena (Innova) para el costo por faena
  const listaFaenas = [...(faenas.data ?? [])];
  if (r?.faena_id && !listaFaenas.some((f) => f.id === r.faena_id)) listaFaenas.push({ id: r.faena_id, titulo: 'Faena anterior', fecha_inicio: '' });
  const faena = conFaenas ? select('faena', [['', 'Sin faena (gasto general)'], ...listaFaenas.map((f) => [f.id, `${f.fecha_inicio ? `${fechaLarga(f.fecha_inicio)} · ` : ''}${f.titulo}`])], r?.faena_id) : null;
  // Estado: por revisar → listo (por pagar o cobrar) → pagado. Nuevo: según el documento, hasta que se elija a mano.
  // Quien solo carga (sin permiso de editar) deja todo "por revisar" y lo revisa otra persona
  const soloCarga = !ctx.puede('costos', 'editar');
  const estado = select('estado', soloCarga ? estadosDe(tipo).filter(([k]) => k === 'pendiente' || k === r?.estado_pago) : estadosDe(tipo), r?.estado_pago ?? (soloCarga ? 'pendiente' : estadoInicial(tipo, r?.doc_tipo ?? 'factura')));
  let estadoTocado = !!r || soloCarga;
  estado.addEventListener('change', () => { estadoTocado = true; pintarPago(); });
  doc.addEventListener('change', () => { if (!estadoTocado) { estado.value = estadoInicial(tipo, doc.value); pintarPago(); } });
  const vence = campo('vence', { type: 'date' }, r?.vence);
  const fechaPago = campo('fpago', { type: 'date' }, r?.fecha_pago ?? hoyISO());
  const medio = select('medio', MEDIOS, r?.medio_pago ?? 'transferencia');
  // ¿Quién lo pagó? (Costos 027): un trabajador que lo rinde recibe la devolución en Remuneraciones (la base la pone al día)
  const listaRinden = rinden.data ?? [];
  const quien = !esIngreso && !r?.parte_de && (listaRinden.length || r?.rinde_persona_id)
    // Lista completa solo para el equipo de ISgestión (Enzo); los demás ven la empresa, su nombre y el que ya estaba (2026-12-21)
    ? select('quien', [['', 'La empresa'], ...listaRinden.filter((x) => equipo.data === true || x.soy_yo || x.persona_id === r?.rinde_persona_id)
      .map((x) => [x.persona_id, `${x.soy_yo ? 'Yo, ' : ''}${x.nombre} (lo rinde)`]),
      ...(r?.rinde_persona_id && !listaRinden.some((x) => x.persona_id === r.rinde_persona_id) ? [[r.rinde_persona_id, 'Persona anterior (lo rinde)']] : [])], r?.rinde_persona_id) : null;
  const dev = devolucion.data;
  const notaQuien = el('span', { class: 'texto-suave texto-chico' }, dev
    ? `Devolución en Remuneraciones: ${dinero(dev.monto)}, ${dev.semana ? `semana del ${fechaLarga(dev.semana)}` : `mes ${dev.mes}`}${dev.nota ? ` (${dev.nota})` : ''}. Si esa semana o mes ya se pagó, cambiar el gasto ya no la cambia.`
    : 'Si lo pagó un trabajador con su plata, se le devuelve con su pago en Remuneraciones.');
  const filaPago = el('div', { class: 'rejilla-campos' });
  const pintarPago = () => filaPago.replaceChildren(...(estado.value === 'pagado' ? [fila(esIngreso ? 'Fecha de cobro' : 'Fecha de pago', fechaPago), fila('Medio', medio)] : [fila(esIngreso ? 'Vence el cobro' : 'Vence el pago', vence)]));
  const archivo = el('input', { class: 'campo', id: 'r-archivo', type: 'file', accept: ARCHIVOS.join(',') });
  // Al elegir la foto, la IA lee el documento y llena los datos (como InnovaGestión)
  const iaEstado = el('span', { class: 'texto-chico campo-accion-estado', 'aria-live': 'polite' });
  archivo.addEventListener('change', async () => {
    const f = archivo.files[0];
    if (!f || !f.type.startsWith('image/') || !iaDisponible()) return;
    iaEstado.textContent = 'Leyendo el documento con IA…'; iaEstado.className = 'texto-chico campo-accion-estado';
    try {
      const res = await leerConIA(ctx.api, { empresaId: ctx.empresa.id, modo: esIngreso ? 'venta' : 'compra', archivos: [f] });
      const d = res.datos ?? {};
      const pon = (c, v) => { if (v != null && v !== '') { c.value = v; c.dispatchEvent(new Event('change')); } };
      pon(fecha, fechaIA(d.fecha));
      pon(doc, { 33: 'factura', 34: 'factura', 39: 'boleta', 41: 'boleta', 52: 'guia', 61: 'otro', 0: 'otro' }[d.tipo]);
      pon(docNum, d.folio ? String(d.folio) : null); pon(total, numIA(d.total)); pintarDesglose();
      const rn = (x) => String(x ?? '').replace(/[^\dkK]/g, '').toUpperCase();
      const t = d.rut ? base.terceros.find((x) => rn(x.rut) === rn(d.rut)) : null;
      if (t && [...tercero.options].some((o) => o.value === t.id)) pon(tercero, t.id);
      const it = Array.isArray(d.items) && d.items[0]?.descripcion;
      if (!concepto.value.trim()) concepto.value = it ? `${it}${d.items.length > 1 ? ` y ${d.items.length - 1} más` : ''}` : d.razon || '';
      if (!esIngreso && !r && !soloCarga && pagadoAlComprar(d)) { estado.value = 'pagado'; estadoTocado = true; pintarPago(); }
      iaEstado.textContent = `${textoModelo(res)}. Revisa antes de guardar.${t ? '' : d.razon ? ` ${esIngreso ? 'Cliente' : 'Proveedor'}: ${d.razon}${d.rut ? ` (${d.rut})` : ''}, no está en el maestro.` : ''}${d.observaciones ? ` ${d.observaciones}` : ''}`;
      iaEstado.className = 'texto-chico campo-accion-estado estado-ok';
    } catch (err) { iaEstado.textContent = `${err.message}. Completa los datos a mano.`; iaEstado.className = 'texto-chico campo-accion-estado estado-mal'; }
  });
  const notas = Object.assign(el('textarea', { class: 'campo', id: 'r-notas', rows: 2 }), { value: r?.notas ?? '' });
  function fila(label, ctl, ayuda) { return el('div', { class: 'form-fila' }, el('label', { for: ctl.id }, label), ctl, ayuda ?? null); }
  pintarPago();

  const guardar = async (ev) => {
    const b = ev.currentTarget;
    if (!concepto.value.trim()) { avisar('Escribe el concepto.', 'error'); return; }
    if (!(Number(total.value) > 0)) { avisar('El total debe ser mayor a cero.', 'error'); return; }
    // Un trabajo que cobra el proveedor no es una compra a su cuenta: se le descontaría en vez de sumarse (2026-12-15)
    if (aCuenta?.value && aCuenta.value === tercero.value) { avisar('"¿Compra por cuenta de un tercero?" es para lo que compramos nosotros y le descontamos. Si lo cobra el mismo proveedor, déjalo en "No".', 'error'); aCuenta.focus(); return; }
    b.disabled = true;
    let ruta = null;
    try {
      // Posible duplicado (como InnovaGestión): mismo N° y proveedor, o mismo proveedor, total y fecha
      if (!r && !(await revisarDuplicado())) { b.disabled = false; return; }
      if (archivo.files[0]) ruta = (await subirArchivo(ctx.api, { empresaId: ctx.empresa.id, modulo: 'costos', archivo: archivo.files[0], tabla: 'fin_registros', registroId: r?.id ?? null, tipos: ARCHIVOS })).ruta;
      const datos = {
        fecha: fecha.value, concepto: concepto.value.trim(), categoria_id: categoria.value, centro_id: centro.value || null, tercero_id: tercero.value || null,
        doc_tipo: doc.value, declarable: doc.value === 'factura' && tributario.value === 'si', doc_numero: docNum.value.trim() || null, total: Math.round(Number(total.value)), patente: patente.value.trim() || null,
        orden_id: orden ? orden.value || null : r?.orden_id ?? null, ...(aCuenta ? { a_cuenta_de: aCuenta.value || null } : {}),
        estado_pago: estado.value, fecha_pago: estado.value === 'pagado' ? fechaPago.value || fecha.value || hoyISO() : null, medio_pago: estado.value === 'pagado' ? medio.value : null,
        vence: estado.value === 'pagado' ? r?.vence ?? null : vence.value || null, ...(faena ? { faena_id: faena.value || null } : {}),
        notas: notas.value.trim() || null, ...(ruta ? { archivo: ruta } : {}), ...(quien ? { rinde_persona_id: quien.value || null } : {}),
        ...(esIngreso ? {} : { espera_factura: doc.value !== 'factura' && esperaFactura.checked }),
        ...(recurrente && recTocado ? { recurrente_id: recurrente.value || null } : {}),
        ...(periodo && recurrente.value && (periodoTocado || r) ? { periodo: periodo.value || fecha.value.slice(0, 7) } : {}),   // nuevo sin tocar: la base lo liga sola
      };
      const res = r ? await ctx.api.from('fin_registros').update(datos).eq('id', r.id).select('id').single()
        : await ctx.api.from('fin_registros').insert({ ...datos, empresa_id: ctx.empresa.id, tipo }).select('id').single();
      if (res.error) throw new Error(res.error.message);
      if (ruta && r?.archivo) eliminarArchivo(ctx.api, r.archivo).catch(() => {});
      avisar(r ? 'Guardado.' : `${esIngreso ? 'Ingreso' : 'Gasto'} registrado.`);
      location.hash = r ? ctx.ruta('costos.registro', { id: r.id }) : ctx.ruta('costos.registros');
      if (r) ctx.refrescar();
    } catch (err) {
      if (ruta) await eliminarArchivo(ctx.api, ruta).catch(() => {});
      avisar(err.message, 'error'); b.disabled = false;
    }
  };

  // Devuelve true si no hay parecidos o si se confirma registrarlo igual
  async function revisarDuplicado() {
    const t = Math.round(Number(total.value));
    let q = ctx.api.from('fin_registros').select('id, fecha, concepto, total, doc_total, doc_numero').eq('empresa_id', ctx.empresa.id).eq('tipo', tipo).is('deleted_at', null).is('parte_de', null).limit(5);
    if (tercero.value && docNum.value.trim()) q = q.eq('tercero_id', tercero.value).eq('doc_numero', docNum.value.trim());
    else if (tercero.value) q = q.eq('tercero_id', tercero.value).or(`doc_total.eq.${t},and(total.eq.${t},doc_total.is.null)`).eq('fecha', fecha.value);
    else q = q.eq('total', t).eq('fecha', fecha.value).ilike('concepto', concepto.value.trim());
    const { data } = await q;
    if (!data?.length) return true;
    const d = data[0];
    return new Promise((resolver) => {
      abrirFormulario({
        titulo: 'Posible duplicado',
        mensaje: `Ya hay un registro parecido: "${d.concepto}", ${fechaLarga(d.fecha)}, ${dinero(d.doc_total ?? d.total)}${d.doc_numero ? `, N° ${d.doc_numero}` : ''}.\n¿Registrarlo igual?`,
        campos: [], textoGuardar: 'Registrar igual',
        alGuardar: async () => { resolver(true); },
      });
      // Si se cierra sin confirmar, no se registra
      const dlg = document.querySelector('dialog.modal:last-of-type');
      dlg?.addEventListener('close', () => resolver(false), { once: true });
    });
  }

  const eliminar = () => abrirFormulario({
    titulo: `Eliminar ${esIngreso ? 'ingreso' : 'gasto'}`,
    mensaje: `"${r.concepto}" sale de los listados y del Estado de resultados. Queda en la auditoría.${esRepartido(r) ? ' Es una factura repartida: se elimina completa, con todos sus destinos. Para sacar solo uno usa "Cambiar reparto".' : ''}`,
    campos: [], textoGuardar: 'Eliminar',
    alGuardar: async () => {
      const { error } = await ctx.api.from('fin_registros').update({ deleted_at: new Date().toISOString() }).eq('id', r.id);
      if (error) throw new Error(error.message);
      avisar('Eliminado.'); location.hash = ctx.ruta('costos.registros');
    },
  });

  const acciones = [];
  // Respaldo: el archivo principal y los adjuntos (fotos extra del lector o de la migración)
  const respaldos = [r?.archivo, ...(r?.adjuntos ?? [])].filter(Boolean);
  respaldos.forEach((ruta, i) => acciones.push(boton(respaldos.length > 1 ? `Respaldo ${i + 1}` : 'Ver respaldo', { icono: 'ojo', onclick: async () => { try { window.open(await urlFirmada(ctx.api, ruta, 300), '_blank', 'noopener'); } catch (e) { avisar(e.message, 'error'); } } })));
  if (r && ctx.puede('costos', 'eliminar')) acciones.push(boton('Eliminar', { icono: 'basura', onclick: eliminar }));
  // (Inventario 005) Si la compra es stock: su entrada al inventario (ver, corregir almacén y líneas, quitar) o pasarla
  const secInv = r && r.tipo === 'gasto' && ctx.puede('inventario', 'ver')
    ? await import('../../inventario/entrada-gasto.js?v=a871fc9a').then((m) => m.seccionInventarioGasto(ctx, r)).catch((e) => el('p', { class: 'texto-error' }, e.message)) : null;
  const secPartes = await seccionReparto(ctx, r, base, puedeGuardar);
  const origen = [r?.fin_recurrentes ? `Generado del recurrente "${r.fin_recurrentes.concepto}" (${r.periodo})` : null,
    r?.documento_id ? 'Compra ligada a una entrada de Inventario' : null,
    r?.moneda === 'USD' ? `US$ ${r.monto_origen} × ${dinero(r.tipo_cambio)}` : null].filter(Boolean);

  return el('section', { class: 'listado' },
    volver,
    el('header', { class: 'listado-cabecera' },
      el('div', {}, el('h1', {}, r ? r.concepto : esIngreso ? 'Nuevo ingreso' : 'Nuevo gasto'),
        r ? el('p', { class: 'texto-suave' }, [fechaLarga(r.fecha), dinero(r.total), nombreEstado(r).toLowerCase()].join(' · ')) : null),
      el('div', { class: 'listado-acciones' }, acciones)),
    origen.length ? el('p', { class: 'texto-suave texto-chico' }, origen.join(' · ')) : null,
    el('div', { class: 'ficha doc-grupo fin-form' },
      el('div', { class: 'rejilla-campos' }, fila('Fecha', fecha), fila('Concepto', concepto)),
      el('div', { class: 'rejilla-campos' }, fila('Categoría', categoria), ctx.config?.centros ? fila('Centro de costo', centro) : null, fila(esIngreso ? 'Cliente' : 'Proveedor', tercero, nuevoProv)),
      el('div', { class: 'rejilla-campos' }, fila('Documento', doc), fila('N° de documento', docNum), fila('Total (con IVA si lo tiene)', total, desglose),
        fila('Tributario', tributario, el('span', { class: 'texto-suave texto-chico' }, 'Solo la factura a nuestro RUT es declarada. Marca No declarado si la factura salió a otro RUT.'))),
      filaEspera,
      recurrente ? el('div', { class: 'rejilla-campos' }, fila('Pago recurrente', recurrente, el('span', { class: 'texto-suave texto-chico' }, 'Arriendo, internet, luz, asesorías…: queda marcado en Recurrentes para este mes. Si es del proveedor del recurrente se elige solo.')), filaPeriodo) : null,
      esIngreso ? (faena ? el('div', { class: 'rejilla-campos' }, fila('Faena', faena)) : null) : el('div', { class: 'rejilla-campos' }, faena ? fila('Faena', faena) : null, fila('Patente', patente), orden ? fila('Orden de trabajo', orden) : null),
      aCuenta ? el('div', { class: 'rejilla-campos' }, fila('¿Compra por cuenta de un tercero?', aCuenta, el('span', { class: 'texto-suave texto-chico' }, 'Ej.: materiales del pintor: se paga al local, no es gasto de la empresa y se descuenta de lo que se le paga.'))) : null,
      quien ? el('div', { class: 'rejilla-campos' }, fila('¿Quién lo pagó?', quien, notaQuien)) : null,
      el('div', { class: 'rejilla-campos' }, fila('Estado', estado, el('span', { class: 'texto-suave texto-chico' }, 'Boleta o ticket: pagado al comprar. Factura: por pagar.'))),
      filaPago,
      fila(respaldos.length ? 'Reemplazar respaldo (factura, boleta o comprobante)' : 'Respaldo (factura, boleta o comprobante): con una foto, la IA llena los datos', archivo, iaEstado),
      fila('Notas', notas),
      puedeGuardar ? el('div', {}, boton(r ? 'Guardar cambios' : 'Registrar', { icono: 'check', tipo: 'primario', onclick: guardar })) : null),
    secPartes, secInv);
}
