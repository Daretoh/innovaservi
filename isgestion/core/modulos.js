// Carga los manifiestos y arma el menú según la empresa activa.
import ids from './config/modulos.js?v=4ed0b47d';

let manifiestos = null;

// Se guarda la promesa (no el resultado): core/app.js la empieza al abrir, en paralelo con la sesión y las empresas,
// y quien la pida después recibe la misma carga en curso (2026-12-10, velocidad: antes se pedían recién al tener la empresa)
export function cargarManifiestos() {
  manifiestos ??= Promise.all(ids.map((id) => import(`../modulos/${id}/manifest.js?v=4ed0b47d`).then((m) => m.default)))
    .catch((e) => { manifiestos = null; throw e; });
  return manifiestos;
}

// Manifiestos visibles: módulo activo en la empresa + permiso 'ver', sin las pantallas que el equipo ocultó
// para esta empresa en la Consola (y sin sus vistas hijas, ej.: la ficha de una lista oculta, salvo las que usan
// varias pantallas: `compartida: true` en el ítem, ej.: el detalle de pago de Remuneraciones). Un ítem con `requiere: 'editar'`
// (u otra acción) solo se muestra a quien tiene ese permiso en el módulo (ej.: Cobros del taller, no para el operador).
// Cargar sin ver (2026-12-21, Costos 028): un módulo con `cargaSinVer: [ids]` también se muestra a quien tiene 'crear' sin
// 'ver', solo con esas pantallas (ej.: Ignacio escanea sus boletas en Costos y ve solo lo suyo, sin los gastos de la empresa).
export const soloCarga = (m, puede) => !!m.cargaSinVer && !puede(m.id, 'ver') && puede(m.id, 'crear');
export function modulosVisibles(lista, modulosEmpresa, puede) {
  const ocultas = modulosEmpresa.ocultas ?? new Set();
  return lista.filter((m) => modulosEmpresa.has(m.id) && (puede(m.id, 'ver') || soloCarga(m, puede)))
    .map((m) => ({ ...m, menu: m.menu.filter((it) => (!soloCarga(m, puede) || m.cargaSinVer.includes(it.id)) && !ocultas.has(it.id) && (it.compartida || !ocultas.has(it.padre)) && (!it.requiere || puede(m.id, it.requiere))) }))
    .filter((m) => m.menu.some((it) => !it.oculto));
}

// Apartados del menú, agrupados por categoría en el orden de aparición. Un apartado es una opción del menú
// con sus pantallas como pestañas: por omisión, todas las del módulo; un ítem con `apartado: 'x'` se une al
// apartado 'x' (aunque sea de otro módulo, ej.: Marcaje dentro de Asistencia). Nombre e icono del apartado:
// `etiqueta` del módulo (o su nombre) o `apartados: { x: { label, icono } }` del módulo que lo define primero.
export function apartadosPorCategoria(visibles) {
  const porId = new Map(); const grupos = new Map();
  // Dos vueltas: primero cada módulo con lo suyo y después las pantallas que van en el apartado de otro módulo
  // (así el apartado queda en el lugar y la categoría de su dueño)
  const ajeno = (m, item) => !!item.apartado && !m.apartados?.[item.apartado] && visibles.some((x) => x !== m && x.apartados?.[item.apartado]);
  for (const vuelta of [false, true]) for (const m of visibles) {
    for (const item of m.menu) {
      if (item.oculto || ajeno(m, item) !== vuelta) continue;
      const id = item.apartado ?? m.id;
      if (!porId.has(id)) {
        // Un apartado de otro módulo (p. ej. Servicios y precios del Taller dentro de Catálogo) toma nombre y categoría del dueño
        const dueno = visibles.find((x) => x.apartados?.[id]) ?? m;
        const meta = dueno.apartados?.[id] ?? (id === m.id ? { label: m.etiqueta ?? m.nombre, icono: m.icono } : { label: item.label, icono: m.icono });
        // `categoria` en el apartado (2026-12-21): lo deja en otro grupo del menú que el de su módulo (Bitácora en Operaciones)
        const categoria = meta.categoria ?? dueno.categoria;
        const ap = { id, label: meta.label, icono: meta.icono, categoria, dueno: dueno.id, items: [] };
        porId.set(id, ap);
        if (!grupos.has(categoria)) grupos.set(categoria, []);
        grupos.get(categoria).push(ap);
      }
      porId.get(id).items.push({ ...item, modulo: m });
    }
  }
  // `orden` en el ítem (opcional, 2026-11-24): fija el lugar de la pestaña en su apartado aunque venga de otro módulo
  // (p. ej. Facturas de Cotizaciones primero en Ventas y cobros). Sin orden, quedan como llegaron.
  for (const ap of porId.values()) if (ap.items.some((it) => it.orden != null)) {
    ap.items = ap.items.map((it, i) => [it, it.orden ?? 100 + i]).sort((a, b) => a[1] - b[1]).map(([it]) => it);
  }
  return { grupos, porId };
}

// Pantallas de computador (2026-12-14, Enzo: "Más" más compacto en el teléfono): `movil: false` en un ítem del menú
// la saca del teléfono (Más y pestañas); las de configuración (`ajustes: true`) salen solas, salvo con `movil: true`.
// No se borra nada ni cambian permisos: en el computador y la tablet sigue igual y
// con un enlace directo abre igual (la pestaña de la pantalla abierta siempre se ve). El interruptor "Ver también lo
// de computador" de Más (isg.mas.todo, en ese navegador) las vuelve a mostrar.
const VER_TODO = 'isg.mas.todo';
export function verTodoEnTelefono(valor) {
  try {
    if (valor === undefined) return localStorage.getItem(VER_TODO) === '1';
    if (valor) localStorage.setItem(VER_TODO, '1'); else localStorage.removeItem(VER_TODO);
  } catch { /* sin almacenamiento */ }
  return !!valor;
}
export const enTelefono = (it) => it.movil ?? !it.ajustes;
export function itemsTelefono(items, actual = null) {
  return verTodoEnTelefono() ? items : items.filter((it) => enTelefono(it) || it.id === actual);
}

// Config del módulo para la empresa: valores por defecto del manifiesto + lo guardado.
export function configModulo(manifiesto, guardada = {}) {
  const base = Object.fromEntries(
    Object.entries(manifiesto.config ?? {}).map(([k, v]) => [k, v.default]),
  );
  return { ...base, ...guardada };
}
