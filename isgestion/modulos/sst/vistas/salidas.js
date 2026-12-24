// Salidas médicas (SST 017, pedido de Enzo del 2026-12-22): cada tipo en su grupo (los accidentes graves y fatales aparte
// de los demás) y cada salida es una carpeta con sus archivos, licencias y nota (vistas/salida.js).
import { el } from '../../../core/ui/dom.js?v=8ba11047';
import { icono } from '../../../core/ui/iconos.js?v=8ba11047';
import { boton } from '../../../core/ui/tabla.js?v=8ba11047';
import { fechaLarga, hhmm } from '../../../core/ui/formato.js?v=8ba11047';
import { TIPOS_SALIDA, tipoSalida, cargarPersonas } from '../datos.js?v=8ba11047';
import { cargarLicencias, diasLicencia } from '../../../core/licencias.js?v=8ba11047';
import { archivosDe } from '../salida-archivos.js?v=8ba11047';
import { formularioSalida, estilosSalidas } from '../salida.js?v=8ba11047';
import { firmasDe, firmada } from '../salida-firmas.js?v=8ba11047';

export default async function vista(ctx) {
  estilosSalidas();
  const [{ data, error }, personas] = await Promise.all([
    ctx.api.from('sst_salidas').select('*').eq('empresa_id', ctx.empresa.id).is('deleted_at', null).order('fecha', { ascending: false }).order('created_at', { ascending: false }).limit(500),
    cargarPersonas(ctx, { todas: true }),
  ]);
  if (error) throw error;
  const ids = data.map((s) => s.id);
  const [licencias, archivos, firmas] = await Promise.all([cargarLicencias(ctx, { salidaIds: ids }).catch(() => []), archivosDe(ctx, ids).catch(() => []), firmasDe(ctx, data).catch(() => new Map())]);
  const crear = ctx.puede('sst', 'crear');
  const nombre = (s) => personas.de.get(s.persona_id)?.nombre ?? 'Persona';
  const norm = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  const fila = (s) => {
    const ir = ctx.ruta('sst.salida', { id: s.id });
    const ls = licencias.filter((l) => l.salida_id === s.id);
    const dias = ls.reduce((n, l) => n + diasLicencia(l), 0);
    const nArch = archivos.filter((a) => a.registro_id === s.id).length + ls.reduce((n, l) => n + l.archivos.length, 0);
    return el('a', { class: 'sm-fila', href: ir },
      icono('carpeta', { tam: 20 }),
      el('span', { class: 'sm-fila-n' }, el('strong', {}, nombre(s)),
        el('span', { class: 'texto-suave texto-chico' }, [`${fechaLarga(s.fecha)}${s.hora_salida ? ` · ${hhmm(s.hora_salida)}` : ''}`, [...s.sintomas, s.otro].filter(Boolean).join(', ') || s.descripcion].filter(Boolean).join(' · '))),
      el('span', { class: 'sm-fila-d' },
        s.nota ? el('span', { class: 'sd-cuenta', title: s.nota }, 'Con nota') : null,
        firmada(s, firmas.get(s.id) ?? new Map()) ? el('span', { class: 'chip chip-ok' }, 'Firmada') : firmas.get(s.id)?.size ? el('span', { class: 'chip chip-prox' }, 'Falta firma') : null,
        ls.length ? el('span', { class: 'chip chip-prox' }, `Licencia ${dias} día${dias === 1 ? '' : 's'}`) : null,
        el('span', { class: 'sd-cuenta' }, `${nArch} archivo${nArch === 1 ? '' : 's'}`)),
      icono('derecha', { tam: 16 }));
  };

  let texto = '';
  const cuerpo = el('div', { class: 'sd-carpetas' });
  const abiertos = new Map();   // lo que se abrió o cerró a mano se respeta al buscar
  const pintar = () => {
    const vis = texto ? data.filter((s) => norm([nombre(s), s.area, s.otro, s.descripcion, s.nota, ...s.sintomas, fechaLarga(s.fecha)].join(' ')).includes(texto)) : data;
    const grupos = [...(data.some((s) => !s.tipo) ? [tipoSalida(null)] : []), ...TIPOS_SALIDA];
    const bloques = grupos.map((t) => {
      const ss = vis.filter((s) => (s.tipo ?? null) === t.k);
      if (texto && !ss.length) return null;
      const det = el('details', { class: `sd-carpeta${t.critico ? ' sm-critico' : ''}`, open: texto ? true : abiertos.get(t.k) ?? !!ss.length },
        el('summary', {}, el('span', { class: 'sd-flecha' }, icono('derecha', { tam: 16 })), icono(t.critico ? 'alerta' : 'carpeta', { tam: 18 }),
          el('span', { class: 'sd-nombre' }, t.nombre), el('span', { class: 'sd-cuenta' }, String(ss.length)), el('span', { class: 'sm-hueco' }),
          crear && t.k ? el('button', { type: 'button', class: 'boton-icono', title: `Nueva salida: ${t.nombre}`, 'aria-label': `Nueva salida: ${t.nombre}`,
            onclick: (ev) => { ev.preventDefault(); ev.stopPropagation(); formularioSalida(ctx, null, personas, { tipo: t.k }); } }, icono('mas', { tam: 16 })) : null),
        ss.length ? el('div', { class: 'sm-filas' }, ss.map(fila)) : el('p', { class: 'texto-suave texto-chico sd-vacia' }, 'Sin registros.'));
      det.addEventListener('toggle', () => { if (!texto) abiertos.set(t.k, det.open); });
      return det;
    }).filter(Boolean);
    cuerpo.replaceChildren(...(bloques.length ? bloques : [el('p', { class: 'texto-suave sd-vacia' }, 'Ninguna salida coincide.')]));
  };
  pintar();
  return el('section', { class: 'listado' },
    el('header', { class: 'listado-cabecera' }, el('h1', {}, 'Salidas médicas'),
      crear ? el('div', { class: 'listado-acciones' }, boton('Nueva salida', { icono: 'mas', tipo: 'primario', onclick: () => formularioSalida(ctx, null, personas) })) : null),
    data.length ? el('div', { class: 'sd-barra' }, el('label', { class: 'sd-buscar-caja' }, icono('buscar', { tam: 16 }),
      el('input', { type: 'search', class: 'campo sd-buscar', placeholder: 'Buscar por trabajador, motivo o fecha…', 'aria-label': 'Buscar salidas', oninput: (ev) => { texto = norm(ev.currentTarget.value.trim()); pintar(); } }))) : null,
    cuerpo);
}
