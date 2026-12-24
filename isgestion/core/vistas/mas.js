// "Más" en el teléfono (pestaña de la barra de abajo): la cuenta y la empresa, los módulos que el rol ve, la apariencia
// (claro, oscuro o como el sistema), notificaciones y cerrar sesión. En pantallas grandes también se puede abrir
// (#/mas), pero ahí el menú lateral ya lo tiene todo.
// Más compacto (2026-12-14, aprobado por Enzo): sin las pantallas de computador (`movil: false` o `ajustes: true` en el
// manifiesto, ver core/modulos.js), sin repetir lo que ya está en la barra de abajo, "Lo que más usas" arriba (aprende de
// lo que se abre en ese teléfono) y el resto por área en grupos plegables. Al final, "Ver también lo de computador".
import { el } from '../ui/dom.js?v=084c9a1d';
import { icono } from '../ui/iconos.js?v=084c9a1d';
import { nombreEmpresa } from '../empresas.js?v=084c9a1d';
import { itemsTelefono, verTodoEnTelefono } from '../modulos.js?v=084c9a1d';
import { CORTE_TELEFONO } from '../movil.js?v=084c9a1d';

const TEMAS = [['claro', 'Claro', 'sol'], ['oscuro', 'Oscuro', 'luna'], ['sistema', 'Sistema', 'pantalla']];
const AYUDA = { claro: 'Fondo claro: mejor a pleno sol.', oscuro: 'Fondo oscuro: descansa la vista y ahorra batería.', sistema: 'Sigue el modo del teléfono o del computador.' };
const FRECUENTES = 6;
const USO = 'isg.mas.uso';             // { idDePantalla: veces } de lo abierto en este teléfono
const ABIERTAS = 'isg.mas.abiertas';   // áreas desplegadas en Más

const leer = (clave, vacio) => { try { return JSON.parse(localStorage.getItem(clave) ?? 'null') ?? vacio; } catch { return vacio; } };
const guardar = (clave, valor) => { try { localStorage.setItem(clave, JSON.stringify(valor)); } catch { /* sin almacenamiento */ } };

// Cada pantalla abierta en el teléfono suma una vez; cuando el total crece, todo se divide a la mitad (lo reciente pesa más)
window.addEventListener('hashchange', () => {
  if (!matchMedia(CORTE_TELEFONO).matches) return;
  const id = location.hash.replace(/^#\/?/, '').split('?')[0];
  if (!id || id === 'mas') return;
  const uso = leer(USO, {});
  uso[id] = (uso[id] ?? 0) + 1;
  if (Object.values(uso).reduce((s, n) => s + n, 0) > 400) for (const k of Object.keys(uso)) { uso[k] = Math.floor(uso[k] / 2); if (!uso[k]) delete uso[k]; }
  guardar(USO, uso);
});

export default function mas(ctx, { empresas, cambiarEmpresa, apartados, modo, cambiarModo, abrirNotificaciones, salir, iconoDe }) {
  const nombre = el('strong', {}, ctx.usuario.email.split('@')[0]);
  const iniciales = el('span', { class: 'mas-avatar', 'aria-hidden': 'true' }, ctx.usuario.email.slice(0, 2).toUpperCase());
  // En el espacio Grupo ctx.empresa.id es 'grupo' (no es uuid): el nombre se busca en la primera empresa real
  const empresaNombres = ctx.empresa.grupo ? empresas.find((e) => !e.grupo)?.id : ctx.empresa.id;
  if (empresaNombres) ctx.api.rpc('nombres_usuarios', { p_empresa: empresaNombres }).then(({ data }) => {
    const n = (data ?? []).find((x) => x.user_id === ctx.usuario.id)?.nombre;
    if (n && n !== ctx.usuario.email.split('@')[0]) {
      nombre.textContent = n;
      iniciales.textContent = n.split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase();
    }
  }).catch(() => {});

  // La cuenta y, en la misma tarjeta, las otras empresas para cambiarse
  const otras = empresas.filter((e) => e.id !== ctx.empresa.id);
  const cuenta = el('div', { class: 'ficha mas-lista mas-cuenta-lista' },
    el('div', { class: 'mas-cuenta' }, iniciales,
      el('div', { class: 'mas-cuenta-texto' }, nombre, el('span', { class: 'texto-suave texto-chico' }, `${ctx.usuario.email} · ${nombreEmpresa(ctx.empresa)}`))),
    otras.map((e) => el('button', { type: 'button', class: 'mas-fila', onclick: () => cambiarEmpresa(e) },
      el('span', { class: 'punto', style: `background:${e.color || 'var(--empresa)'}` }),
      el('span', { class: 'mas-fila-texto' }, el('span', { class: 'texto-suave texto-chico' }, 'Cambiar a '), nombreEmpresa(e)), icono('derecha', { tam: 16 }))));

  // Atajos de terreno (2026-11-10, pedido de Enzo para los prevencionistas): escanear boletas y facturas a la bandeja
  // "Por cargar" de Costos (cámara con varias fotos seguidas). Sale a quien puede subir en Costos y tiene la pantalla.
  const atajos = [
    ctx.hayVista?.('costos.bandeja') && ctx.puede('costos', 'crear')
      // (2026-12-21) Se carga al tiro: la cámara y después "Cargar documento" con lo leído (Costos, cargarAlTiro)
      ? ['costos.bandeja', 'camara', 'Escanear', 'Boleta o factura: se lee y se carga al tiro',
        () => import('../../modulos/costos/vistas/bandeja.js?v=084c9a1d').then((m) => m.escanearABandeja(ctx))] : null,
  ].filter(Boolean);
  const atajosNodo = atajos.length ? el('div', { class: 'mas-lista ficha' }, atajos.map(([rid, ic, t, sub, abrir]) => el('a', { class: 'mas-fila mas-atajo', href: `#/${rid}`,
    onclick: abrir ? (ev) => { ev.preventDefault(); abrir(); } : null },
    el('span', { class: 'mas-modulo-icono' }, icono(ic, { tam: 20 })),
    el('span', { class: 'mas-fila-texto' }, el('strong', {}, t), el('span', { class: 'texto-suave texto-chico' }, sub)), icono('derecha', { tam: 16 })))) : null;

  // Módulos: se rearman al tocar "Ver también lo de computador"
  const modulos = el('div', { class: 'mas-bloque' });
  const pintarModulos = () => modulos.replaceChildren(...seccionesModulos(apartados, iconoDe));
  pintarModulos();

  // Apariencia: tres opciones; se aplica al instante
  const grupo = el('div', { class: 'mas-temas', role: 'radiogroup', 'aria-label': 'Apariencia' });
  const pintarTemas = () => grupo.replaceChildren(...TEMAS.map(([k, t, ic]) => el('button', { type: 'button', role: 'radio', 'aria-checked': String(modo() === k), title: AYUDA[k],
    onclick: () => { cambiarModo(k); pintarTemas(); } }, icono(ic, { tam: 18 }), t)));
  pintarTemas();

  const todo = el('input', { type: 'checkbox', class: 'interruptor', checked: verTodoEnTelefono(),
    onchange: () => { verTodoEnTelefono(todo.checked); pintarModulos(); } });

  return el('section', { class: 'listado mas' },
    el('header', { class: 'listado-cabecera' }, el('h1', {}, 'Más')),
    cuenta,
    atajosNodo,
    modulos,
    grupo,
    el('div', { class: 'mas-lista ficha' },
      el('a', { class: 'mas-fila', href: '#/novedades' }, icono('brillo', { tam: 18 }), el('span', { class: 'mas-fila-texto' }, 'Novedades'), icono('derecha', { tam: 16 })),
      el('button', { type: 'button', class: 'mas-fila', onclick: abrirNotificaciones }, icono('campana', { tam: 18 }), el('span', { class: 'mas-fila-texto' }, 'Notificaciones'), icono('derecha', { tam: 16 })),
      el('label', { class: 'mas-fila mas-todo' }, icono('pantalla', { tam: 18 }),
        el('span', { class: 'mas-fila-texto' }, 'Ver también lo de computador',
          el('span', { class: 'texto-suave texto-chico' }, 'Configuración, estadísticas y planillas en este teléfono')), todo),
      el('button', { type: 'button', class: 'mas-fila mas-salir', onclick: salir }, icono('salir', { tam: 18 }), el('span', { class: 'mas-fila-texto' }, 'Cerrar sesión'))));
}

// Lo que sale en Más y en el cajón: las áreas con sus apartados de teléfono, todos juntos y los más usados en este teléfono
function modulosTelefono(apartados, cuantos = FRECUENTES) {
  const enBarra = new Set([...document.querySelectorAll('.barra-movil .bm-item[data-vista]')].map((a) => a.dataset.vista));
  // Mismo orden del menú lateral: lo sin categoría (Tareas) primero y RRHH al final
  const peso = (c) => (c ? 0 : -1) + (c === 'RRHH' ? 1 : 0);
  const areas = [...apartados.grupos].sort(([a], [b]) => peso(a) - peso(b))
    .map(([categoria, aps]) => [categoria, aps.map((ap) => ({ ap, items: itemsTelefono(ap.items) }))
      .filter(({ ap, items }) => items.length && !ap.items.some((it) => enBarra.has(it.id)))])
    .filter(([, lista]) => lista.length);
  const todos = areas.flatMap(([, lista]) => lista);
  // Puntaje de un apartado: veces que se abrieron sus pantallas y sus fichas (vistas ocultas con padre en el apartado)
  const uso = leer(USO, {});
  const puntaje = ({ ap }) => {
    const ids = new Set(ap.items.map((it) => it.id));
    for (const it of ap.items) for (const v of it.modulo?.menu ?? []) if (v.padre && ids.has(v.padre)) ids.add(v.id);
    return [...ids].reduce((s, id) => s + (uso[id] ?? 0), 0);
  };
  // Sin historial (teléfono nuevo) se completa con el orden del menú
  const frecuentes = todos.map((x, i) => ({ x, i, p: puntaje(x) })).sort((a, b) => b.p - a.p || a.i - b.i).slice(0, cuantos).map(({ x }) => x);
  return { areas, todos, frecuentes };
}

// Áreas plegables: se recuerda cuáles quedaron abiertas
function plegable(nombre, cuantos, cuerpo, clase) {
  const abiertas = new Set(leer(ABIERTAS, []));
  const d = el('details', { class: clase, open: abiertas.has(nombre) },
    el('summary', {}, el('span', { class: 'mas-area-nombre' }, nombre), el('span', { class: 'texto-suave texto-chico mas-area-n' }, String(cuantos)), icono('abajo', { tam: 16 })),
    cuerpo);
  d.addEventListener('toggle', () => {
    const s = new Set(leer(ABIERTAS, []));
    if (d.open) s.add(nombre); else s.delete(nombre);
    guardar(ABIERTAS, [...s]);
  });
  return d;
}

// "Lo que más usas" y las áreas plegables. Cada apartado lleva a su primera pantalla de teléfono; los que no tienen
// ninguna (todo de computador) no salen, y tampoco los que ya están en la barra de abajo.
function seccionesModulos(apartados, iconoDe) {
  const { areas, todos, frecuentes } = modulosTelefono(apartados);
  if (!todos.length) return [];

  const tarjeta = ({ ap, items }) => el('a', { class: 'mas-modulo', href: `#/${items[0].id}` },
    el('span', { class: 'mas-modulo-icono' }, icono(ap.items.length > 1 ? ap.icono : iconoDe(items[0]), { tam: 20 })),
    el('span', {}, ap.items.length > 1 ? ap.label : items[0].label));
  const grilla = (lista) => el('div', { class: 'mas-modulos' }, lista.map(tarjeta));
  // Pocos módulos: una sola grilla, sin frecuentes ni áreas
  if (todos.length <= FRECUENTES) return [el('section', { class: 'mas-seccion' }, el('h2', {}, 'Módulos'), grilla(todos))];

  const plegables = areas.map(([categoria, lista]) => plegable(categoria || 'General', lista.length, grilla(lista), 'mas-area ficha'));
  return [
    el('section', { class: 'mas-seccion' }, el('h2', {}, 'Lo que más usas'), grilla(frecuentes)),
    el('section', { class: 'mas-seccion' }, el('h2', {}, 'Todos los módulos'), el('div', { class: 'mas-areas' }, plegables)),
  ];
}

// Cajón lateral del teléfono (propuesta C, elegida por Enzo el 2026-12-21; lo abre core/movil.js, abrirCajon): lo mismo que
// Más, en filas sobre el color del menú del computador. Las áreas se pliegan igual que en Más (recuerdan cuáles quedaron
// abiertas) y "Escanear" ya no está aquí: va en el "+".
export function cajonMenu(ctx, { empresas, cambiarEmpresa, apartados, modo, cambiarModo, abrirNotificaciones, abrirAyuda, salir, iconoDe }) {
  const nombre = el('strong', {}, ctx.usuario.email.split('@')[0]);
  const iniciales = el('span', { class: 'cj-avatar', 'aria-hidden': 'true' }, ctx.usuario.email.slice(0, 2).toUpperCase());
  const empresaNombres = ctx.empresa.grupo ? empresas.find((e) => !e.grupo)?.id : ctx.empresa.id;
  if (empresaNombres) ctx.api.rpc('nombres_usuarios', { p_empresa: empresaNombres }).then(({ data }) => {
    const n = (data ?? []).find((x) => x.user_id === ctx.usuario.id)?.nombre;
    if (n && n !== ctx.usuario.email.split('@')[0]) {
      nombre.textContent = n;
      iniciales.textContent = n.split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase();
    }
  }).catch(() => {});
  const fila = (ic, texto, accion, clase = '') => (typeof accion === 'string'
    ? el('a', { class: `cj-fila ${clase}`, href: accion }, icono(ic, { tam: 20 }), el('span', {}, texto))
    : el('button', { type: 'button', class: `cj-fila ${clase}`, onclick: accion }, icono(ic, { tam: 20 }), el('span', {}, texto)));
  const otras = empresas.filter((e) => e.id !== ctx.empresa.id);

  const contenido = el('div', { class: 'cj-bloque' });
  const pintar = () => {
    const { areas, todos, frecuentes } = modulosTelefono(apartados, 5);
    const filaAp = ({ ap, items }) => fila(ap.items.length > 1 ? ap.icono : iconoDe(items[0]), ap.items.length > 1 ? ap.label : items[0].label, `#/${items[0].id}`);
    if (!todos.length) { contenido.replaceChildren(); return; }
    if (todos.length <= FRECUENTES) { contenido.replaceChildren(el('div', { class: 'cj-titulo' }, 'Módulos'), ...todos.map(filaAp)); return; }
    contenido.replaceChildren(
      el('div', { class: 'cj-titulo' }, 'Lo que más usas'), ...frecuentes.map(filaAp),
      el('div', { class: 'cj-titulo' }, 'Todos los módulos'),
      ...areas.map(([categoria, lista]) => plegable(categoria || 'General', lista.length, el('div', { class: 'cj-area-filas' }, lista.map(filaAp)), 'cj-area')));
  };
  pintar();

  const temas = el('div', { class: 'cj-temas', role: 'radiogroup', 'aria-label': 'Apariencia' });
  const pintarTemas = () => temas.replaceChildren(...TEMAS.map(([k, t, ic]) => el('button', { type: 'button', role: 'radio', 'aria-checked': String(modo() === k), title: AYUDA[k],
    onclick: () => { cambiarModo(k); pintarTemas(); } }, icono(ic, { tam: 16 }), t)));
  pintarTemas();
  const todo = el('input', { type: 'checkbox', class: 'interruptor', checked: verTodoEnTelefono(),
    onchange: () => { verTodoEnTelefono(todo.checked); pintar(); } });

  return el('div', { class: 'cj' },
    el('div', { class: 'cj-cuenta' }, iniciales,
      el('div', { class: 'cj-cuenta-texto' }, nombre, el('span', {}, nombreEmpresa(ctx.empresa)))),
    otras.map((e) => el('button', { type: 'button', class: 'cj-fila cj-empresa', onclick: () => cambiarEmpresa(e) },
      el('span', { class: 'punto', style: `background:${e.color || 'var(--empresa)'}` }),
      el('span', {}, el('span', { class: 'cj-suave' }, 'Cambiar a '), nombreEmpresa(e)))),
    contenido,
    el('div', { class: 'cj-titulo' }, 'Tu cuenta'),
    fila('brillo', 'Novedades', '#/novedades'),
    fila('campana', 'Notificaciones', abrirNotificaciones),
    abrirAyuda ? fila('chat', 'Ayuda y sugerencias', abrirAyuda) : null,
    el('label', { class: 'cj-fila cj-todo' }, icono('pantalla', { tam: 20 }), el('span', {}, 'Ver también lo de computador'), todo),
    temas,
    fila('salir', 'Cerrar sesión', salir, 'cj-salir'));
}
