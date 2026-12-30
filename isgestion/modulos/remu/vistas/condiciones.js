// Condiciones de pago de cada trabajador en la empresa: modo, cargo/trato, jornada o turno, sueldo y vuelta.
import { el } from '../../../core/ui/dom.js?v=9ecfa1ed';
import { icono } from '../../../core/ui/iconos.js?v=9ecfa1ed';
import { listado } from '../../../core/ui/tabla.js?v=9ecfa1ed';
import { abrirFormulario } from '../../../core/ui/modal.js?v=9ecfa1ed';
import { avisar } from '../../../core/ui/aviso.js?v=9ecfa1ed';
import { dinero, hhmm, fechaLarga } from '../../../core/ui/formato.js?v=9ecfa1ed';
import { cargarBase, nombreCompleto, modoPorDefecto } from '../datos.js?v=9ecfa1ed';

const MODOS = [['hora', 'Por hora (spot): se pagan todas las horas'], ['fijo', 'Fijo: solo extras, findes y feriados'],
  ['externo', 'Factura sus servicios (externo): no se paga por planilla']];

export default async function vista(ctx) {
  const [base, terc] = await Promise.all([cargarBase(ctx),
    ctx.api.from('terceros').select('id, razon_social, nombre_fantasia, rut, tipo').eq('empresa_id', ctx.empresa.id).is('deleted_at', null).order('razon_social')]);
  base.proveedores = (terc.data ?? []).filter((t) => (t.tipo ?? []).includes('proveedor'));
  const activos = base.todos.filter((v) => v.estado === 'activo')
    .sort((a, b) => nombreCompleto(a.personas).localeCompare(nombreCompleto(b.personas)));
  const editable = ctx.puede('remu', 'editar') && ctx.puede('remu', 'crear');
  const ht = Number(base.config.horas_trato ?? 8);

  const modoDe = (v) => v.condicion?.modo ?? modoPorDefecto(v);
  const columnas = [
    { titulo: 'Trabajador', valor: (v) => el('span', {}, nombreCompleto(v.personas), !v.condicion ? el('span', { class: 'etiqueta etiqueta-apagada', title: 'Usa los valores generales' }, 'Sin configurar') : null,
      v.condicion?.socio ? el('span', { class: 'chip chip-na', title: v.condicion.sueldo_base ? 'Su sueldo va en el Cierre del mes; no aparece en los pagos semanales' : 'No aparece en los pagos ni en el resumen mensual' }, 'Socio') : null) },
    { titulo: 'Modo', valor: (v) => (modoDe(v) === 'fijo' ? `Fijo${v.condicion?.fijo_desde ? ` desde ${fechaLarga(v.condicion.fijo_desde)}` : ''}`
      : modoDe(v) === 'externo' ? el('span', { class: 'chip chip-na', title: 'Cobra con factura: no aparece en los pagos; se cuadra en el Cierre del mes' }, 'Externo (factura)') : 'Por hora') },
    { titulo: 'Cargo', valor: (v) => { const c = v.condicion?.cargo_id ? base.cargos.get(v.condicion.cargo_id) : null; return c ? c.nombre : '—'; } },
    { titulo: 'Valor hora', valor: (v) => { const c = v.condicion?.cargo_id ? base.cargos.get(v.condicion.cargo_id) : null; const vh = c?.trato ? Math.round(c.trato / ht) : (v.condicion?.valor_hora || base.config.valor_hora); return vh ? dinero(vh) : el('span', { class: 'pct-mal' }, 'Sin valor'); } },
    { titulo: 'Jornada', valor: (v) => { const c = v.condicion; if (modoDe(v) !== 'fijo') return '—'; if (c?.art22) return el('span', { class: 'chip chip-na', title: 'Sin jornada: sin asistencia ni horas extra' }, 'Artículo 22');
      return c?.jornada_ini ? el('span', {}, `Turno ${hhmm(c.jornada_ini)}–${hhmm(c.jornada_fin)}${c.salida_viernes ? ` (vie ${hhmm(c.salida_viernes)})` : ''}${c.turno_desde ? ` desde ${fechaLarga(c.turno_desde)}${c.jornada_horas ? ` (antes ${Number(c.jornada_horas)} h/día)` : ''}` : ''}`, c.controla_asistencia === false ? el('div', { class: 'texto-suave texto-chico' }, 'No marca: sin revisión de atrasos') : c.asistencia_desde ? el('div', { class: 'texto-suave texto-chico' }, `Asistencia automática desde ${fechaLarga(c.asistencia_desde)}`) : null)
        : c?.jornada_horas ? `${Number(c.jornada_horas)} h/día` : el('span', { class: 'texto-suave' }, 'Sin jornada'); } },
    { titulo: 'Sueldo base', valor: (v) => (v.condicion?.sueldo_base ? `${dinero(v.condicion.sueldo_base)}${v.condicion.sueldo_desde ? ` desde ${fechaLarga(v.condicion.sueldo_desde)}` : ''}` : '—') },
    { titulo: 'Vuelta', valor: (v) => (v.condicion?.valor_vuelta != null ? dinero(v.condicion.valor_vuelta) : el('span', { class: 'texto-suave' }, 'General')) },
  ];
  if (editable) {
    columnas.push({ titulo: '', valor: (v) => el('button', { type: 'button', class: 'boton-icono', title: 'Editar', 'aria-label': `Editar condiciones de ${nombreCompleto(v.personas)}`, onclick: () => editar(ctx, v, base) }, icono('editar', { tam: 16 })) });
  }
  const lista = listado({ titulo: 'Condiciones de pago', filas: activos, columnas, vacio: 'No hay trabajadores activos.' });
  lista.append(el('p', { class: 'texto-suave texto-chico' },
    'Por hora: se pagan todas las horas. Externo: trabaja y registra horas como cualquiera, pero cobra con factura (se carga en Costos a nombre de su proveedor): no aparece en los pagos ni en las quincenas, y el Cierre del mes compara lo esperado (horas × valor hora) con lo facturado. Fijo: solo lo que queda fuera del turno o sobre la jornada; fines de semana y feriados completos. Un fijo sin jornada ni turno cobra todas sus horas como trato. Un fijo con turno queda presente según su horario cada día hábil solo si la opción "asistencia automática de fijos" de Asistencia está activa; si no, marca en la tablet como todos. Artículo 22: sin jornada, sin asistencia ni horas extra.'));
  return lista;
}

function editar(ctx, v, base) {
  const c = v.condicion ?? {};
  const ht = Number(base.config.horas_trato ?? 8);
  abrirFormulario({
    titulo: `Condiciones de ${nombreCompleto(v.personas)}`,
    mensaje: 'Para un fijo, usa turno (hora de inicio y fin) o jornada en horas por día, no ambos.',
    campos: [
      { id: 'modo', etiqueta: 'Modo de pago', opciones: MODOS, valor: c.modo ?? modoPorDefecto(v) },
      { id: 'tercero_id', etiqueta: 'Externo: proveedor que factura (Clientes y proveedores)', opciones: [['', 'Sin proveedor'],
        ...base.proveedores.map((t) => [t.id, `${t.nombre_fantasia || t.razon_social}${t.rut ? ` · ${t.rut}` : ''}`])], valor: c.tercero_id ?? '',
        ayuda: 'Solo para el modo externo: sus facturas en Costos se comparan con lo esperado en el Cierre del mes. Si no está, créalo en Clientes y proveedores como proveedor.' },
      { id: 'cargo_id', etiqueta: 'Cargo (define el valor hora)', opciones: [['', 'Sin cargo'], ...base.listaCargos.filter((x) => x.activo || x.id === c.cargo_id).map((x) => [x.id, `${x.nombre}${x.trato ? ` · ${dinero(Math.round(x.trato / ht))} la hora` : ''}`])], valor: c.cargo_id ?? '' },
      { id: 'valor_hora', etiqueta: 'Valor hora propio (si el cargo no tiene valor hora)', tipo: 'number', valor: c.valor_hora != null ? String(c.valor_hora) : '' },
      { id: 'jornada_ini', etiqueta: 'Turno: inicio', tipo: 'time', valor: c.jornada_ini ? hhmm(c.jornada_ini) : '' },
      { id: 'jornada_fin', etiqueta: 'Turno: fin', tipo: 'time', valor: c.jornada_fin ? hhmm(c.jornada_fin) : '' },
      { id: 'salida_viernes', etiqueta: 'Turno: salida del viernes (si es distinta)', tipo: 'time', valor: c.salida_viernes ? hhmm(c.salida_viernes) : '' },
      { id: 'turno_desde', etiqueta: 'Turno desde (vacío = siempre)', tipo: 'date', valor: c.turno_desde ?? '', ayuda: 'Antes de esta fecha se calcula con la jornada en horas por día (si la tiene).' },
      { id: 'jornada_horas', etiqueta: 'O jornada en horas por día', tipo: 'number', valor: c.jornada_horas != null ? String(c.jornada_horas) : '' },
      { id: 'paga_extras', etiqueta: 'Horas fuera del turno', opciones: [['si', 'Se pagan aparte (trato o horas extra)'], ['no', 'No se pagan: solo su sueldo']], valor: c.paga_extras === false ? 'no' : 'si' },
      { id: 'art22', etiqueta: 'Artículo 22 (sin jornada)', opciones: [['no', 'No'], ['si', 'Sí: sin asistencia ni horas extra, solo su sueldo']], valor: c.art22 ? 'si' : 'no' },
      { id: 'controla_asistencia', etiqueta: 'Revisar atrasos y ausencias', opciones: [['si', 'Sí: marca en la tablet'], ['no', 'No: no marca; su turno solo separa lo del contrato de lo que se paga por trato']], valor: c.controla_asistencia === false ? 'no' : 'si' },
      { id: 'asistencia_desde', etiqueta: 'Asistencia automática según turno desde (vacío = desde hoy)', tipo: 'date', valor: c.asistencia_desde ?? '', ayuda: 'Solo con la asistencia automática de fijos activa (Administración → Módulos → Asistencia). Si no, marca en la tablet.' },
      { id: 'fijo_desde', etiqueta: 'Fijo desde (antes se paga por hora; vacío = siempre)', tipo: 'date', valor: c.fijo_desde ?? '' },
      { id: 'sueldo_base', etiqueta: 'Sueldo base mensual', tipo: 'number', valor: c.sueldo_base != null ? String(c.sueldo_base) : '' },
      { id: 'sueldo_desde', etiqueta: 'Sueldo rige desde', tipo: 'date', valor: c.sueldo_desde ?? '' },
      { id: 'hace_vueltas', etiqueta: 'Hace vueltas', opciones: [['no', 'No'], ['si', 'Sí: en el Registro de horas le sale el campo Vueltas']], valor: c.hace_vueltas ? 'si' : 'no',
        ayuda: 'Si nadie de la empresa está marcado, el campo Vueltas sale a todos.' },
      { id: 'valor_vuelta', etiqueta: 'Valor por vuelta propio (vacío = el general)', tipo: 'number', valor: c.valor_vuelta != null ? String(c.valor_vuelta) : '' },
      { id: 'socio', etiqueta: 'Socio de la empresa', opciones: [['no', 'No'], ['si', 'Sí: fuera de los pagos semanales; si es fijo con sueldo base, va en el Cierre del mes']], valor: c.socio ? 'si' : 'no' },
    ],
    alGuardar: async (f) => {
      const num = (x) => (x === '' || x == null ? null : Number(x));
      if (!!f.jornada_ini !== !!f.jornada_fin) throw new Error('Indica inicio y fin del turno, o deja ambos vacíos.');
      if (f.jornada_ini && f.jornada_fin <= f.jornada_ini) throw new Error('El fin del turno debe ser después del inicio.');
      if (f.jornada_ini && f.jornada_horas && !f.turno_desde) throw new Error('Usa turno o jornada en horas, no ambos (o indica desde cuándo rige el turno: antes se usa la jornada en horas).');
      if (f.turno_desde && !f.jornada_ini) throw new Error('"Turno desde" necesita el turno (inicio y fin).');
      if (f.salida_viernes && !f.jornada_ini) throw new Error('La salida del viernes necesita el turno (inicio y fin).');
      const datos = {
        modo: f.modo, cargo_id: f.cargo_id || null, valor_hora: num(f.valor_hora),
        jornada_ini: f.jornada_ini || null, jornada_fin: f.jornada_fin || null, jornada_horas: num(f.jornada_horas),
        sueldo_base: num(f.sueldo_base), sueldo_desde: f.sueldo_desde || null, valor_vuelta: num(f.valor_vuelta), fijo_desde: f.fijo_desde || null,
        salida_viernes: f.salida_viernes || null, turno_desde: f.jornada_ini ? (f.turno_desde || null) : null, art22: f.art22 === 'si', controla_asistencia: f.controla_asistencia !== 'no', paga_extras: f.paga_extras !== 'no', asistencia_desde: f.asistencia_desde || null, socio: f.socio === 'si', hace_vueltas: f.hace_vueltas === 'si',
        tercero_id: f.modo === 'externo' ? (f.tercero_id || null) : null,
      };
      const r = v.condicion
        ? await ctx.api.from('remu_condiciones').update(datos).eq('vinculo_id', v.id).select('vinculo_id')
        : await ctx.api.from('remu_condiciones').insert({ ...datos, vinculo_id: v.id, empresa_id: ctx.empresa.id }).select('vinculo_id');
      if (r.error) throw new Error(r.error.message);
      if (!r.data?.length) throw new Error('No tienes permiso.');
      avisar('Condiciones guardadas.');
      ctx.refrescar();
    },
  });
}
