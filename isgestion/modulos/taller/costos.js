// Costos con la patente (como el OS, 2026-10-22): en la orden del taller, los gastos de Costos y gastos registrados con
// la patente del vehículo: los de esta visita (entre el ingreso y la entrega, o ligados a la orden), los de otras
// visitas y lo que queda por pagar. Cada uno abre su registro. Requiere permiso de ver Costos.
// Trabajo de un tercero (2026-10-28): p. ej. desabolladura y pintura de un contratista, que cobra su parte; queda como
// gasto suyo ligado a la orden, por pagar (y en su cuenta si la lleva: Costos → Proveedores y cuentas). Las compras hechas por cuenta de un tercero
// (fin_registros.a_cuenta_de) se muestran aparte: no son costo de la empresa, se le descuentan a él.
// Cada fila dice qué es (Mano de obra del contratista o Material) y cómo se paga; "A servicios" la cobra en la orden con nuestro margen.
// Varios en una línea (2026-12-14, pedido de Enzo, Taller 022): se marcan con la casilla y "Pasar a Servicios" los deja como
// UN servicio (nombre editable, precio = suma de los costos con o sin margen). La línea guarda sus gastos en
// tal_orden_servicios.costos: esos costos quedan "En servicios" y la base no deja ponerlos en otra línea.
import { el } from '../../core/ui/dom.js?v=38615376';
import { boton } from '../../core/ui/tabla.js?v=38615376';
import { abrirFormulario } from '../../core/ui/modal.js?v=38615376';
import { avisar } from '../../core/ui/aviso.js?v=38615376';
import { dinero, fechaLarga, diaLocal, hoyISO } from '../../core/ui/formato.js?v=38615376';
import { nombreVehiculo } from './datos.js?v=38615376';
import { botonesCompra } from './abonos.js?v=38615376';

const nombreT = (t) => t?.nombre_fantasia || t?.razon_social || '';

export async function seccionCostosPatente(ctx, o, v) {
  if (!v?.patente || !ctx.puede('costos', 'ver')) return null;
  // Los gastos y los contratistas con cuenta corriente a la vez (2026-12-10, velocidad)
  const [{ data, error }, { data: cuentas }] = await Promise.all([
    ctx.api.from('fin_registros')
      .select('id, fecha, concepto, total, neto, doc_tipo, estado_pago, orden_id, a_cuenta_de, tercero_id, categoria:fin_categorias(nombre), proveedor:terceros!fin_registros_tercero_id_fkey(razon_social, nombre_fantasia), cuenta:terceros!fin_registros_a_cuenta_de_fkey(razon_social, nombre_fantasia)')
      .eq('empresa_id', ctx.empresa.id).or(`patente.eq."${v.patente}",orden_id.eq.${o.id}`).eq('tipo', 'gasto')   // también lo ligado a la orden con la patente mal escrita
      .is('deleted_at', null).order('fecha', { ascending: false }),
    // Contratistas con cuenta corriente: sus trabajos no se pagan uno a uno, van al saldo de su cuenta
    ctx.api.from('fin_proveedores').select('tercero_id').eq('empresa_id', ctx.empresa.id).eq('modalidad', 'cuenta'),
  ]);
  if (error) return null;
  const conCuenta = new Set((cuentas ?? []).map((c) => c.tercero_id));
  const porSaldo = (r) => r.estado_pago !== 'pagado' && conCuenta.has(r.tercero_id);
  const puedeCrear = ctx.puede('costos', 'crear');
  if (!data.length && !puedeCrear) return null;
  const desde = diaLocal(o.ingreso_at) || o.fecha_cita || diaLocal(o.created_at);
  const hasta = diaLocal(o.entregado_at) || hoyISO();
  const estaVisita = (r) => r.orden_id === o.id || (r.fecha >= desde && r.fecha <= hasta);
  const propios = data.filter((r) => !r.a_cuenta_de); const aCuenta = data.filter((r) => r.a_cuenta_de);
  const visita = propios.filter(estaVisita); const otras = propios.filter((r) => !estaVisita(r));
  const suma = (l) => l.reduce((s, r) => s + Number(r.total || 0), 0);
  const porPagar = suma(data.filter((r) => r.estado_pago !== 'pagado' && !porSaldo(r)));
  const puedeCobrar = ctx.puede('taller', 'editar') && !o.cobrado && o.estado !== 'anulada';
  const lineas = o.tal_orden_servicios ?? [];
  // Qué gastos ya están dentro de un servicio (de esta orden o de otra): Taller 022
  const enLinea = new Map();
  for (let i = 0; i < data.length; i += 80) {
    const ids = data.slice(i, i + 80).map((r) => r.id);
    const { data: ls } = await ctx.api.from('tal_orden_servicios').select('orden_id, nombre, costos').overlaps('costos', ids);
    for (const l of ls ?? []) for (const id of l.costos ?? []) enLinea.set(id, l);
  }
  const enServicios = (r) => enLinea.has(r.id) || lineas.some((l) => l.nombre === r.concepto);
  const marcados = new Set();
  const barra = el('div', { style: 'display:none;position:sticky;bottom:8px;z-index:5;align-items:center;gap:8px 12px;flex-wrap:wrap;margin-top:10px;padding:8px 12px;border:1px solid var(--borde);border-radius:10px;background:var(--superficie);box-shadow:0 4px 14px rgba(0,0,0,.12)' });
  const pintarBarra = () => {
    const sel = data.filter((r) => marcados.has(r.id));
    barra.style.display = sel.length ? 'flex' : 'none';
    barra.replaceChildren(
      el('span', {}, el('strong', {}, `${sel.length} ${sel.length === 1 ? 'costo' : 'costos'}`), ` · ${dinero(sel.reduce((s, r) => s + costoNeto(r), 0))} neto`),
      el('span', { style: 'margin-left:auto;display:flex;gap:6px;flex-wrap:wrap' },
        boton('Quitar marcas', { class: 'boton boton-secundario boton-chico', onclick: () => { marcados.clear(); barra.closest('.doc-grupo')?.querySelectorAll('input[data-costo]').forEach((c) => { c.checked = false; }); pintarBarra(); } }),
        boton('Pasar a Servicios', { icono: 'mas', class: 'boton boton-chico', onclick: () => aServicios(ctx, o, sel, lineas) })));
  };
  // Mano de obra o Material según la categoría del gasto (2026-11-10: una ampolleta comprada sin boleta salía como mano de obra);
  // sin categoría, como antes: documento "otro" de un proveedor = trabajo de un contratista
  const esContratista = (r) => (r.categoria?.nombre ? /tercero|mano de obra|desabollad|pintura|contratista/i.test(r.categoria.nombre) : !!(r.doc_tipo === 'otro' && r.tercero_id));
  const fila = (r) => {
    const quien = nombreT(r.proveedor);
    const yaEsta = enServicios(r);
    const marcable = puedeCobrar && !r.a_cuenta_de && !yaEsta;
    return el('div', { class: 'doc-fila' },
      marcable ? el('input', { type: 'checkbox', 'data-costo': r.id, title: 'Marcar para pasar junto con otros a un solo servicio', style: 'width:18px;height:18px;flex:none', onchange: (e) => { if (e.target.checked) marcados.add(r.id); else marcados.delete(r.id); pintarBarra(); } }) : null,
      el('span', { class: `chip ${esContratista(r) ? 'chip-prox' : 'chip-pend'}` }, esContratista(r) ? 'Mano de obra' : 'Material'),
      el('a', { class: 'doc-nombre', href: ctx.ruta('costos.registro', { id: r.id }) }, el('strong', {}, r.concepto),
        el('span', { class: 'texto-suave texto-chico' }, `${esContratista(r) && quien ? `${quien} · ` : ''}${fechaLarga(r.fecha)}`, r.a_cuenta_de ? ` · por cuenta de ${nombreT(r.cuenta)}` : '')),
      el('span', {}, dinero(r.total)),
      porSaldo(r) ? el('a', { class: 'chip chip-na', href: ctx.ruta('costos.cuenta', { t: r.tercero_id }), title: 'No se paga por trabajo: suma al saldo de su cuenta' }, 'En su cuenta')
        : r.estado_pago !== 'pagado' ? el('span', { class: 'chip chip-prox' }, 'Por pagar') : el('span', { class: 'chip chip-ok' }, 'Pagado'),
      r.a_cuenta_de ? null : yaEsta ? el('span', { class: 'chip chip-na', title: enLinea.has(r.id) ? `Dentro del servicio "${enLinea.get(r.id).nombre}"${enLinea.get(r.id).orden_id !== o.id ? ' de otra orden' : ''}` : '' }, enLinea.has(r.id) && enLinea.get(r.id).orden_id !== o.id ? 'En otra orden' : 'En servicios')
        : puedeCobrar ? boton('A servicios', { icono: 'mas', class: 'boton boton-secundario boton-chico', title: 'Cobrar este costo en la orden, con nuestro margen', onclick: () => aServicios(ctx, o, [r], lineas) }) : null);
  };
  return el('div', { class: 'ficha doc-grupo' },
    el('div', { class: 'listado-cabecera' }, el('h2', {}, 'Costos con la patente'),
      puedeCrear ? el('div', { class: 'listado-acciones' },
        botonesCompra(ctx, o, { chico: false }),
        boton('Trabajo de un tercero', { icono: 'mas', title: 'Ej.: desabolladura y pintura de un contratista', onclick: () => trabajoTercero(ctx, o, v) })) : null),
    data.length ? el('div', { class: 'cobro-resumen' },
      el('div', {}, el('span', {}, 'Esta visita'), el('strong', {}, dinero(suma(visita)))),
      visita.length ? el('div', {}, el('span', {}, 'Mano de obra'), el('span', {}, dinero(suma(visita.filter(esContratista))))) : null,
      visita.length ? el('div', {}, el('span', {}, 'Material'), el('span', {}, dinero(suma(visita.filter((r) => !esContratista(r)))))) : null,
      otras.length ? el('div', {}, el('span', {}, 'Otras visitas'), el('span', {}, dinero(suma(otras)))) : null,
      aCuenta.length ? el('div', {}, el('span', {}, 'Por cuenta de terceros'), el('span', { class: 'texto-suave' }, dinero(suma(aCuenta)))) : null,
      porPagar ? el('div', {}, el('span', {}, 'Por pagar'), el('span', { class: 'pct-mal' }, dinero(porPagar))) : null)
      : el('p', { class: 'texto-suave texto-chico' }, 'Sin costos con esta patente.'),
    visita.map(fila),
    aCuenta.length ? el('details', {}, el('summary', { class: 'texto-suave' }, `Compras por cuenta de terceros (${aCuenta.length}): se les descuentan, no son costo de la empresa`), aCuenta.map(fila)) : null,
    otras.length ? el('details', {}, el('summary', { class: 'texto-suave' }, `Otras visitas (${otras.length})`), otras.map(fila)) : null,
    barra);
}

// En neto, como la cotización
const costoNeto = (r) => (r.doc_tipo === 'factura' && r.neto ? Number(r.neto) : Number(r.total));

// Nombre sugerido para varios costos juntos: "Mano de obra y materiales" o los conceptos unidos si son cortos
function nombreJunto(regs) {
  if (regs.length === 1) return regs[0].concepto;
  const unidos = regs.map((r) => r.concepto.replace(/^[^:]{2,40}:\s*/, '')).join(' + ');
  return unidos.length <= 90 ? unidos : 'Trabajo y materiales';
}

// Pasa uno o varios costos a Servicios de la orden como UNA línea: precio neto = suma de los costos + nuestro margen.
// Los gastos no cambian; la línea anota cuáles lleva (costos) y la base no deja repetirlos en otra.
function aServicios(ctx, o, regs, lineas) {
  const costo = regs.reduce((s, r) => s + costoNeto(r), 0);
  const precioCon = (pct) => Math.round(costo * (1 + (Number(pct) || 0) / 100));
  const varios = regs.length > 1;
  abrirFormulario({
    titulo: varios ? `Pasar ${regs.length} costos a Servicios` : 'Pasar a Servicios',
    mensaje: el('span', {},
      varios ? [el('span', {}, 'Quedan como un solo servicio en la orden:'), el('br'),
        ...regs.flatMap((r) => [el('span', { class: 'texto-chico' }, `· ${r.concepto} — ${dinero(costoNeto(r))}`), el('br')])] : null,
      `Costo${varios ? ' total' : ''}: ${dinero(costo)} neto. Revisa que no esté ya incluido en otro servicio de la orden, para no cobrarlo dos veces.`),
    campos: [
      { id: 'nombre', etiqueta: 'Nombre en la orden', requerido: true, valor: nombreJunto(regs) },
      { id: 'margen', etiqueta: 'Nuestro margen sobre el costo (%)', tipo: 'number', valor: '0', alCambiar: ({ valor, poner }) => poner('precio', precioCon(valor)) },
      { id: 'precio', etiqueta: 'Precio a cobrar, neto ($)', tipo: 'number', requerido: true, valor: String(costo), alCambiar: ({ valor, poner }) => { if (costo > 0) poner('margen', Math.round(((Number(valor) || 0) / costo - 1) * 1000) / 10); } },
    ],
    textoGuardar: 'Agregar a Servicios',
    alGuardar: async (x) => {
      const { error } = await ctx.api.from('tal_orden_servicios').insert({ orden_id: o.id, empresa_id: ctx.empresa.id, nombre: x.nombre.trim(), precio: Math.max(0, Math.round(Number(x.precio) || 0)), orden: lineas.length + 1, costos: regs.map((r) => r.id) });
      if (error) throw new Error(error.message);
      avisar(varios ? `${regs.length} costos agregados a Servicios en una línea.` : 'Agregado a Servicios.'); ctx.refrescar();
    },
  });
}

// Trabajo de un tercero en esta orden: lo que cobra el contratista (queda por pagar en su cuenta)
async function trabajoTercero(ctx, o, v) {
  const e = ctx.empresa.id;
  const [ter, cat, prov] = await Promise.all([
    ctx.api.from('terceros').select('id, razon_social, nombre_fantasia, tipo').eq('empresa_id', e).is('deleted_at', null).order('razon_social'),
    ctx.api.from('fin_categorias').select('id, nombre, clase').eq('empresa_id', e).eq('activo', true).in('clase', ['gasto', 'personal']).order('orden'),
    ctx.api.from('fin_proveedores').select('tercero_id, modalidad').eq('empresa_id', e).eq('modalidad', 'cuenta'),
  ]);
  const conCuenta = new Set((prov.data ?? []).map((p) => p.tercero_id));
  const terceros = (ter.data ?? []).filter((t) => t.tipo?.includes('proveedor')).sort((a, b) => (conCuenta.has(b.id) - conCuenta.has(a.id)) || nombreT(a).localeCompare(nombreT(b)));
  const cats = cat.data ?? [];
  if (!cats.length) { avisar('Crea primero una categoría de gasto en Costos (Categorías y centros).', 'error'); return; }
  const catSugerida = cats.find((c) => /desabol|pintura|d&p|tercer|servicio/i.test(c.nombre)) ?? cats[0];
  abrirFormulario({
    titulo: `Trabajo de un tercero · ${nombreVehiculo(v)}`,
    mensaje: 'Lo que cobra el tercero por su parte del trabajo. Queda por pagar; si lleva cuenta (como un contratista al que se le descuentan compras), se ve en Costos → Proveedores y cuentas.',
    campos: [
      { id: 'tercero', etiqueta: 'Contratista', requerido: true, opciones: [['', terceros.length ? 'Elige al contratista' : 'Primero créalo en Clientes y proveedores (tipo Proveedor)'], ...terceros.map((t) => [t.id, nombreT(t)])], valor: terceros.find((t) => conCuenta.has(t.id))?.id ?? '' },
      { id: 'detalle', etiqueta: 'Detalle del trabajo', requerido: true, tipo: 'textarea', ayuda: 'Ej.: parachoque trasero, guardabarro lateral y puerta.' },
      { id: 'piezas', etiqueta: 'Piezas', tipo: 'number', valor: '1' },
      { id: 'monto', etiqueta: 'Monto que cobra', tipo: 'number', requerido: true },
      { id: 'fecha', etiqueta: 'Fecha', tipo: 'date', requerido: true, valor: hoyISO() },
      { id: 'categoria', etiqueta: 'Categoría', opciones: cats.map((c) => [c.id, c.nombre]), valor: catSugerida.id },
    ],
    textoGuardar: 'Registrar trabajo',
    alGuardar: async (x) => {
      const monto = Math.round(Number(x.monto));
      if (!(monto > 0)) throw new Error('El monto debe ser mayor a cero.');
      if (!x.tercero) throw new Error('Elige al contratista.');
      const { error } = await ctx.api.from('fin_registros').insert({
        empresa_id: e, tipo: 'gasto', fecha: x.fecha, concepto: `${nombreVehiculo(v)}: ${x.detalle.trim()}`.slice(0, 300), categoria_id: x.categoria,
        tercero_id: x.tercero, doc_tipo: 'otro', total: monto, patente: v.patente, orden_id: o.id, estado_pago: 'listo',
        notas: x.piezas ? `Piezas: ${x.piezas}` : null,
      });
      if (error) throw new Error(error.message);
      // (2026-11-24, pedido de Enzo) Ya no se le abre cuenta corriente solo: eso se marca en Costos → Todos los proveedores
      avisar(conCuenta.has(x.tercero) ? 'Trabajo registrado en su cuenta.' : 'Trabajo registrado: queda por pagar.'); ctx.refrescar();
    },
  });
}
