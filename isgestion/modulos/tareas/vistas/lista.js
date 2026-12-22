// Tareas (v2, como InnovaGestión): pestañas Mis tareas / Todas / por persona / Avisos, filtros (abiertas, en proceso,
// terminadas), búsqueda y orden; cada fila con prioridad inteligente, estado, responsables, vencimiento con color, días
// abierta y clip con los archivos. Clic abre el detalle (detalle.js). ?nueva=1 abre "Nueva tarea"; ?id= abre una.
// La lista va agrupada por tipo (categoría), cada grupo parte plegado y se recuerda cuáles abrió (isg.tareas.abiertas; al buscar se abren todos) y ordenado por el orden elegido;
// "Sin agrupar" la deja como una sola lista (isg.tareas.agrupar). Estilos en ../tareas.css (clases tar3-*).
import { el } from '../../../core/ui/dom.js?v=a032dd16';
import { icono } from '../../../core/ui/iconos.js?v=a032dd16';
import { boton } from '../../../core/ui/tabla.js?v=a032dd16';
import { avisar } from '../../../core/ui/aviso.js?v=a032dd16';
import { fechaLarga, fechaCorta, diaLocal } from '../../../core/ui/formato.js?v=a032dd16';
import { nombrePrioridad, nombreEstado, CHIP_ESTADO, CATEGORIAS, nombreCategoria, prioridad, ordenar, diasHasta, diasAbierta, CHIP_PRIO, ICONO_CATEGORIA } from '../datos.js?v=a032dd16';
import { abrirDetalle } from './detalle.js?v=a032dd16';
import { nuevaTarea } from './nueva.js?v=a032dd16';
import { ctxTareas } from '../../../core/tareas-unidas.js?v=a032dd16';

const estado = { ver: 'mias', persona: '', filtro: 'abiertas', buscar: '', orden: 'prioridad', categoria: '' };

const leer = (k, def) => { try { return JSON.parse(localStorage.getItem(k)) ?? def; } catch { return def; } };
const guardar = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sin almacenamiento */ } };
const iniciales = (n) => String(n ?? '?').split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]).join('').toUpperCase() || '?';
// Orden de los grupos: el de CATEGORIAS, con General al final
const ORDEN_GRUPOS = [...CATEGORIAS.filter(([k]) => k !== 'general'), ...CATEGORIAS.filter(([k]) => k === 'general')];

export default async function vista(ctx) {
  if (!document.getElementById('tareas-css')) document.head.append(el('link', { id: 'tareas-css', rel: 'stylesheet', href: new URL('../tareas.css?v=a032dd16', import.meta.url).href }));
  // Innova y Performance: una sola lista (core/tareas-unidas.js); cada tarea se abre con los permisos de su empresa
  const contextos = ctxTareas(ctx);
  const ids = contextos.map((c) => c.empresa.id);
  const yo = ctx.usuario.id;
  let q = ctx.api.from('tar_tareas').select('*, tar_adjuntos(id), tar_obs(id)').in('empresa_id', ids).is('deleted_at', null);
  if (estado.filtro === 'hechas') q = q.eq('estado', 'hecha').gte('hecha_at', new Date(Date.now() - 60 * 864e5).toISOString());
  else if (estado.filtro === 'en_proceso') q = q.eq('estado', 'en_proceso');
  else q = q.neq('estado', 'hecha');
  const [{ data, error }, us, av] = await Promise.all([q.limit(1000), Promise.all(ids.map((id) => ctx.api.rpc('tar_usuarios', { p_empresa: id }))),
    ctx.api.from('tar_avisos').select('*, tar_tareas(titulo)').in('empresa_id', ids).eq('user_id', yo).order('created_at', { ascending: false }).limit(100)]);
  if (error) throw error;
  const usuariosDe = new Map(ids.map((id, i) => [id, us[i].data ?? []]));
  const usuarios = [...new Map(us.flatMap((r) => r.data ?? []).map((u) => [u.user_id, u])).values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  const nombre = new Map(usuarios.map((u) => [u.user_id, u.nombre]));
  const avisos = av.data ?? [];
  const sinLeer = avisos.filter((a) => !a.leido_at).length;
  const crear = ctx.puede('tareas', 'crear');

  const abrir = (t) => abrirDetalle(contextos.find((c) => c.empresa.id === t.empresa_id) ?? ctx, t, { usuarios: usuariosDe.get(t.empresa_id) ?? usuarios, alCambiar: () => ctx.refrescar() });
  const nueva = () => nuevaTarea(ctx, { usuarios: usuariosDe.get(ctx.empresa.id) ?? [], responsable: estado.ver === 'persona' && estado.persona ? estado.persona : yo,
    alCrear: (t) => { ctx.refrescar(); setTimeout(() => abrir(t), 150); } });

  // Filtrado en pantalla
  const q2 = estado.buscar.trim().toLowerCase();
  let filas = data.filter((t) => (estado.ver === 'mias' ? t.responsable_id === yo || t.responsable2_id === yo
    : estado.ver === 'persona' ? !estado.persona || t.responsable_id === estado.persona || t.responsable2_id === estado.persona : true))
    .filter((t) => !estado.categoria || (t.categoria ?? 'general') === estado.categoria)
    .filter((t) => !q2 || [t.titulo, t.detalle, nombre.get(t.responsable_id), nombre.get(t.responsable2_id)].join(' ').toLowerCase().includes(q2));
  filas = estado.orden === 'vence' ? [...filas].sort((a, b) => (a.fecha ?? '9999').localeCompare(b.fecha ?? '9999'))
    : estado.orden === 'nuevas' ? [...filas].sort((a, b) => b.created_at.localeCompare(a.created_at)) : ordenar(filas);

  const avatar = (id) => el('span', { class: 'tar3-avatar', title: nombre.get(id) ?? 'Sin asignar' }, id ? iniciales(nombre.get(id)) : '–');
  const fila = (t, conCategoria) => {
    const pr = prioridad(t);
    const dn = t.fecha ? diasHasta(t.fecha) : null;
    const abierta = t.estado !== 'hecha';
    const vence = dn == null ? el('span', { class: 'tar3-vence tar3-sin' }, 'Sin fecha')
      : el('span', { class: `tar3-vence${abierta && dn < 0 ? ' tar3-vencida' : abierta && dn <= 3 ? ' tar3-pronto' : ''}` }, icono('calendario', { tam: 13 }),
        abierta && dn < 0 ? ` Venció ${fechaCorta(t.fecha)}` : abierta && dn === 0 ? ' Hoy' : abierta && dn === 1 ? ' Mañana' : ` ${fechaCorta(t.fecha)}`);
    return el('button', { type: 'button', class: `tar3-fila tar3-${pr.p}${abierta ? '' : ' tar3-hecha'}`, onclick: () => abrir(t) },
      el('span', { class: `tar3-prio chip ${CHIP_PRIO[pr.p]}`, title: pr.sube ? `Sube de ${nombrePrioridad[t.prioridad].toLowerCase()}: ${pr.por}` : 'Prioridad' }, nombrePrioridad[pr.p], pr.sube ? ' ↑' : ''),
      el('span', { class: 'tar3-titulo' }, el('strong', {}, t.titulo),
        el('span', { class: 'tar3-sub' },
          el('span', { class: 'tar3-resp' }, avatar(t.responsable_id), t.responsable2_id ? avatar(t.responsable2_id) : null,
            el('span', {}, nombre.get(t.responsable_id) ?? 'Sin asignar', t.responsable2_id ? ` + ${nombre.get(t.responsable2_id) ?? ''}` : '')),
          [conCategoria ? nombreCategoria[t.categoria ?? 'general'] : null,
            abierta ? `${diasAbierta(t)} d abierta` : `terminada ${fechaLarga(diaLocal(t.hecha_at))}`,
            t.repetir !== 'no' ? (t.repetir === 'semanal' ? 'cada semana' : 'cada mes') : null].filter(Boolean).map((x) => el('span', { class: 'tar3-dato' }, x)))),
      el('span', { class: 'tar3-meta' },
        t.tar_adjuntos?.length ? el('span', { class: 'tar3-cuenta', title: 'Archivos' }, icono('carpeta', { tam: 13 }), ` ${t.tar_adjuntos.length}`) : null,
        t.tar_obs?.length ? el('span', { class: 'tar3-cuenta', title: 'Seguimiento' }, icono('chat', { tam: 13 }), ` ${t.tar_obs.length}`) : null,
        el('span', { class: `chip ${CHIP_ESTADO[t.estado]}` }, nombreEstado[t.estado]),
        vence));
  };

  // Grupos por tipo (categoría), plegables
  // Plegados por defecto (pedido de Enzo): se recuerdan los que abrió; al buscar o con un solo grupo se ven abiertos
  const abiertos = new Set(leer('isg.tareas.abiertas', []));
  const agrupar = leer('isg.tareas.agrupar', true);
  const esVencida = (t) => t.estado !== 'hecha' && t.fecha && diasHasta(t.fecha) < 0;
  const grupo = ([k, n], lista, todos) => {
    const plegado = !todos && !abiertos.has(k);
    const cuerpo = el('div', { class: 'tar3-cuerpo', hidden: plegado }, lista.map((t) => fila(t, false)));
    const venc = lista.filter(esVencida).length;
    const altas = lista.filter((t) => t.estado !== 'hecha' && prioridad(t).p === 'alta').length;
    const cab = el('button', { type: 'button', class: 'tar3-grupo-cab', 'aria-expanded': String(!plegado), onclick: () => {
      const abrirlo = cuerpo.hidden; cuerpo.hidden = !abrirlo; cab.setAttribute('aria-expanded', String(abrirlo));
      if (abrirlo) abiertos.add(k); else abiertos.delete(k); guardar('isg.tareas.abiertas', [...abiertos]);
    } },
      el('span', { class: 'tar3-grupo-icono' }, icono(ICONO_CATEGORIA[k] ?? 'lista', { tam: 16 })),
      el('span', { class: 'tar3-grupo-nombre' }, n),
      el('span', { class: 'tar3-grupo-n' }, String(lista.length)),
      venc ? el('span', { class: 'chip chip-venc' }, `${venc} vencida${venc === 1 ? '' : 's'}`) : null,
      altas ? el('span', { class: 'texto-suave texto-chico' }, `${altas} alta${altas === 1 ? '' : 's'}`) : null,
      el('span', { class: 'tar3-chevron' }, icono('abajo', { tam: 16 })));
    return el('section', { class: 'tar3-grupo', 'data-categoria': k }, cab, cuerpo);
  };
  const listado = () => {
    if (!agrupar) return el('div', { class: 'tar3-grupo' }, el('div', { class: 'tar3-cuerpo' }, filas.map((t) => fila(t, true))));
    const por = new Map();
    for (const t of filas) { const k = nombreCategoria[t.categoria] ? t.categoria : 'general'; if (!por.has(k)) por.set(k, []); por.get(k).push(t); }
    const todos = !!q2 || por.size === 1;
    return el('div', { class: 'tar3-grupos' }, ORDEN_GRUPOS.filter(([k]) => por.has(k)).map((c) => grupo(c, por.get(c[0]), todos)));
  };

  // Bandeja de avisos
  const bandeja = () => el('div', { class: 'ficha doc-grupo' },
    el('div', { class: 'listado-cabecera' }, el('h2', {}, 'Avisos'),
      sinLeer ? boton('Marcar todo leído', { onclick: async () => { await ctx.api.from('tar_avisos').update({ leido_at: new Date().toISOString() }).eq('user_id', yo).is('leido_at', null); ctx.refrescar(); } }) : null),
    avisos.length ? avisos.map((a) => el('button', { type: 'button', class: `tar2-aviso${a.leido_at ? '' : ' sin-leer'}`, onclick: async () => {
      if (!a.leido_at) await ctx.api.from('tar_avisos').update({ leido_at: new Date().toISOString() }).eq('id', a.id);
      const { data: t } = await ctx.api.from('tar_tareas').select('*, tar_adjuntos(id), tar_obs(id)').eq('id', a.tarea_id).maybeSingle();
      if (t) abrir(t); else avisar('La tarea ya no existe.', 'error');
    } },
      el('span', { class: 'chip chip-pend' }, a.tipo === 'recordatorio' ? 'Recordatorio' : 'Mención'),
      el('span', { class: 'tar2-titulo' }, el('strong', {}, a.tar_tareas?.titulo ?? 'Tarea'),
        el('span', { class: 'texto-suave texto-chico' }, `${nombre.get(a.autor) ?? 'Alguien'} · ${fechaLarga(diaLocal(a.created_at))}${a.texto ? ` — ${a.texto}` : ''}`))))
      : el('p', { class: 'texto-suave' }, 'Sin avisos. Aquí llegan las menciones (@) y los recordatorios.'));

  const segmento = el('div', { class: 'segmento', role: 'group', 'aria-label': 'Ver' },
    [['mias', 'Mis tareas'], ['todas', 'Todas'], ['persona', 'Por persona'], ['avisos', sinLeer ? `Avisos (${sinLeer})` : 'Avisos']].map(([k, n]) =>
      el('button', { type: 'button', 'aria-pressed': String(estado.ver === k), onclick: () => { estado.ver = k; ctx.refrescar(); } }, n)));
  const persona = el('select', { class: 'campo', 'aria-label': 'Persona' }, el('option', { value: '' }, 'Todas las personas'), usuarios.map((u) => el('option', { value: u.user_id, selected: u.user_id === estado.persona }, u.nombre)));
  persona.addEventListener('change', () => { estado.persona = persona.value; ctx.refrescar(); });
  const filtro = el('select', { class: 'campo', 'aria-label': 'Estado' }, [['abiertas', 'Abiertas'], ['en_proceso', 'En proceso'], ['hechas', 'Terminadas (60 días)']].map(([k, n]) => el('option', { value: k, selected: k === estado.filtro }, n)));
  filtro.addEventListener('change', () => { estado.filtro = filtro.value; ctx.refrescar(); });
  const categoria = el('select', { class: 'campo', 'aria-label': 'Categoría' }, el('option', { value: '' }, 'Todas las categorías'), CATEGORIAS.map(([k, n]) => el('option', { value: k, selected: k === estado.categoria }, n)));
  categoria.addEventListener('change', () => { estado.categoria = categoria.value; ctx.refrescar(); });
  const orden = el('select', { class: 'campo', 'aria-label': 'Orden' }, [['prioridad', 'Por prioridad'], ['vence', 'Por vencimiento'], ['nuevas', 'Más nuevas']].map(([k, n]) => el('option', { value: k, selected: k === estado.orden }, n)));
  orden.addEventListener('change', () => { estado.orden = orden.value; ctx.refrescar(); });
  const agruparSel = el('select', { class: 'campo', 'aria-label': 'Agrupar' }, [['si', 'Agrupar por tipo'], ['no', 'Sin agrupar']].map(([k, n]) => el('option', { value: k, selected: (k === 'si') === agrupar }, n)));
  agruparSel.addEventListener('change', () => { guardar('isg.tareas.agrupar', agruparSel.value === 'si'); ctx.refrescar(); });
  const buscador = el('input', { type: 'search', class: 'campo', placeholder: 'Buscar tarea o persona…', value: estado.buscar, 'aria-label': 'Buscar' });
  buscador.addEventListener('input', () => { estado.buscar = buscador.value; clearTimeout(buscador.t); buscador.t = setTimeout(() => { ctx.refrescar(); }, 300); });

  const abiertas = filas.filter((t) => t.estado !== 'hecha');
  const vencidas = abiertas.filter(esVencida).length;
  const hoy = abiertas.filter((t) => t.fecha && diasHasta(t.fecha) >= 0 && diasHasta(t.fecha) <= 7).length;
  const enProceso = filas.filter((t) => t.estado === 'en_proceso').length;
  const sinFecha = abiertas.filter((t) => !t.fecha).length;
  const indicador = (n, etiqueta, clase = '') => el('div', { class: `tar3-ind ${clase}` }, el('strong', {}, String(n)), el('span', {}, etiqueta));
  const nodo = el('section', { class: 'listado tar3' },
    el('header', { class: 'listado-cabecera' }, el('h1', {}, 'Tareas'),
      el('div', { class: 'listado-acciones' }, segmento, crear ? boton('Nueva tarea', { icono: 'mas', tipo: 'primario', onclick: nueva }) : null)),
    estado.ver === 'avisos' ? bandeja() : [
      el('div', { class: 'tar3-resumen' },
        indicador(filas.length, filas.length === 1 ? 'tarea' : 'tareas'),
        indicador(vencidas, vencidas === 1 ? 'vencida' : 'vencidas', vencidas ? 'tar3-ind-venc' : ''),
        indicador(hoy, 'vencen en 7 días', hoy ? 'tar3-ind-prox' : ''),
        indicador(enProceso, 'en proceso'),
        indicador(sinFecha, 'sin fecha')),
      el('div', { class: 'listado-acciones tar2-filtros tar3-filtros' }, estado.ver === 'persona' ? persona : null, filtro, categoria, orden, agruparSel, el('label', { class: 'buscador' }, icono('buscar', { tam: 16 }), buscador)),
      filas.length ? listado()
        : el('div', { class: 'tar3-vacio' }, icono('check', { tam: 28 }), el('p', {}, estado.ver === 'mias' ? 'No tienes tareas en esta vista.' : 'No hay tareas en esta vista.')),
      filas.length ? el('p', { class: 'texto-suave texto-chico tar3-nota' }, 'La prioridad sube sola si la tarea lleva días sin movimiento o está por vencer (↑).') : null]);

  // Enlaces directos: ?nueva=1 y ?id= (se usan una vez: la dirección vuelve a la lista)
  if (ctx.params?.nueva || ctx.params?.id) history.replaceState(null, '', ctx.ruta('tareas.lista'));
  if (ctx.params?.nueva && crear) setTimeout(nueva, 50);
  if (ctx.params?.id) {
    const t = data.find((x) => x.id === ctx.params.id);
    setTimeout(async () => {
      const tarea = t ?? (await ctx.api.from('tar_tareas').select('*, tar_adjuntos(id), tar_obs(id)').eq('id', ctx.params.id).maybeSingle()).data;
      if (tarea) abrir(tarea);
    }, 50);
  }
  return nodo;
}
