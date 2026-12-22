// Costos → Banco (2026-12-14, Costos 022, pedido de Enzo; Fase 1 de la nota 15 Bancos): se sube la cartola descargada
// del banco (Excel .xlsx o CSV; modulos/costos/cartola.js la lee en el navegador) y cada cargo se liga con el gasto que
// paga: ISgestión sugiere el gasto por pagar con el mismo monto y fecha cercana, y al conciliar queda pagado con la fecha
// real del banco (fin_conciliar; se deshace con fin_desconciliar). Un cargo sin gasto: "Crear gasto" (ej.: comisiones)
// o "No es gasto" (traspaso entre cuentas…). Abonos con ingresos de Costos o "No es gasto". Solo con costos.aprobar.
import { el } from '../../../core/ui/dom.js?v=fdcb2250';
import { icono } from '../../../core/ui/iconos.js?v=fdcb2250';
import { boton } from '../../../core/ui/tabla.js?v=fdcb2250';
import { avisar } from '../../../core/ui/aviso.js?v=fdcb2250';
import { dinero, hoyISO, nombreMes, moverMes, fechaLarga, rangoMes } from '../../../core/ui/formato.js?v=fdcb2250';
import { abrirFormulario } from '../../../core/ui/modal.js?v=fdcb2250';
import { nombreTercero, MEDIOS } from '../datos.js?v=fdcb2250';
import { sinPermiso } from './flujo.js?v=fdcb2250';
import { cargarCss, mesPorDefecto } from './cierre.js?v=fdcb2250';

const estado = { mes: mesPorDefecto(), cuenta: null, todos: false };
const dias = (a, b) => Math.abs((new Date(a) - new Date(b)) / 86400000);
const cuantos = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
const fechaCorta = (f) => `${f.slice(8, 10)}-${f.slice(5, 7)}`;

export default async function vista(ctx) {
  if (!ctx.puede('costos', 'aprobar')) return sinPermiso();
  cargarCss();
  const e = ctx.empresa.id;
  const pm = ctx.params?.mes;
  if (pm && /^\d{4}-\d{2}$/.test(pm) && pm !== estado.desdeEnlace) { estado.mes = pm; estado.desdeEnlace = pm; }
  const mes = estado.mes;
  const { desde, hasta } = rangoMes(mes);
  const antes = new Date(new Date(desde).getTime() - 75 * 86400000).toISOString().slice(0, 10);
  const despues = new Date(new Date(hasta).getTime() + 20 * 86400000).toISOString().slice(0, 10);

  const { data: cuentas, error: ec } = await ctx.api.from('fin_cuentas').select('id, nombre, tipo').eq('empresa_id', e).eq('activo', true).eq('tipo', 'banco').order('orden').order('nombre');
  if (ec) throw new Error(ec.message);
  if (estado.cuenta && !cuentas.some((c) => c.id === estado.cuenta)) estado.cuenta = null;
  const cuentaId = estado.cuenta ?? cuentas[0]?.id ?? null;

  const [movs, links, regs, ters, ultimo] = await Promise.all([
    cuentaId ? ctx.api.from('fin_movimientos').select('*').eq('cuenta_id', cuentaId).gte('fecha', desde).lte('fecha', hasta).order('fecha').order('created_at') : { data: [] },
    ctx.api.from('fin_mov_registros').select('movimiento_id, registro_id').eq('empresa_id', e),
    // Candidatos: gastos e ingresos cerca del mes (por fecha, vencimiento o pago)
    ctx.api.from('fin_registros').select('id, tipo, fecha, vence, concepto, tercero_id, total, doc_total, parte_de, estado_pago, fecha_pago, doc_tipo, doc_numero')
      .eq('empresa_id', e).is('deleted_at', null).or(`and(fecha.gte.${antes},fecha.lte.${despues}),and(vence.gte.${antes},vence.lte.${despues}),and(fecha_pago.gte.${antes},fecha_pago.lte.${despues})`),
    ctx.api.from('terceros').select('id, razon_social, nombre_fantasia').eq('empresa_id', e).is('deleted_at', null),
    cuentaId ? ctx.api.from('fin_movimientos').select('fecha').eq('cuenta_id', cuentaId).order('fecha', { ascending: false }).limit(1) : { data: [] },
  ]);
  for (const r of [movs, links, regs, ters, ultimo]) if (r.error) throw new Error(r.error.message);
  // Factura repartida: el cargo del banco es por el documento completo (la base lo liga a la principal)
  regs.data = regs.data.filter((r) => !r.parte_de).map((r) => (r.doc_total ? { ...r, total: r.doc_total } : r));
  const tercero = new Map(ters.data.map((t) => [t.id, t]));
  const registro = new Map(regs.data.map((r) => [r.id, r]));
  const ligado = new Set(links.data.map((l) => l.registro_id));
  const deMov = new Map();
  for (const l of links.data) deMov.set(l.movimiento_id, [...(deMov.get(l.movimiento_id) ?? []), l.registro_id]);
  const libres = regs.data.filter((r) => !ligado.has(r.id));
  const fechaRef = (r) => r.fecha_pago ?? r.vence ?? r.fecha;
  const etiqueta = (r) => `${fechaLarga(fechaRef(r))} · ${nombreTercero(tercero.get(r.tercero_id)) || 'sin proveedor'} · ${r.concepto} · ${dinero(r.total)}${r.estado_pago === 'pagado' ? ' · ya marcado pagado' : ''}`;

  // Sugerencias: mismo tipo y monto exacto, el más cercano en fecha (hasta 45 días), sin repetir un gasto
  const sugerido = new Map();
  const usados = new Set();
  const pendientes = movs.data.filter((m) => m.estado === 'pendiente');
  const pares = [];
  for (const m of pendientes) {
    const tipo = m.monto < 0 ? 'gasto' : 'ingreso';
    for (const r of libres) if (r.tipo === tipo && Number(r.total) === Math.abs(m.monto) && dias(fechaRef(r), m.fecha) <= 45) pares.push({ m, r, d: dias(fechaRef(r), m.fecha) + (r.estado_pago === 'pagado' ? 0 : 0.5) });
  }
  pares.sort((a, b) => a.d - b.d);
  for (const p of pares) if (!sugerido.has(p.m.id) && !usados.has(p.r.id)) { sugerido.set(p.m.id, p.r); usados.add(p.r.id); }

  // ---- Acciones
  const conciliar = async (m, ids, medio = 'transferencia') => {
    const { error } = await ctx.api.rpc('fin_conciliar', { p_movimiento: m.id, p_registros: ids, p_medio: medio });
    if (error) throw new Error(error.message);
  };
  const conciliarSugeridos = async (b) => {
    b.disabled = true; b.classList.add('cargando');
    let ok = 0;
    for (const [id, r] of sugerido) {
      try { await conciliar(pendientes.find((m) => m.id === id), [r.id]); ok++; } catch (err) { avisar(err.message, 'error'); }
    }
    avisar(`${cuantos(ok, 'movimiento conciliado', 'movimientos conciliados')}.`); ctx.refrescar();
  };
  const elegir = (m) => {
    const tipo = m.monto < 0 ? 'gasto' : 'ingreso';
    const opciones = libres.filter((r) => r.tipo === tipo && Number(r.total) <= Math.abs(m.monto))
      .sort((a, b) => Math.abs(Number(a.total) - Math.abs(m.monto)) - Math.abs(Number(b.total) - Math.abs(m.monto)) || dias(fechaRef(a), m.fecha) - dias(fechaRef(b), m.fecha))
      .slice(0, 40);
    if (!opciones.length) { avisar(`No hay ${tipo === 'gasto' ? 'gastos' : 'ingresos'} sin ligar por ese monto o menos cerca de esa fecha.`, 'error'); return; }
    abrirFormulario({
      titulo: `${m.monto < 0 ? 'Cargo' : 'Abono'} de ${dinero(Math.abs(m.monto))} del ${fechaLarga(m.fecha)}`,
      mensaje: `${m.descripcion || 'Sin descripción'}. Marca ${tipo === 'gasto' ? 'el o los gastos' : 'el o los ingresos'} que suman exactamente ese monto.`,
      campos: [{ id: 'ids', etiqueta: tipo === 'gasto' ? 'Gastos' : 'Ingresos', tipo: 'checks', opciones: opciones.map((r) => [r.id, etiqueta(r)]), valor: sugerido.get(m.id) ? [sugerido.get(m.id).id] : [] },
        { id: 'medio', etiqueta: 'Medio', opciones: MEDIOS, valor: 'transferencia' }],
      textoGuardar: 'Conciliar',
      alGuardar: async (v) => { await conciliar(m, v.ids, v.medio); avisar('Conciliado.'); ctx.refrescar(); },
    });
  };
  const crearGasto = async (m) => {
    const { data: cats } = await ctx.api.from('fin_categorias').select('id, nombre').eq('empresa_id', e).eq('clase', 'gasto').eq('activo', true).order('nombre');
    const banco = (cats ?? []).find((c) => /banc|financ|comisi/i.test(c.nombre));
    abrirFormulario({
      titulo: `Gasto de ${dinero(Math.abs(m.monto))} del ${fechaLarga(m.fecha)}`,
      mensaje: 'Para cargos que no tienen gasto en ISgestión (comisiones, mantención de la cuenta, impuestos…). Queda pagado con la fecha del banco.',
      campos: [{ id: 'concepto', etiqueta: 'Concepto', requerido: true, valor: m.descripcion?.slice(0, 120) || 'Cargo del banco' },
        { id: 'categoria', etiqueta: 'Categoría', requerido: true, opciones: (cats ?? []).map((c) => [c.id, c.nombre]), valor: banco?.id ?? '' },
        { id: 'tercero', etiqueta: 'Proveedor (opcional)', opciones: [['', '—'], ...ters.data.map((t) => [t.id, nombreTercero(t)]).sort((a, b) => a[1].localeCompare(b[1]))], valor: '' },
        { id: 'doc', etiqueta: 'Documento', opciones: [['sin', 'Sin documento'], ['boleta', 'Boleta'], ['factura', 'Factura'], ['otro', 'Otro (comprobante)']], valor: 'sin' }],
      textoGuardar: 'Crear y conciliar',
      alGuardar: async (v) => {
        const { data, error } = await ctx.api.from('fin_registros').insert({ empresa_id: e, tipo: 'gasto', fecha: m.fecha, concepto: v.concepto.trim(), categoria_id: v.categoria,
          tercero_id: v.tercero || null, doc_tipo: v.doc, total: Math.abs(m.monto), estado_pago: 'pendiente', notas: 'Creado desde la cartola del banco' }).select('id').single();
        if (error) throw new Error(error.message);
        await conciliar(m, [data.id]);
        avisar('Gasto creado y conciliado.'); ctx.refrescar();
      },
    });
  };
  const ignorar = (m) => abrirFormulario({
    titulo: 'No es gasto', mensaje: `${m.descripcion || 'Movimiento'} · ${dinero(m.monto)}. Queda revisado sin ligarlo a nada.`,
    campos: [{ id: 'nota', etiqueta: 'Qué es', opciones: [['Traspaso entre cuentas', 'Traspaso entre cuentas'], ['Abono de cliente (en Cotizaciones o Taller)', 'Abono de cliente (en Cotizaciones o Taller)'], ['Sueldos (en Remuneraciones)', 'Sueldos (en Remuneraciones)'], ['Préstamo o aporte de socios', 'Préstamo o aporte de socios'], ['Otro', 'Otro']], valor: m.monto > 0 ? 'Abono de cliente (en Cotizaciones o Taller)' : 'Traspaso entre cuentas' }],
    textoGuardar: 'Marcar revisado',
    alGuardar: async (v) => { const { error } = await ctx.api.rpc('fin_mov_ignorar', { p_movimiento: m.id, p_nota: v.nota }); if (error) throw new Error(error.message); ctx.refrescar(); },
  });
  const deshacer = async (m, b) => {
    b.disabled = true;
    const { error } = m.estado === 'conciliado' ? await ctx.api.rpc('fin_desconciliar', { p_movimiento: m.id }) : await ctx.api.rpc('fin_mov_ignorar', { p_movimiento: m.id, p_nota: null });
    if (error) { avisar(error.message, 'error'); b.disabled = false; return; }
    ctx.refrescar();
  };

  // ---- Subir cartola
  const subir = () => {
    const input = el('input', { type: 'file', accept: '.xlsx,.csv,.txt,.xls', hidden: true });
    input.addEventListener('change', async () => {
      const f = input.files[0]; if (!f) return;
      let leidos;
      try { const { leerCartola } = await import('../cartola.js?v=fdcb2250'); leidos = await leerCartola(f); } catch (err) { avisar(err.message, 'error'); return; }
      const cargos = leidos.filter((x) => x.monto < 0); const abonos = leidos.filter((x) => x.monto > 0);
      abrirFormulario({
        titulo: 'Subir cartola',
        mensaje: `${f.name}: ${cuantos(leidos.length, 'movimiento', 'movimientos')} del ${fechaLarga(leidos[0].fecha)} al ${fechaLarga(leidos.at(-1).fecha)}. ${cuantos(cargos.length, 'cargo', 'cargos')} por ${dinero(-cargos.reduce((s, x) => s + x.monto, 0))} y ${cuantos(abonos.length, 'abono', 'abonos')} por ${dinero(abonos.reduce((s, x) => s + x.monto, 0))}. Lo que ya estaba cargado no se repite.`,
        campos: [{ id: 'cuenta', etiqueta: 'Cuenta', opciones: [...cuentas.map((c) => [c.id, c.nombre]), ['nueva', 'Cuenta nueva…']], valor: cuentaId ?? 'nueva' },
          { id: 'nombre', etiqueta: 'Nombre de la cuenta nueva', valor: cuentas.length ? '' : 'Santander cuenta corriente', ayuda: 'Solo si elegiste "Cuenta nueva".' }],
        textoGuardar: 'Cargar movimientos',
        alGuardar: async (v) => {
          let id = v.cuenta;
          if (id === 'nueva') {
            if (!v.nombre?.trim()) throw new Error('Escribe el nombre de la cuenta nueva.');
            const { data, error } = await ctx.api.from('fin_cuentas').insert({ empresa_id: e, nombre: v.nombre.trim(), tipo: 'banco' }).select('id').single();
            if (error) throw new Error(error.message);
            id = data.id;
          }
          let nuevos = 0;
          for (let i = 0; i < leidos.length; i += 400) {
            const { data, error } = await ctx.api.from('fin_movimientos').upsert(leidos.slice(i, i + 400).map((x) => ({ ...x, empresa_id: e, cuenta_id: id })), { onConflict: 'cuenta_id,huella', ignoreDuplicates: true }).select('id');
            if (error) throw new Error(error.message);
            nuevos += data?.length ?? 0;
          }
          avisar(`${cuantos(nuevos, 'movimiento nuevo', 'movimientos nuevos')}${leidos.length - nuevos ? `; ${leidos.length - nuevos} ya estaban` : ''}.`);
          estado.cuenta = id; estado.mes = leidos.at(-1).fecha.slice(0, 7); ctx.refrescar();
        },
      });
    });
    document.body.append(input); input.click(); setTimeout(() => input.remove(), 60000);
  };

  // ---- Tabla
  const lista = movs.data.filter((m) => estado.todos || m.estado === 'pendiente');
  const fila = (m) => {
    const regsM = (deMov.get(m.id) ?? []).map((id) => registro.get(id)).filter(Boolean);
    const sug = sugerido.get(m.id);
    let detalle; let acciones;
    if (m.estado === 'conciliado') {
      detalle = el('div', { class: 'texto-chico' }, el('span', { class: 'chip chip-ok' }, 'Conciliado'), ' ',
        ...(regsM.length ? regsM.map((r, i) => [i ? ', ' : '', el('a', { href: ctx.ruta('costos.registro', { id: r.id }) }, r.concepto)]).flat() : ['(fuera de las fechas visibles)']));
      acciones = el('button', { type: 'button', class: 'enlace-boton', onclick: (ev) => deshacer(m, ev.currentTarget) }, 'Deshacer');
    } else if (m.estado === 'ignorado') {
      detalle = el('div', { class: 'texto-chico' }, el('span', { class: 'chip' }, 'Revisado'), ` ${m.nota ?? ''}`);
      acciones = el('button', { type: 'button', class: 'enlace-boton', onclick: (ev) => deshacer(m, ev.currentTarget) }, 'Deshacer');
    } else {
      detalle = sug ? el('div', { class: 'texto-chico' }, el('span', { class: 'chip chip-prox' }, 'Sugerido'), ` ${etiqueta(sug)}`)
        : el('span', { class: 'texto-suave texto-chico' }, m.monto < 0 ? 'Sin gasto con ese monto' : 'Sin ingreso con ese monto');
      acciones = el('div', { class: 'cie-acciones' },
        sug ? boton('Conciliar', { icono: 'check', class: 'boton boton-chico', onclick: async (ev) => { ev.currentTarget.disabled = true; try { await conciliar(m, [sug.id]); ctx.refrescar(); } catch (err) { avisar(err.message, 'error'); ev.currentTarget.disabled = false; } } }) : null,
        boton(sug ? 'Otro' : m.monto < 0 ? 'Elegir gasto' : 'Elegir ingreso', { class: 'boton boton-secundario boton-chico', onclick: () => elegir(m) }),
        m.monto < 0 ? boton('Crear gasto', { class: 'boton boton-secundario boton-chico', onclick: () => crearGasto(m) }) : null,
        boton('No es gasto', { class: 'boton boton-secundario boton-chico', onclick: () => ignorar(m) }));
    }
    return el('tr', { class: m.estado === 'pendiente' ? '' : 'ban-hecho' },
      el('td', { 'data-t': 'Fecha' }, fechaCorta(m.fecha)),
      el('td', { 'data-t': 'Descripción', class: 'ban-desc' }, m.descripcion || '—', m.documento ? el('span', { class: 'texto-suave' }, ` · N° ${m.documento}`) : null),
      el('td', { 'data-t': 'Cargo', class: 'num' }, m.monto < 0 ? dinero(-m.monto) : ''),
      el('td', { 'data-t': 'Abono', class: 'num' }, m.monto > 0 ? dinero(m.monto) : ''),
      el('td', { 'data-t': 'Gasto', class: 'ban-gasto' }, detalle),
      el('td', { 'data-t': '' }, acciones));
  };

  const total = movs.data.length;
  const hechos = movs.data.filter((m) => m.estado !== 'pendiente').length;
  const pCargos = pendientes.filter((m) => m.monto < 0); const pAbonos = pendientes.filter((m) => m.monto > 0);
  const ind = (titulo, valor, sub, clase = '') => el('div', { class: `ban-ind ${clase}` }, el('span', { class: 'texto-chico texto-suave' }, titulo), el('strong', {}, valor), sub ? el('span', { class: 'texto-chico' }, sub) : null);
  const mover = (n) => { estado.mes = moverMes(estado.mes, n); ctx.refrescar(); };

  return el('section', { class: 'listado' },
    el('header', { class: 'listado-cabecera' },
      el('div', {}, el('h1', {}, 'Banco'),
        el('p', { class: 'texto-suave' }, 'Sube la cartola del banco (Excel .xlsx o CSV) y liga cada cargo con su gasto: queda pagado con la fecha real. Nadie se conecta al banco: solo se lee el archivo.')),
      el('div', { class: 'listado-acciones' },
        cuentas.length > 1 ? el('select', { class: 'campo campo-filtro', 'aria-label': 'Cuenta', onchange: (ev) => { estado.cuenta = ev.currentTarget.value; ctx.refrescar(); } },
          cuentas.map((c) => el('option', { value: c.id, selected: c.id === cuentaId }, c.nombre))) : null,
        el('div', { class: 'nav-periodo' },
          el('button', { type: 'button', class: 'boton-icono', 'aria-label': 'Mes anterior', onclick: () => mover(-1) }, icono('volver')),
          el('strong', {}, nombreMes(mes)),
          el('button', { type: 'button', class: 'boton-icono', 'aria-label': 'Mes siguiente', onclick: () => mover(1) }, icono('derecha'))),
        boton('Subir cartola', { icono: 'subir', tipo: 'primario', onclick: subir }))),
    !cuentaId ? el('div', { class: 'ficha doc-grupo' }, el('strong', {}, 'Todavía no hay cartolas'),
      el('p', { class: 'texto-chico' }, 'En Office Banking de Santander: Cuentas → Cartola (o Movimientos) → elige el mes → Descargar en Excel. Si baja como .xls, ábrelo y guárdalo como .xlsx. Después toca "Subir cartola".'))
      : el('div', {},
        el('div', { class: 'ban-inds' },
          ind('Movimientos del mes', String(total), ultimo.data[0] ? `cartola hasta el ${fechaLarga(ultimo.data[0].fecha)}` : ''),
          ind('Conciliados', total ? `${Math.round((hechos / total) * 100)} %` : '—', `${hechos} de ${total}`, total && hechos === total ? 'ban-ok' : ''),
          ind('Cargos por ligar', String(pCargos.length), dinero(-pCargos.reduce((s, m) => s + m.monto, 0)), pCargos.length ? 'ban-mal' : 'ban-ok'),
          ind('Abonos por revisar', String(pAbonos.length), dinero(pAbonos.reduce((s, m) => s + m.monto, 0)))),
        el('div', { class: 'ban-barra' },
          el('div', { class: 'pestanas', role: 'tablist' },
            el('button', { type: 'button', class: `pestana${estado.todos ? '' : ' activa'}`, onclick: () => { estado.todos = false; ctx.refrescar(); } }, `Por revisar (${pendientes.length})`),
            el('button', { type: 'button', class: `pestana${estado.todos ? ' activa' : ''}`, onclick: () => { estado.todos = true; ctx.refrescar(); } }, `Todos (${total})`)),
          sugerido.size ? boton(`Conciliar los ${sugerido.size} sugeridos`, { icono: 'check', class: 'boton boton-chico', onclick: (ev) => conciliarSugeridos(ev.currentTarget) }) : null),
        lista.length ? el('div', { class: 'tabla-contenedor' }, el('table', { class: 'tabla ban-tabla' },
          el('thead', {}, el('tr', {}, ['Fecha', 'Descripción', 'Cargo', 'Abono', 'Gasto o ingreso', ''].map((t, i) => el('th', { class: i === 2 || i === 3 ? 'num' : '' }, t)))),
          el('tbody', {}, lista.map(fila))))
          : el('p', { class: 'texto-suave' }, total ? `Todo ${nombreMes(mes)} está revisado.` : `No hay movimientos de ${nombreMes(mes)} en esta cuenta. Sube la cartola del mes.`)));
}
