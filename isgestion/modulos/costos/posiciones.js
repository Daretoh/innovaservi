// Posiciones del documento (2026-12-15, pedido de Enzo: como el ingreso de guías en SAP). Cada ítem de la factura o
// boleta es una fila con su destino (patente, almacén, tercero a su cuenta, cotización, faena o gasto general) y su
// categoría. Un destino se puede poner a todas o a las marcadas; Enter baja y, con la fila vacía, repite el de arriba;
// "Partir" divide un ítem en dos. grupos() junta las posiciones por destino y categoría: cada grupo con su parte del
// total (IVA incluido), y siempre suman el total del documento (la diferencia de redondeo va en el grupo más grande).
// bloquePosiciones() le suma el cuadro de inventario y entrega las partes como las pide la base (Costos 025:
// fin_registrar_repartido y fin_repartir). Lo usan el lector, la ficha del gasto (repartir.js) y la Bandeja (rapido.js).
import { el } from '../../core/ui/dom.js?v=fca158e';
import { boton } from '../../core/ui/tabla.js?v=fca158e';
import { dinero, fechaLarga, hoyISO, sumarDias } from '../../core/ui/formato.js?v=fca158e';
import { normalizar } from '../../core/ui/combo.js?v=fca158e';

if (!document.getElementById('costos-pos-css')) {
  document.head.append(el('link', { id: 'costos-pos-css', rel: 'stylesheet', href: new URL('./posiciones.css?v=fca158e', import.meta.url).href }));
}
let secuencia = 0;
// Posiciones encendidas para todos (VB de Enzo, 2026-12-15); false vuelve al ingreso con un solo destino
export const CON_POSICIONES = true;
const cerca = (a, b) => b > 0 && Math.abs(a - b) <= Math.max(2, b * 0.005);

// ---- Destino en dos pasos (2026-12-15, pedido de Enzo: la lista mezclaba 213 patentes con bodegas, terceros y gasto
// general): primero a qué va (tipo) y después cuál, solo con los de ese tipo. Sin escribir se ofrecen los sugeridos
// (autos en el taller, terceros con cuenta, cotizaciones aceptadas); al escribir busca en todos los de ese tipo.
const TIPOS = [['vehiculo', 'Vehículo', 'Los del taller, o escribe la patente'], ['inventario', 'Inventario', 'Elige el almacén'], ['tercero', 'Tercero, a su cuenta', 'Escribe el nombre'],
  ['cotizacion', 'Cotización', 'N°, cliente o patente'], ['faena', 'Faena', 'Escribe la faena'], ['general', 'Gasto general', 'De la empresa']];
export function campoDestino({ destinos, inicial = null, tipoInicial = '', de = '', vacio = '¿A qué va?', alElegir = () => {}, alSeguir = () => {}, alRepetir = () => {} }) {
  const id = `pos-destinos-${++secuencia}`;
  let tipo = inicial?.tipo ?? tipoInicial; let valor = inicial; let enter = false; let conTeclado = false;
  const datos = el('datalist', { id });
  const selTipo = el('select', { class: 'campo pos-tipo', 'data-nativo': '', 'aria-label': `A qué va ${de}`.trim() }, el('option', { value: '' }, vacio),
    TIPOS.filter(([t]) => destinos.some((d) => d.tipo === t)).map(([t, n]) => el('option', { value: t }, n)));
  const cual = el('input', { class: 'campo pos-cual', list: id, 'data-planilla': '', 'data-sin-sugerencias': 'No existe: elige uno de la lista', spellcheck: 'false', 'aria-label': `Cuál ${de}`.trim() });
  const deTipo = () => destinos.filter((d) => d.tipo === tipo);
  const ofrecer = (todos) => { const l = deTipo(); const s = l.filter((d) => d.sugerido); datos.replaceChildren(...(todos || !s.length ? l : s).map((d) => el('option', { value: d.texto }))); };
  const pintar = () => {
    selTipo.value = tipo; cual.value = valor && tipo !== 'general' ? valor.texto : '';
    cual.disabled = !tipo || tipo === 'general'; cual.placeholder = TIPOS.find(([t]) => t === tipo)?.[2] ?? '';
    marcar(); ofrecer(false);
  };
  const marcar = () => { selTipo.classList.toggle('campo-error', !tipo); cual.classList.toggle('campo-error', !!tipo && !valor); };
  selTipo.addEventListener('mousedown', () => { conTeclado = false; });
  selTipo.addEventListener('keydown', (ev) => {
    conTeclado = true;
    if (ev.key !== 'Enter') return;
    ev.preventDefault();
    if (!tipo) alRepetir(); else if (!valor) cual.focus(); else alSeguir();
  });
  selTipo.addEventListener('change', () => {
    tipo = selTipo.value; const l = deTipo(); valor = l.length === 1 ? l[0] : null;
    pintar(); alElegir(valor, tipo);
    if (tipo && !valor && !conTeclado) cual.focus();
  });
  cual.addEventListener('focus', () => ofrecer(!!cual.value.trim() && !valor));
  cual.addEventListener('mousedown', () => ofrecer(false));
  cual.addEventListener('input', () => ofrecer(!!cual.value.trim()));
  cual.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter') return;
    enter = true; setTimeout(() => { enter = false; }, 0);
    if (valor && cual.value === valor.texto) { ev.preventDefault(); alSeguir(); }
  });
  cual.addEventListener('change', () => {
    const t = normalizar(cual.value); const d = t ? deTipo().find((x) => normalizar(x.texto) === t) ?? null : null;
    const otro = d !== valor; valor = d; marcar();
    if (otro) alElegir(valor, tipo);
    if (enter && d) alSeguir();
  });
  pintar();
  return {
    nodo: el('div', { class: 'pos-dest' }, selTipo, cual, datos), valor: () => valor,
    poner(d) { valor = d; tipo = d?.tipo ?? ''; pintar(); },
    enfocar() { const c = tipo && !valor ? cual : selTipo; c.focus(); },
  };
}

// destinos: [{ id, tipo, valor, texto, corto, donde }]; tipo: vehiculo | inventario | tercero | cotizacion | faena | general
// categoriaInicial: la de las posiciones nuevas; categoriaInventario: la que toman las que van a un almacén
export function editorPosiciones({ destinos, categorias, categoriaInicial = '', categoriaInventario, destinoInicial = null, alCambiar = () => {} }) {
  let filas = []; let base = 0; let total = 0; let netoDoc = 0; let conIva = false; let huella = null; let medida = null; let ultimosItems = [];
  let campos = [];

  const cuerpo = el('div', { class: 'pos-filas' });
  const resumen = el('div', { class: 'pos-resumen' });
  const pie = el('p', { class: 'aviso-bandeja', role: 'status' });
  const cabMonto = el('span', { class: 'num' }, 'Monto');
  const etiquetaTodas = el('span', { class: 'pos-todas-t' }, 'Destino para todas');

  const poner = (f, d) => {
    const antes = f.destino; f.destino = d;
    if (d?.tipo === 'inventario' && categoriaInventario) f.categoria = categoriaInventario;
    else if (antes?.tipo === 'inventario' && f.categoria === categoriaInventario) f.categoria = categoriaInicial;
  };

  // ---- Para todas o para las marcadas
  const todas = campoDestino({ destinos, de: 'todo', vacio: 'Elige…', alSeguir: () => aplicar() });
  todas.nodo.classList.add('sin-marca');
  const aplicar = () => {
    const d = todas.valor(); if (!d) { todas.enfocar(); return; }
    const m = filas.filter((f) => f.marcada);
    for (const f of m.length ? m : filas) { poner(f, d); f.marcada = false; }
    todas.poner(null); pintar();
  };

  const irA = (i) => setTimeout(() => { campos[i]?.enfocar(); }, 0);
  const partida = (f) => filas.filter((x) => x.item === f.item).length > 1;

  const pintarFila = (f, i) => {
    const categoria = el('select', { class: 'campo pos-categoria', 'aria-label': `Categoría de ${f.nombre}` }, el('option', { value: '' }, 'Elige la categoría'), categorias.map((c) => el('option', { value: c.id }, c.nombre)));
    categoria.value = f.categoria;
    categoria.addEventListener('change', () => { f.categoria = categoria.value; f.catTocada = true;
      const vacias = filas.filter((x) => !x.categoria);   // sin propuesta: la misma para las que faltan
      if (f.categoria && vacias.length) { for (const x of vacias) x.categoria = f.categoria; pintar(); } else cambio();
    });
    const campo = campoDestino({ destinos, inicial: f.destino, tipoInicial: f.tipo, de: f.nombre, vacio: i ? 'Enter: igual que arriba' : '¿A qué va?',
      alElegir: (d, tipo) => { f.tipo = tipo; poner(f, d); categoria.value = f.categoria; cambio(); },
      alSeguir: () => irA(i + 1),
      alRepetir: () => { if (!i || !filas[i - 1].destino) return; poner(f, filas[i - 1].destino); campo.poner(f.destino); categoria.value = f.categoria; cambio(); irA(i + 1); } });
    campos[i] = campo;
    const marca = el('input', { type: 'checkbox', checked: f.marcada, 'aria-label': `Marcar ${f.nombre}`, onchange: (ev) => { f.marcada = ev.target.checked; pintarTodas(); } });
    const dividida = partida(f);
    let monto = el('span', { class: 'num pos-monto' }, dinero(f.monto));
    if (dividida) {
      monto = el('input', { class: 'campo campo-num pos-monto', inputmode: 'numeric', value: String(f.monto), 'aria-label': `Monto de esta parte de ${f.nombre}` });
      monto.addEventListener('change', () => {   // la otra parte toma el resto del ítem
        const otra = filas.filter((x) => x.item === f.item && x !== f).pop(); const suma = f.monto + otra.monto;
        f.monto = Math.max(0, Math.min(suma, Number(monto.value.replace(/\D/g, '')) || 0)); otra.monto = suma - f.monto; pintar();
      });
    }
    const partir = boton(dividida ? 'Juntar' : 'Partir', {
      title: dividida ? 'Volver a dejar el ítem en una sola posición' : 'Dividir este ítem en dos destinos',
      onclick: () => {
        if (dividida) {
          f.monto = filas.filter((x) => x.item === f.item).reduce((s, x) => s + x.monto, 0);
          filas = filas.filter((x) => x === f || x.item !== f.item);
        } else {
          const mitad = Math.floor(f.monto / 2);
          filas.splice(i + 1, 0, { ...f, monto: f.monto - mitad, destino: null, tipo: '', marcada: false, categoria: f.destino?.tipo === 'inventario' ? categoriaInicial : f.categoria });
          f.monto = mitad;
        }
        pintar();
      },
    });
    partir.classList.add('pos-partir');
    return el('div', { class: 'pos-fila' }, marca, el('span', { class: 'pos-n' }, String((i + 1) * 10)),
      el('span', { class: 'pos-item' }, f.nombre, dividida ? el('span', { class: 'texto-suave texto-chico' }, ' (parte)') : f.cant && f.cant !== 1 ? el('span', { class: 'texto-suave texto-chico' }, ` × ${f.cant}`) : null),
      monto, campo.nodo, categoria, partir);
  };

  const pintarTodas = () => {
    const n = filas.filter((f) => f.marcada).length;
    etiquetaTodas.textContent = n ? `Destino para ${n === 1 ? 'la marcada' : `las ${n} marcadas`}` : 'Destino para todas';
  };
  const pintar = () => { campos = []; cuerpo.replaceChildren(...filas.map(pintarFila)); pintarTodas(); cambio(); };

  // Posiciones por destino y categoría, con su parte del total
  const grupos = () => {
    const m = new Map();
    for (const f of filas) {
      if (!f.destino) continue;
      const k = `${f.destino.id}|${f.categoria}`;
      if (!m.has(k)) m.set(k, { destino: f.destino, categoria: f.categoria, posiciones: [], monto: 0 });
      const g = m.get(k); f.parte = partida(f); g.posiciones.push(f); g.monto += f.monto;
    }
    const l = [...m.values()];
    for (const g of l) { g.total = base ? Math.round((g.monto * total) / base) : 0; g.neto = base ? Math.round((g.monto * netoDoc) / base) : 0; }
    if (l.length && filas.every((f) => f.destino)) {
      const mayor = l.reduce((a, g) => (g.monto > a.monto ? g : a));
      mayor.total += total - l.reduce((s, g) => s + g.total, 0); mayor.neto += netoDoc - l.reduce((s, g) => s + g.neto, 0);
    }
    return l;
  };
  const falta = () => {
    const sin = filas.filter((f) => !f.destino).length;
    if (sin) return sin === 1 ? 'Falta el destino de 1 posición.' : `Falta el destino de ${sin} posiciones.`;
    const sinCat = filas.filter((f) => !f.categoria).length;
    if (sinCat) return sinCat === 1 ? 'Falta la categoría de 1 posición.' : `Falta la categoría de ${sinCat} posiciones.`;
    if (filas.some((f) => f.monto <= 0 && partida(f))) return 'Una posición partida quedó sin monto.';
    if (total > 0 && grupos().some((g) => g.total <= 0)) return 'Un destino quedó en $0: júntalo con otro.';
    if (new Set(filas.filter((f) => f.destino?.tipo === 'inventario').map((f) => f.destino.id)).size > 1) return 'Elige un solo almacén por documento (después puedes hacer un traslado).';
    return null;
  };
  const cambio = () => {
    const f = falta(); const l = grupos();
    pie.className = `aviso-bandeja ${f ? 'lec-mal' : 'lec-ok'}`;
    pie.textContent = f ?? (l.length > 1 ? `${l.length} destinos que suman ${dinero(total)}: cuadra con el documento.` : 'Todo va al mismo destino.');
    const nombreCat = new Map(categorias.map((c) => [c.id, c.nombre]));
    resumen.hidden = l.length < 2;
    resumen.replaceChildren(el('strong', {}, `Cómo queda${conIva ? ' (con IVA)' : ''}`), ...l.map((g) => el('div', { class: 'pos-grupo' },
      el('span', {}, el('strong', {}, g.destino.corto), ` · ${nombreCat.get(g.categoria) ?? ''}`, el('span', { class: 'texto-suave texto-chico' }, ` ${g.destino.donde}`)),
      el('strong', { class: 'num' }, dinero(g.total)))));
    alCambiar(l);
  };

  // Ítems leídos y montos del documento. Si el detalle no suma el neto, lo que falta queda como una posición más.
  const armar = () => {
    const { neto, exento, total: t, factura } = medida;
    total = t ?? 0; conIva = !!factura; netoDoc = factura ? total - (medida.iva ?? 0) : total;
    const items = ultimosItems.filter((x) => Number(x.monto ?? (x.precio ?? 0) * (x.cant || 1)) > 0);
    const marca = JSON.stringify([items.map((x) => [x.nombre, x.monto]), items.length ? [neto, exento, total] : 0]);
    if (marca !== huella) {
      huella = marca;
      const previo = new Map(filas.filter((f) => f.destino).map((f) => [f.nombre, f]));
      filas = items.map((x, i) => ({ item: i, nombre: x.nombre || `Ítem ${i + 1}`, cant: Number(x.cant) || 1, monto: Math.round(Number(x.monto ?? x.precio * (x.cant || 1))), destino: destinoInicial, categoria: categoriaInicial, marcada: false }));
      const suma = filas.reduce((s, f) => s + f.monto, 0);
      const esperado = [(neto ?? 0) + (exento ?? 0), neto, total].filter((x) => x > 0);
      if (filas.length && !esperado.some((x) => cerca(suma, x)) && esperado.length && suma < esperado[0]) {
        filas.push({ item: -1, nombre: 'Lo que no salió en el detalle', cant: 1, monto: esperado[0] - suma, destino: destinoInicial, categoria: categoriaInicial, marcada: false });
      }
      if (!filas.length) filas = [{ item: 0, nombre: 'Todo el documento', cant: 1, monto: total, destino: destinoInicial, categoria: categoriaInicial, marcada: false }];
      for (const f of filas) { const p = previo.get(f.nombre); if (p) { f.destino = p.destino; f.categoria = p.categoria; } }
    }
    // Sin detalle: la única posición (entera o partida en dos) sigue al total
    if (!items.length) {
      const s = filas.reduce((a, f) => a + f.monto, 0);
      if (s !== total) { let r = total; filas.forEach((f, i) => { f.monto = i === filas.length - 1 ? r : s ? Math.round((f.monto * total) / s) : 0; r -= f.monto; }); }
    }
    base = filas.reduce((s, f) => s + f.monto, 0);
    cabMonto.textContent = conIva && items.length ? 'Neto' : 'Monto';
    pintar();
  };
  const alMedir = (v, factura) => {
    const n = { neto: v.neto, iva: v.iva, exento: v.exento, total: v.total, factura };
    if (JSON.stringify(n) === JSON.stringify(medida)) return;
    medida = n; armar();
  };

  return {
    nodo: el('div', { class: 'pos-editor' },
      el('div', {}, el('h3', {}, 'Posiciones'), el('p', { class: 'texto-suave texto-chico' }, 'Elige a qué va cada ítem y después cuál. Si todo va a lo mismo, usa Destino para todas.')),
      el('div', { class: 'pos-todas' }, etiquetaTodas, todas.nodo, boton('Aplicar', { icono: 'check', onclick: aplicar })),
      el('div', { class: 'pos-fila pos-cab', 'aria-hidden': 'true' }, el('span'), el('span', {}, 'Pos.'), el('span', {}, 'Ítem'), cabMonto, el('span', {}, 'A qué va y cuál'), el('span', {}, 'Categoría'), el('span')),
      cuerpo, pie, resumen),
    cargar(items, v, factura) { ultimosItems = items ?? []; medida = null; alMedir(v, factura); },
    montos: alMedir,
    // Reparto ya guardado: [{ item, nombre, cant, monto, destino, categoria }]
    cargarReparto(lista, v, factura) {
      ultimosItems = lista; medida = null; alMedir(v, factura);
      filas = lista.map((x) => ({ ...x, marcada: false, catTocada: true }));
      base = filas.reduce((s, f) => s + f.monto, 0); pintar();
    },
    grupos, falta,
    // Categoría propuesta (la última usada con ese proveedor): cambia solo las que nadie eligió a mano
    proponerCategoria(id) {
      if (!id || id === categoriaInicial || !categorias.some((c) => c.id === id)) return;
      const antes = categoriaInicial; categoriaInicial = id;
      for (const f of filas) if (!f.catTocada && f.categoria === antes) f.categoria = id;
      pintar();
    },
    enfocarFalta() { const i = filas.findIndex((f) => !f.destino); if (i >= 0) irA(i); },
  };
}

// ---- Destinos: cada uno con las columnas que guarda en el gasto (cols)
const nombreT = (t) => t?.nombre_fantasia || t?.razon_social || '';
const VACIO = { patente: null, orden_id: null, faena_id: null, a_cuenta_de: null, cot_grupo_id: null };
const nCot = (n) => String(n).padStart(6, '0');

// vehiculos: [{ id, patente, marca, modelo, terceros }]; ordenes: las abiertas [{ id, vehiculo_id }] (si hay una sola, el
// gasto queda ligado a ella y el auto se sugiere); conCuenta: ids de terceros con compras a su cuenta; gruposCot: cot_grupos con cot_cotizaciones; deOrden: la orden desde la que se entró
export function destinosPosiciones({ almacenes = [], vehiculos = [], ordenes = [], gruposCot = [], faenas = [], terceros = [], conCuenta = [], deOrden = null }) {
  const l = [{ id: 'general', tipo: 'general', texto: 'Gasto general', corto: 'GENERAL', donde: 'Gastos de la empresa', cols: VACIO }];
  for (const a of almacenes) l.push({ id: `inv:${a.id}`, tipo: 'inventario', valor: a.id, texto: a.nombre, corto: a.nombre.toUpperCase(), donde: 'Entra al inventario', cols: VACIO });
  for (const x of vehiculos) {
    const abiertas = ordenes.filter((o) => o.vehiculo_id === x.id);
    l.push({ id: `veh:${x.id}`, tipo: 'vehiculo', valor: x.id, texto: [x.patente, [x.marca, x.modelo].filter(Boolean).join(' '), nombreT(x.terceros)].filter(Boolean).join(' · '), corto: x.patente, donde: 'Costos de ese vehículo', sugerido: abiertas.length > 0 || deOrden?.vehiculo_id === x.id,
      cols: { ...VACIO, patente: x.patente, orden_id: deOrden?.vehiculo_id === x.id ? deOrden.id : abiertas.length === 1 ? abiertas[0].id : null } });
  }
  for (const g of gruposCot) l.push({ id: `cot:${g.id}`, tipo: 'cotizacion', valor: g.id, texto: [nCot(g.cot_cotizaciones.numero), g.titulo, g.patente, g.cot_cotizaciones.cliente_nombre].filter(Boolean).join(' · '), corto: `Cotización ${Number(g.cot_cotizaciones.numero)}`, donde: 'Costo real de esa venta', sugerido: g.cot_cotizaciones.estado === 'aceptada',
    cols: { ...VACIO, cot_grupo_id: g.id, patente: g.patente ?? null, orden_id: g.orden_id ?? null } });
  for (const f of faenas) l.push({ id: `fae:${f.id}`, tipo: 'faena', valor: f.id, texto: `${fechaLarga(f.fecha_inicio)} · ${f.titulo}`, corto: f.titulo, donde: `Faena del ${fechaLarga(f.fecha_inicio)}`, cols: { ...VACIO, faena_id: f.id } });
  for (const t of terceros) if (t.tipo?.includes('proveedor')) l.push({ id: `ter:${t.id}`, tipo: 'tercero', valor: t.id, texto: nombreT(t), corto: nombreT(t), sugerido: conCuenta.includes(t.id), donde: 'Se le descuenta de su cuenta', cols: { ...VACIO, a_cuenta_de: t.id } });
  // Dos destinos con el mismo texto (ej.: dos faenas iguales el mismo día): se distinguen para poder elegir el correcto
  const vistos = new Map();
  for (const d of l) { const k = `${d.tipo}|${normalizar(d.texto)}`; const n = (vistos.get(k) ?? 0) + 1; vistos.set(k, n); if (n > 1) d.texto += ` (${n})`; }
  return l;
}

// Terceros a los que ya se les compró a su cuenta: se ofrecen primero (solo orden: si falla, se listan todos)
export const tercerosConCuenta = async (ctx) => [...new Set(((await ctx.api.from('fin_registros').select('a_cuenta_de').eq('empresa_id', ctx.empresa.id).not('a_cuenta_de', 'is', null).is('deleted_at', null)
  .order('created_at', { ascending: false }).limit(300)).data ?? []).map((r) => r.a_cuenta_de))];

// Trae lo que hace falta para elegir destino (la ficha del gasto y la Bandeja; el lector ya lo tiene cargado)
export async function cargarDestinos(ctx, base) {
  const e = ctx.empresa.id; const nada = Promise.resolve({ data: [] }); const dias = (n) => sumarDias(hoyISO(), n);
  const conInv = ctx.puede('inventario', 'crear');
  const [inv, veh, ord, cot, fae, cta] = await Promise.all([
    conInv ? import('../inventario/entrada-gasto.js?v=fca158e').then(async (m) => ({ mod: m, datos: await m.datosEntrada(ctx) })) : null,
    ctx.puede('taller', 'ver') ? ctx.api.from('tal_vehiculos').select('id, patente, marca, modelo, terceros(razon_social, nombre_fantasia)').eq('empresa_id', e).is('deleted_at', null).order('patente') : nada,
    ctx.puede('taller', 'ver') ? ctx.api.from('tal_ordenes').select('id, vehiculo_id').eq('empresa_id', e).not('estado', 'in', '(entregado,anulada)') : nada,
    ctx.puede('cotizaciones', 'ver') ? ctx.api.from('cot_grupos').select('id, titulo, patente, orden_id, cot_cotizaciones!inner(id, numero, cliente_nombre, estado, fecha, madre_id, deleted_at)').eq('empresa_id', e)
      .in('cot_cotizaciones.estado', ['borrador', 'enviada', 'aceptada']).is('cot_cotizaciones.deleted_at', null).is('cot_cotizaciones.madre_id', null).gte('cot_cotizaciones.fecha', dias(-180)) : nada,
    ctx.puede('ope', 'ver') ? ctx.api.from('ope_faenas').select('id, titulo, fecha_inicio, fecha_fin').eq('empresa_id', e).is('deleted_at', null).neq('estado', 'cancelada')
      .gte('fecha_fin', dias(-120)).lte('fecha_inicio', dias(30)).order('fecha_inicio', { ascending: false }) : nada,
    tercerosConCuenta(ctx),
  ]);
  for (const r of [veh, ord, cot, fae]) if (r.error) throw new Error(r.error.message);
  return { inv, destinos: destinosPosiciones({ almacenes: inv?.datos.almacenes ?? [], vehiculos: veh.data, ordenes: ord.data, faenas: fae.data, terceros: base.terceros, conCuenta: cta,
    gruposCot: [...cot.data].sort((a, b) => b.cot_cotizaciones.numero - a.cot_cotizaciones.numero) }) };
}

const COLS = Object.keys(VACIO);
// El destino que ya tiene un gasto: conserva exactamente sus columnas (ej.: la orden a la que está ligado, aunque esté entregada)
export function destinoDeFila(r, destinos, almacenId = null) {
  const cols = Object.fromEntries(COLS.map((k) => [k, r[k] ?? null]));
  const inv = r.posiciones?.destino?.startsWith('inv:') ? r.posiciones.destino : r.documento_id && almacenId ? `inv:${almacenId}` : null;
  const limpia = (p) => String(p ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const d = inv ? destinos.find((x) => x.id === inv)
    : r.cot_grupo_id ? destinos.find((x) => x.id === `cot:${r.cot_grupo_id}`) : r.a_cuenta_de ? destinos.find((x) => x.id === `ter:${r.a_cuenta_de}`)
    : r.faena_id ? destinos.find((x) => x.id === `fae:${r.faena_id}`) : r.patente ? destinos.find((x) => x.tipo === 'vehiculo' && limpia(x.cols.patente) === limpia(r.patente))
    : r.orden_id ? null : destinos.find((x) => x.id === 'general');
  const ya = !!r.documento_id;
  if (d) { d.cols = cols; d.yaEntro = ya; return d; }
  const corto = inv ? 'INVENTARIO' : r.cot_grupo_id ? 'Cotización anterior' : r.a_cuenta_de ? 'Tercero' : r.faena_id ? 'Faena anterior' : r.patente ?? 'Orden anterior';
  const nuevo = { id: inv ?? `fila:${r.id}`, tipo: inv ? 'inventario' : r.cot_grupo_id ? 'cotizacion' : r.a_cuenta_de ? 'tercero' : r.faena_id ? 'faena' : 'vehiculo', valor: null, texto: `${corto} · destino actual`, corto, donde: 'Como está hoy', cols, yaEntro: ya };
  destinos.push(nuevo); return nuevo;
}

// Editor + cuadro de inventario. partes(concepto): lo que pide la base; lanza un Error si falta algo.
// inv: { mod, datos } de Inventario (null si no puede ingresar stock)
export function bloquePosiciones(ctx, { destinos, categorias, categoriaInicial = '', destinoInicial = null, inv = null, alCambiar = () => {} }) {
  const edInv = inv && inv.datos.almacenes.length ? inv.mod.editorEntrada(ctx, inv.datos) : null;
  if (edInv) edInv.nodo.querySelector('.form-fila').style.display = 'none';   // el almacén es el destino elegido
  const caja = el('div', { class: 'lec-inventario', hidden: true }, el('p', { class: 'texto-suave texto-chico' }, 'Lo que entra al almacén: elige el producto del inventario que corresponde a cada ítem.'), edInv?.nodo);
  let huella = '';
  const deAlmacen = (g) => g.destino.tipo === 'inventario' && !g.destino.yaEntro;
  const pos = editorPosiciones({ destinos, categorias, categoriaInicial, categoriaInventario: categorias.find((c) => c.clase === 'inventario')?.id ?? null, destinoInicial,
    alCambiar: (grupos) => {
      const l = edInv ? grupos.filter(deAlmacen) : [];
      caja.hidden = !l.length;
      const items = l.flatMap((g) => g.posiciones).map((f) => ({ nombre: f.nombre, cant: f.parte ? 1 : f.cant, monto: f.monto }));
      const h = l.length ? JSON.stringify([l[0].destino.id, items]) : '';
      if (h && h !== huella) { edInv.cargarItems(items); edInv.ponerNeto(l.reduce((s, g) => s + g.monto, 0)); }
      huella = h; alCambiar(grupos);
    } });
  return {
    pos, nodo: el('div', { class: 'pos-bloque' }, pos.nodo, caja),
    partes(concepto) {
      const falta = pos.falta(); if (falta) { pos.enfocarFalta(); throw new Error(falta); }
      const grupos = pos.grupos(); let stock = null;
      if (grupos.some(deAlmacen)) {
        try { stock = edInv.valores(); } catch (err) { caja.scrollIntoView({ behavior: 'smooth', block: 'center' }); throw new Error(err.message.replace(' (o desmarca "Entra a inventario")', ' o cambia el destino')); }
      }
      let puesto = false;
      return grupos.map((g) => {
        const items = g.posiciones.map((f) => ({ n: f.item, nombre: f.nombre, cant: f.cant, monto: f.monto }));
        const detalle = items.length === 1 && items[0].nombre === 'Todo el documento' ? '' : `${items[0].nombre}${items.length > 1 ? ` y ${items.length - 1} más` : ''}`.slice(0, 90);
        const entra = !!stock && deAlmacen(g) && !puesto; if (entra) puesto = true;
        return { destino: g.destino.id, categoria_id: g.categoria, concepto: [concepto, detalle].filter(Boolean).join(' · '), ...g.destino.cols, total: g.total, neto: g.neto, iva: g.total - g.neto, items,
          ...(entra ? { almacen_id: g.destino.valor, lineas: stock.lineas } : {}) };
      });
    },
  };
}
