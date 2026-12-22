// Cotizador interno de equipamiento (Catálogo 005): piezas de pantalla que usan la pestaña Precios y proveedores
// y la ficha del producto. Todo solo con el permiso aprobar (costos y márgenes).
import { el } from '../../core/ui/dom.js?v=fdcb2250';
import { icono } from '../../core/ui/iconos.js?v=fdcb2250';
import { boton } from '../../core/ui/tabla.js?v=fdcb2250';
import { abrirFormulario } from '../../core/ui/modal.js?v=fdcb2250';
import { avisar } from '../../core/ui/aviso.js?v=fdcb2250';
import { dinero, fechaLarga, hoyISO } from '../../core/ui/formato.js?v=fdcb2250';
import { aNeto, conIva, costearOferta, resolverReglas, instalacion, MODOS, NIVELES, fmtPct, fmtNum } from './costeo.js?v=fdcb2250';
import { nombreVersion, guardarRegla, preciosPara } from './datos.js?v=fdcb2250';
import { enlaceWhatsapp } from '../../core/firmas.js?v=fdcb2250';

// ---------------------------------------------------------------- Explicación corta (tres tarjetas)
export function explicacion() {
  const tarjeta = (n, ic, titulo, texto) => el('div', { class: 'cp-idea' },
    el('span', { class: 'cp-idea-num' }, n),
    el('div', {}, el('strong', {}, icono(ic, { tam: 16 }), ` ${titulo}`), el('p', {}, texto)));
  return el('div', { class: 'cp-ideas', role: 'note', 'aria-label': 'Cómo se arma el precio' },
    tarjeta('1', 'dinero', 'Todo se calcula sin IVA', 'El IVA que pagas al proveedor lo recuperas, y el que cobras al cliente es del SII. No es costo ni ganancia: por eso se trabaja en neto y el IVA se suma al final.'),
    tarjeta('2', 'camion', 'Envío e instalación son costo', 'Se suman a lo que pagas al proveedor antes de poner la ganancia. Si no, se regalan.'),
    tarjeta('3', 'grafico', 'Ganancia sobre la venta', 'Ganar un 30 % del precio de venta es dividir el costo por 0,70. Multiplicar el costo por 1,30 deja solo un 23 %.'));
}

// ---------------------------------------------------------------- La "receta" de un precio, paso a paso
// c: resultado de costear / costearOferta (con pagado y pagadoConIva si se conoce el precio original)
export function desglose(c, { proveedor = null } = {}) {
  if (!c) return el('div', { class: 'cp-receta-vacia' }, icono('etiqueta', { tam: 22 }), el('p', {}, 'Anota el precio de un proveedor para calcular.'));
  const paso = (signo, texto, monto, nota = null, clase = '') => el('div', { class: `cp-paso ${clase}` },
    el('span', { class: 'cp-signo', 'aria-hidden': 'true' }, signo),
    el('span', { class: 'cp-paso-texto' }, texto, nota ? el('small', {}, nota) : null),
    el('strong', {}, dinero(monto)));
  const prov = proveedor ?? c.proveedor;
  const ganancia = c.sugeridoNeto != null ? c.sugeridoNeto - c.costo : null;
  return el('div', { class: 'cp-receta' },
    c.pagadoConIva ? paso('', `Pagas${prov ? ` a ${prov}` : ''}`, c.pagado, 'con IVA', 'cp-suave') : null,
    paso('', c.pagadoConIva ? 'Sin IVA' : `Pagas${prov ? ` a ${prov}` : ''}`, c.compraNeto, c.pagadoConIva ? '÷ 1,19' : 'neto'),
    paso('+', 'Envío', c.envio, c.envioDe === 'proveedor' ? 'de este proveedor' : c.envioDe ? `regla ${NIVELES[c.envioDe]}` : null),
    paso('+', 'Instalación', c.inst.monto, c.inst.detalle),
    paso('=', 'Te cuesta', c.costo, 'por unidad', 'cp-subtotal'),
    c.margen == null
      ? el('p', { class: 'cp-falta' }, 'Falta decir cuánto quieres ganar (margen en las reglas).')
      : [paso('+', `Ganancia ${fmtPct(c.margen)}`, ganancia, `del precio de venta · recargo ${fmtPct(c.recargo)}`, 'cp-gana'),
        el('div', { class: 'cp-resultado' },
          el('div', {}, el('span', {}, 'Deberías vender a'), el('strong', {}, dinero(c.sugeridoNeto)), el('small', {}, '+ IVA')),
          el('div', { class: 'cp-resultado-iva' }, el('span', {}, 'El cliente paga'), el('strong', {}, dinero(c.sugeridoIva)), el('small', {}, 'con IVA')))],
    hoy(c));
}

// Cómo está el precio que ya se publica
function hoy(c) {
  if (c.precio == null) return el('p', { class: 'cp-hoy cp-hoy-na' }, 'Todavía no tiene precio de venta publicado.');
  const estado = c.ganancia < 0 ? 'mal' : c.bajo ? 'bajo' : 'bien';
  const titulo = { mal: 'Hoy pierdes plata', bajo: 'Hoy ganas menos de lo que quieres', bien: 'Hoy está bien' }[estado];
  return el('div', { class: `cp-hoy cp-hoy-${estado}` },
    icono(estado === 'bien' ? 'check' : 'alerta', { tam: 18 }),
    el('div', {},
      el('strong', {}, titulo),
      el('p', {}, `Lo vendes a ${dinero(c.precio)} + IVA (${dinero(c.precioIva)}) y ganas ${dinero(c.ganancia)}, un ${fmtPct(c.margenReal)}.`),
      estado !== 'bien' && c.sugeridoNeto != null ? el('p', {}, `Para ganar ${fmtPct(c.margen)} súbelo ${dinero(c.sugeridoNeto - c.precio)}.`) : null));
}

// ---------------------------------------------------------------- Campos de una regla (se guardan al salir del campo)
// actual: la fila de cat_costeo de este nivel (o null). heredado: valores resueltos del nivel de arriba (placeholder).
// Devuelve { campos: { envio, inst_modo, … } (controles), al: función para refrescar el recargo }.
export function camposRegla(ctx, { categoriaId = null, productoId = null, actual = null, heredado = {}, alGuardar = null, etiqueta = '' }) {
  let fila = actual;
  const marcador = (k, fmt = (v) => fmtNum(v)) => (heredado[k] != null ? `${fmt(heredado[k])} (hereda)` : '');
  const numero = (k, { paso = 1, max = null, ayuda } = {}) => {
    const c = el('input', { class: 'campo campo-num', type: 'number', min: 0, max, step: paso, value: fila?.[k] ?? '', placeholder: marcador(k), 'aria-label': `${ayuda}${etiqueta ? ` · ${etiqueta}` : ''}` });
    c.addEventListener('change', () => guardar({ [k]: c.value === '' ? null : Number(c.value) }, c));
    return c;
  };
  const modo = el('select', { class: 'campo', 'data-nativo': '', 'aria-label': `Instalación${etiqueta ? ` · ${etiqueta}` : ''}` },
    el('option', { value: '' }, heredado.inst_modo ? `${MODOS.find((m) => m[0] === heredado.inst_modo)?.[1]} (hereda)` : 'Hereda'),
    MODOS.map(([v, t]) => el('option', { value: v, selected: fila?.inst_modo === v }, t)));
  modo.addEventListener('change', () => guardar({ inst_modo: modo.value || null }, modo));
  const recargo = el('span', { class: 'texto-suave texto-chico' });
  const pintarRecargo = () => {
    const m = fila?.margen ?? heredado.margen;
    recargo.textContent = m != null && Number(m) < 100 ? `= recargo ${fmtPct((Number(m) / (100 - Number(m))) * 100)}` : '';
  };
  async function guardar(cambios, control) {
    if (cambios.margen != null && !(cambios.margen >= 0 && cambios.margen < 95)) { avisar('El margen va de 0 a 94 %.', 'error'); control.value = fila?.margen ?? ''; return; }
    try {
      fila = await guardarRegla(ctx, { categoriaId, productoId, actual: fila }, cambios);
      pintarRecargo(); avisar('Guardado.');
      alGuardar?.(fila);
    } catch (e) { avisar(e.message, 'error'); }
  }
  pintarRecargo();
  return {
    campos: {
      envio: numero('envio', { ayuda: 'Envío neto por unidad' }),
      inst_modo: modo,
      inst_horas: numero('inst_horas', { paso: 0.25, ayuda: 'Horas de instalación' }),
      valor_hora: numero('valor_hora', { ayuda: 'Valor hora' }),
      insumos: numero('insumos', { ayuda: 'Insumos' }),
      inst_fijo: numero('inst_fijo', { ayuda: 'Instalación a monto fijo' }),
      margen: numero('margen', { paso: 0.5, max: 94, ayuda: 'Margen objetivo %' }),
    },
    recargo,
  };
}

// Reglas resueltas para un producto (producto → categoría → general)
export const reglasDe = (costeo, producto) => resolverReglas({
  general: costeo.general, categoria: costeo.deCategoria.get(producto.categoria_id) ?? null, producto: costeo.deProducto.get(producto.id) ?? null,
});

// ---------------------------------------------------------------- Proveedores de un producto (ficha)
// Un bloque por "todo el producto" y por cada camioneta con datos; comparar, marcar el vigente, agregar y quitar.
export function seccionProveedores(ctx, { producto: p, versiones, costeo, alCambiar }) {
  const reglas = reglasDe(costeo, p);
  const puedeEditarPrecio = ctx.puede('catalogo', 'editar');
  const claves = [{ id: null, nombre: 'Todo el producto', precio: p.precio },
    ...versiones.map((v) => ({ id: v.id, nombre: nombreVersion(v), precio: v.precio ?? p.precio, v }))];

  const bloque = (k, abierto) => {
    const { lista, delProducto } = preciosPara(costeo, p.id, k.id);
    const vigente = lista.find((x) => x.vigente) ?? null;
    const calc = costearOferta(vigente, reglas, k.precio);
    const masBarato = lista.length > 1 ? Math.min(...lista.map((x) => Number(x.costo_neto))) : null;
    const tabla = !lista.length || (delProducto && k.id)
      ? el('p', { class: 'texto-suave' }, delProducto && lista.length ? `Sin precios propios: usa los de todo el producto (${vigente?.proveedor ?? ''}).` : 'Sin precios de proveedores.')
      : el('div', { class: 'tabla-contenedor' }, el('table', { class: 'tabla cp-tabla' },
        el('thead', {}, el('tr', {}, ['Proveedor', 'Te lo vende a', 'Sin IVA', 'Envío', 'Fecha del dato', ''].map((t) => el('th', {}, t)))),
        el('tbody', {}, lista.map((x) => el('tr', { class: x.vigente ? 'cp-vigente' : '' },
          el('td', {}, el('strong', {}, x.proveedor), null,
            x.nota ? el('div', { class: 'texto-suave texto-chico cp-nota' }, x.nota) : null),
          el('td', { class: 'num' }, dinero(x.precio_compra), ' ', el('span', { class: 'chip chip-na' }, x.con_iva ? 'con IVA' : 'neto')),
          el('td', { class: 'num' }, dinero(x.costo_neto),
            masBarato != null && Number(x.costo_neto) === masBarato ? el('div', {}, el('span', { class: 'chip chip-ok' }, 'Más barato')) : null,
            vigente && !x.vigente ? el('div', { class: 'texto-suave texto-chico' }, `${Number(x.costo_neto) > Number(vigente.costo_neto) ? '+' : ''}${dinero(Number(x.costo_neto) - Number(vigente.costo_neto))} vs. vigente`) : null),
          el('td', { class: 'num' }, x.envio != null ? dinero(x.envio) : el('span', { class: 'texto-suave' }, 'reglas')),
          el('td', {}, fechaLarga(x.fecha)),
          el('td', { class: 'cp-acciones' },
            x.vigente ? el('span', { class: 'chip chip-ok' }, icono('check', { tam: 14 }), 'Vigente')
              : boton('Usar este', { class: 'boton boton-secundario boton-chico', onclick: () => usar(ctx, x, alCambiar) }),
            el('button', { type: 'button', class: 'boton-icono', 'aria-label': 'Editar', title: 'Editar', onclick: () => formPrecio(ctx, { producto: p, versiones, costeo, actual: x, alCambiar }) }, icono('editar', { tam: 16 })),
            el('button', { type: 'button', class: 'boton-icono', 'aria-label': 'Quitar', title: 'Quitar', onclick: () => quitar(ctx, x, alCambiar) }, icono('basura', { tam: 16 }))))))));
    const usarSugerido = calc?.sugeridoNeto && puedeEditarPrecio && calc.sugeridoNeto !== calc.precio
      ? boton(`Vender a ${dinero(calc.sugeridoNeto)} + IVA`, { icono: 'check', class: 'boton boton-primario', title: 'Deja el precio sugerido como precio neto publicado',
        onclick: () => abrirFormulario({
          titulo: 'Cambiar el precio publicado', textoGuardar: 'Cambiar precio', campos: [],
          mensaje: `${k.nombre}: de ${calc.precio != null ? dinero(calc.precio) : 'sin precio'} a ${dinero(calc.sugeridoNeto)} neto (${dinero(calc.sugeridoIva)} con IVA). Cambia el precio de la web, del PDF y al cotizar.`,
          alGuardar: async () => {
            const { error } = k.id
              ? await ctx.api.from('cat_versiones').update({ precio: calc.sugeridoNeto }).eq('id', k.id)
              : await ctx.api.from('cat_productos').update({ precio: calc.sugeridoNeto }).eq('id', p.id);
            if (error) throw new Error(error.message);
            avisar('Precio publicado cambiado.'); alCambiar();
          },
        }) }) : null;
    return el('details', { class: 'tarjeta cp-bloque', open: abierto },
      el('summary', {}, el('strong', {}, k.nombre),
        el('span', { class: 'texto-suave texto-chico' }, ` · ${lista.length && !(delProducto && k.id) ? `${lista.length} ${lista.length === 1 ? 'precio' : 'precios'}` : 'sin precios propios'}`),
        calc?.precio != null && calc.ganancia < 0 ? el('span', { class: 'chip chip-venc' }, 'Pierdes plata') : calc?.bajo ? el('span', { class: 'chip chip-prox' }, 'Ganas menos de lo que quieres') : null),
      el('div', { class: 'cp-bloque-cuerpo' },
        el('div', {},
          tabla,
          el('div', { class: 'cp-botones' },
            boton('Agregar precio de proveedor', { icono: 'mas', onclick: () => formPrecio(ctx, { producto: p, versiones, costeo, versionId: k.id, alCambiar }) }),
            boton('Pedir precio', { icono: 'chat', class: 'boton boton-secundario', title: 'Arma el mensaje y abre WhatsApp con el proveedor', onclick: () => pedirPrecio(ctx, { producto: p, version: k.v ?? null, costeo, lista }) }))),
        el('div', { class: 'cp-calculo' }, el('h3', {}, vigente ? `Con ${vigente.proveedor}` : 'Cálculo'), desglose(calc), usarSugerido)));
  };

  // Abiertos: el del producto y las camionetas con precios propios (si son pocas)
  const conDatos = claves.filter((k) => !k.id || (costeo.preciosDe.get(`${p.id}|${k.id}`) ?? []).length);
  const sinDatos = claves.filter((k) => k.id && !conDatos.includes(k));
  return el('div', { class: 'cp-ficha' },
    ...conDatos.map((k, i) => bloque(k, i === 0 || conDatos.length <= 3)),
    sinDatos.length ? el('details', { class: 'cp-sin-datos' }, el('summary', { class: 'texto-suave' }, `${sinDatos.length} ${sinDatos.length === 1 ? 'camioneta' : 'camionetas'} sin precios propios (usan los del producto)`),
      ...sinDatos.map((k) => bloque(k, false))) : null,
    reglasProducto(ctx, p, costeo, alCambiar));
}

// Reglas propias del producto (vacío = hereda de la categoría o la general)
function reglasProducto(ctx, p, costeo, alCambiar) {
  const heredado = resolverReglas({ general: costeo.general, categoria: costeo.deCategoria.get(p.categoria_id) ?? null });
  const { campos, recargo } = camposRegla(ctx, { productoId: p.id, actual: costeo.deProducto.get(p.id) ?? null, heredado, alGuardar: alCambiar });
  const f = (t, c, extra = null) => el('div', { class: 'form-fila' }, el('label', {}, t), c, extra);
  const inst = instalacion(heredado);
  return el('section', { class: 'tarjeta cat-bloque' },
    el('h2', {}, 'Solo para este producto'),
    el('p', { class: 'texto-suave texto-chico' }, `Déjalo vacío para usar lo de la categoría (hoy: envío ${heredado.envio != null ? dinero(heredado.envio) : '$0'}, instalación ${dinero(inst.monto)} (${inst.detalle}), ganancia ${heredado.margen != null ? fmtPct(heredado.margen) : 'sin definir'}). Llénalo solo si este producto es distinto.`),
    el('div', { class: 'cp-reglas-grid' },
      f('Envío (sin IVA)', campos.envio),
      f('Instalación', campos.inst_modo),
      f('Horas', campos.inst_horas),
      f('Valor hora', campos.valor_hora),
      f('Insumos', campos.insumos),
      f('Monto fijo', campos.inst_fijo),
      f('Ganancia que quieres (%)', campos.margen, recargo)));
}

// ---------------------------------------------------------------- Agregar o editar un precio de proveedor
export function formPrecio(ctx, { producto: p, versiones, costeo, actual = null, versionId = null, alCambiar }) {
  const nombres = costeo.proveedores.map((x) => x.nombre);
  const usados = [...new Set(costeo.precios.map((x) => x.proveedor))].filter((n) => !nombres.includes(n));
  const etiquetaNeto = (v) => {
    const neto = aNeto(v.precio_compra, v.con_iva === 'si');
    return neto == null ? '' : v.con_iva === 'si' ? `Neto: ${dinero(neto)} (${dinero(v.precio_compra)} ÷ 1,19)` : `Neto: ${dinero(neto)} · con IVA serían ${dinero(conIva(neto))}`;
  };
  abrirFormulario({
    titulo: actual ? `Precio de ${actual.proveedor}` : 'Agregar precio de proveedor',
    mensaje: `${p.nombre}. Anota el precio tal como lo da el proveedor y marca si trae IVA: el sistema lo pasa a neto.`,
    campos: [
      { id: 'proveedor', etiqueta: 'Proveedor', requerido: true, valor: actual?.proveedor ?? '', sugerencias: [...nombres, ...usados],
        ayuda: costeo.proveedores.length ? 'Los de Clientes y proveedores quedan ligados a su ficha.' : 'Escribe el nombre (por ejemplo, Bulder).' },
      ...(versiones.length ? [{ id: 'version_id', etiqueta: 'Para', opciones: [['', 'Todo el producto'], ...versiones.map((v) => [v.id, nombreVersion(v)])], valor: actual ? (actual.version_id ?? '') : (versionId ?? '') }] : []),
      // El neto se muestra bajo "El precio viene" (cambiar el precio vuelve a calcularlo ahí)
      { id: 'precio_compra', etiqueta: 'Precio del proveedor', tipo: 'number', requerido: true, valor: actual?.precio_compra ?? '',
        alCambiar: () => document.getElementById('f-con_iva')?.dispatchEvent(new Event('change')) },
      { id: 'con_iva', etiqueta: 'El precio viene', opciones: [['no', 'Neto (sin IVA)'], ['si', 'Con IVA']], valor: actual?.con_iva ? 'si' : 'no',
        alCambiar: ({ valores, estado }) => estado(etiquetaNeto(valores)) },
      { id: 'envio', etiqueta: 'Envío neto por unidad de este proveedor (vacío: el de las reglas)', tipo: 'number', valor: actual?.envio ?? '' },
      { id: 'fecha', etiqueta: 'Fecha del dato', tipo: 'date', requerido: true, valor: actual?.fecha ?? hoyISO() },
      { id: 'nota', etiqueta: 'Nota (lista, cotización, plazo…)', tipo: 'textarea', filas: 2, valor: actual?.nota ?? '' },
      ...(!actual ? [{ id: 'vigente', etiqueta: 'Usarlo como precio vigente', opciones: [['no', 'No (solo comparar)'], ['si', 'Sí']], valor: 'no' }] : []),
    ],
    alGuardar: async (v) => {
      const nombre = v.proveedor.trim();
      const tercero = costeo.proveedores.find((x) => x.nombre.toLowerCase() === nombre.toLowerCase()) ?? null;
      const precio = Math.round(Number(v.precio_compra));
      if (!(precio >= 0)) throw new Error('El precio debe ser un número.');
      const fila = {
        proveedor: tercero?.nombre ?? nombre, tercero_id: tercero?.id ?? null, precio_compra: precio, con_iva: v.con_iva === 'si',
        envio: v.envio === '' ? null : Math.max(0, Math.round(Number(v.envio))), fecha: v.fecha, nota: v.nota.trim() || null,
      };
      if (versiones.length) fila.version_id = v.version_id || null;
      const { error } = actual
        ? await ctx.api.from('cat_precios_compra').update(fila).eq('id', actual.id)
        : await ctx.api.from('cat_precios_compra').insert({ ...fila, empresa_id: ctx.empresa.id, producto_id: p.id, version_id: fila.version_id ?? null, vigente: v.vigente === 'si' });
      if (error) throw new Error(error.message);
      avisar('Precio guardado.'); alCambiar();
    },
  });
}

async function usar(ctx, x, alCambiar) {
  const { error } = await ctx.api.from('cat_precios_compra').update({ vigente: true }).eq('id', x.id);
  if (error) { avisar(error.message, 'error'); return; }
  avisar(`${x.proveedor} queda como precio vigente.`); alCambiar();
}

function quitar(ctx, x, alCambiar) {
  abrirFormulario({
    titulo: 'Quitar precio de proveedor', textoGuardar: 'Quitar', campos: [],
    mensaje: `Se quita el precio de ${x.proveedor} (${dinero(x.costo_neto)} neto).${x.vigente ? ' Era el vigente: queda vigente el dato más nuevo que quede.' : ''}`,
    alGuardar: async () => {
      const { error } = await ctx.api.from('cat_precios_compra').delete().eq('id', x.id);
      if (error) throw new Error(error.message);
      avisar('Precio quitado.'); alCambiar();
    },
  });
}

// ---------------------------------------------------------------- Pedir precio al proveedor por WhatsApp
// Arma el mensaje (producto, marca, SKU, camioneta y cantidad) y abre wa.me con el teléfono del proveedor
// (Clientes y proveedores); sin teléfono abre WhatsApp para elegir el contacto. No guarda nada: cuando el proveedor
// responde, el precio se anota con "Agregar precio de proveedor".
export async function pedirPrecio(ctx, { producto: p, version = null, costeo, lista = [] }) {
  const conFicha = costeo.proveedores;
  const sinFicha = [...new Set(costeo.precios.filter((x) => !x.tercero_id).map((x) => x.proveedor))]
    .filter((n) => !conFicha.some((t) => t.nombre.toLowerCase() === n.toLowerCase()));
  const deEste = new Set(lista.map((x) => x.tercero_id ?? x.proveedor));
  const opciones = [
    ...conFicha.map((t) => [`t:${t.id}`, `${t.nombre}${deEste.has(t.id) ? ' · ya vende este producto' : ''}${t.telefono ? '' : ' · sin teléfono'}`]),
    ...sinFicha.map((n) => [`n:${n}`, `${n} · sin ficha ni teléfono`]),
  ];
  const proveedorDe = (v) => (v?.startsWith('t:') ? conFicha.find((t) => t.id === v.slice(2)) : v?.startsWith('n:') ? { nombre: v.slice(2), contacto: '', telefono: '' } : null);
  const marca = p.marca_id ? (await ctx.api.from('cat_marcas').select('nombre').eq('id', p.marca_id).maybeSingle()).data?.nombre ?? '' : '';
  const empresa = ctx.empresa.nombre_fantasia || ctx.empresa.razon_social || '';
  const mensaje = (prov, cant) => {
    const n = Math.max(1, Number(cant) || 1);
    const que = [p.nombre, marca && !p.nombre.toLowerCase().includes(marca.toLowerCase()) ? marca : null, version?.sku || p.sku ? `SKU ${version?.sku || p.sku}` : null].filter(Boolean).join(', ');
    return [
      `Hola${prov?.contacto ? ` ${prov.contacto.split(' ')[0]}` : ''}, ¿me puedes cotizar ${n === 1 ? '1 unidad' : `${n} unidades`} de ${que}${version ? ` para ${nombreVersion(version)}` : ''}?`,
      'Necesito el precio (indicando si es neto o con IVA), el plazo de entrega y el costo de envío.',
      `Gracias.${empresa ? ` ${empresa}` : ''}`,
    ].join('\n');
  };
  const primero = opciones.find(([v]) => deEste.has(v.slice(2)))?.[0] ?? opciones[0]?.[0] ?? '';
  abrirFormulario({
    titulo: 'Pedir precio al proveedor',
    mensaje: `${p.nombre}${version ? ` · ${nombreVersion(version)}` : ''}. Se abre WhatsApp con el mensaje listo; cuando responda, anota el precio con "Agregar precio de proveedor".`,
    textoGuardar: 'Abrir WhatsApp',
    campos: [
      { id: 'proveedor', etiqueta: 'Proveedor', tipo: 'select', opciones: [['', 'Elegir en WhatsApp'], ...opciones], valor: primero,
        alCambiar: ({ valor, valores, poner }) => { const t = proveedorDe(valor); poner('telefono', t?.telefono ?? ''); poner('texto', mensaje(t, valores.cantidad)); } },
      { id: 'telefono', etiqueta: 'Teléfono', valor: proveedorDe(primero)?.telefono ?? '', ayuda: 'Sale de Clientes y proveedores. Vacío: WhatsApp pide elegir el contacto.' },
      { id: 'cantidad', etiqueta: 'Cantidad', tipo: 'number', valor: 1,
        alCambiar: ({ valor, valores, poner }) => poner('texto', mensaje(proveedorDe(valores.proveedor), valor)) },
      { id: 'texto', etiqueta: 'Mensaje', tipo: 'textarea', filas: 6, requerido: true, valor: mensaje(proveedorDe(primero), 1) },
    ],
    alGuardar: async (v) => {
      const url = enlaceWhatsapp(v.telefono, v.texto) ?? `https://wa.me/?text=${encodeURIComponent(v.texto)}`;
      window.open(url, '_blank', 'noopener');
    },
  });
}
