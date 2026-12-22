// Arranque de ISgestión: sesión → empresas y permisos → barra con selector → menú → vista.
import { iniciarApi, db, urlApp } from './api.js?v=a871fc9a';
import { campoEscribiendo, devolverFoco } from './foco.js?v=a871fc9a';
import { sesionActual, iniciarSesion, cerrarSesion, alCambiarSesion, recuperarClave, errorAuth } from './auth.js?v=a871fc9a';
import { cargarPermisos, crearPuede } from './permisos.js?v=a871fc9a';
import { cargarEmpresas, cargarModulosEmpresa, elegirEmpresa, empresaGuardada, recordarEmpresa, nombreEmpresa } from './empresas.js?v=a871fc9a';
import { cargarManifiestos, modulosVisibles, apartadosPorCategoria, configModulo, itemsTelefono } from './modulos.js?v=a871fc9a';
import { el } from './ui/dom.js?v=a871fc9a';
import { activarCombos } from './ui/combo.js?v=a871fc9a';
import { icono } from './ui/iconos.js?v=a871fc9a';
import { logo } from './ui/logo.js?v=a871fc9a';
import { urlFirmada } from './adjuntos.js?v=a871fc9a';
import { botonSonido } from './ui/ok.js?v=a871fc9a';
import { buscadorPantallas } from './ui/buscador.js?v=a871fc9a';
import { boton } from './ui/tabla.js?v=a871fc9a';
import { fantasmaVista } from './ui/fantasma.js?v=a871fc9a';
import { seguirToques, crecerDesdeTarjeta } from './ui/transiciones.js?v=a871fc9a';
import inicio from './vistas/inicio.js?v=a871fc9a';
import mas, { cajonMenu } from './vistas/mas.js?v=a871fc9a';
import { franja, botonNotificaciones, desactivar } from './push.js?v=a871fc9a';
import { barraMovil, marcarBarraMovil, bienvenidaInicial, recordarMarca, marcaGuardada, logoChico, abrirCajon, cerrarCajon, CORTE_TELEFONO } from './movil.js?v=a871fc9a';
import { botonSoporte } from './soporte.js?v=a871fc9a';
import { contarNoLeidas, alCambiarContador } from './novedades.js?v=a871fc9a';
import { vigilarVersion, esVersionVencida, pedirActualizar } from './version.js?v=a871fc9a';
import { iniciarNavidad } from './navidad.js?v=a871fc9a';

const COLOR_BASE = '#1f4e8c';
const COLOR_MARCA = '#ff6b00';   // naranja de ISgestión: ingreso y pantallas sin empresa (manual de marca)

// Color de la empresa en el logo y acentos: si es tan claro que no se lee sobre blanco (contraste < 2,4), se oscurece con grafito
// hasta que se lea (manual de marca §8). El naranja de la marca (2,85) queda igual.
function ponerColor(hex) {
  const r = document.documentElement.style;
  r.setProperty('--empresa', hex);
  const lum = (h) => { const c = h.replace('#', '').match(/../g)?.map((x) => { const v = parseInt(x, 16) / 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return c ? .2126 * c[0] + .7152 * c[1] + .0722 * c[2] : 0; };
  const contraste = 1.05 / (lum(hex) + .05);
  if (!/^#[0-9a-f]{6}$/i.test(hex) || contraste >= 2.4) { r.removeProperty('--empresa-legible'); return; }
  const p = Math.min(70, Math.ceil((1 - contraste / 2.4) * 100) + 20);
  r.setProperty('--empresa-legible', `color-mix(in srgb, ${hex} ${100 - p}%, #1E1D19)`);
}
const CLAVE_MINIMA = 10;   // 08 Seguridad §4
const raiz = document.getElementById('app');

// Modo claro u oscuro (preferencia de este navegador, isg.modo: claro | oscuro | sistema; por omisión claro, para que se vea el tema de la empresa). Se aplica como
// data-modo en <html>; el modo oscuro solo cambia las variables de color (core/ui/estilos.css), sobre cualquier tema.
function temaLocal() {
  try {
    const q = new URLSearchParams(location.search).get('tema');
    if (q === 'empresa') localStorage.removeItem('isg.tema'); else if (q) localStorage.setItem('isg.tema', q);
    return localStorage.getItem('isg.tema');
  } catch { return null; }
}
const MODOS = { sistema: ['Modo: como el sistema', 'pantalla'], claro: ['Modo claro', 'sol'], oscuro: ['Modo oscuro', 'luna'] };
const modoGuardado = () => { try { return localStorage.getItem('isg.modo') || 'claro'; } catch { return 'claro'; } };
function aplicarModo() {
  const m = modoGuardado();
  const oscuro = m === 'oscuro' || (m === 'sistema' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.modo = oscuro ? 'oscuro' : 'claro';
  return m;
}
aplicarModo();
// Forma de la barra superior (prueba de Enzo, 2026-11-30): "isla" = cápsula flotante (por omisión); ?barra=clasica vuelve a la
// barra de borde a borde en este navegador (isg.barra), ?barra=isla la vuelve a poner
(() => {
  let b = 'isla';
  try { const q = new URLSearchParams(location.search).get('barra'); if (q) localStorage.setItem('isg.barra', q); b = localStorage.getItem('isg.barra') || 'isla'; } catch { /* sin almacenamiento */ }
  document.documentElement.dataset.barra = b;
})();
// La sesión vive en el almacenamiento del navegador: se pide que sea persistente para que el navegador no la borre
// solo al faltar espacio o por ahorro de batería (tablet del taller, 2026-12-13). Si no lo concede, sigue igual.
try { navigator.storage?.persist?.().catch(() => {}); } catch { /* navegador antiguo */ }
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', aplicarModo);
function cambiarModo(sig) {
  try { localStorage.setItem('isg.modo', sig); } catch { /* sin almacenamiento: dura hasta recargar */ document.documentElement.dataset.modo = sig === 'oscuro' ? 'oscuro' : 'claro'; return; }
  aplicarModo();
}
// Salir: este dispositivo deja de recibir notificaciones de la cuenta
async function salir() { cerrarCajon(); await desactivar(); await cerrarSesion(); }

function botonModo() {
  const b = el('button', { type: 'button', class: 'boton-icono solo-escritorio' });
  const pintar = () => { const [t, ic] = MODOS[modoGuardado()] ?? MODOS.sistema; b.title = `${t} (toca para cambiar)`; b.setAttribute('aria-label', b.title); b.replaceChildren(icono(ic)); };
  b.addEventListener('click', () => {
    const orden = ['sistema', 'claro', 'oscuro'];
    const sig = orden[(orden.indexOf(modoGuardado()) + 1) % orden.length];
    try { localStorage.setItem('isg.modo', sig); } catch { /* sin almacenamiento: dura hasta recargar */ document.documentElement.dataset.modo = sig === 'oscuro' ? 'oscuro' : 'claro'; }
    aplicarModo(); pintar();
  });
  pintar();
  return b;
}

// Enlace de invitación o recuperación (#access_token=…&type=invite). Se lee antes de que
// Supabase procese la URL, para saber si hay que pedir una contraseña nueva.
const enlace = (() => {
  const p = new URLSearchParams(location.hash.replace(/^#\/?/, ''));
  if (!p.has('access_token') && !p.has('error')) return null;
  return { tipo: p.get('type'), error: p.get('error_description') };
})();

const estado = {
  usuario: null,
  empresas: [],
  empresa: null,
  puede: () => false,
  modulosEmpresa: new Map(),
  visibles: [],
  rutas: new Map(),
  menu: null,
  contenido: null,
  selector: null,
  render: 0,
  logos: new Map(),   // logo firmado de cada empresa, para la lista del selector
};

function pantalla(...hijos) {
  raiz.replaceChildren(el('main', { class: 'pantalla-centro' }, ...hijos));
}

// Ingreso y contraseña nueva: panel de marca a la izquierda (se oculta en teléfono) y el formulario
function pantallaAcceso(form) {
  ponerColor(COLOR_MARCA);
  const punto = (t) => el('li', {}, el('span', { class: 'acceso-check' }, icono('check', { tam: 14 })), t);
  raiz.replaceChildren(el('main', { class: 'acceso' },
    el('aside', { class: 'acceso-marca' },
      el('span', { class: 'acceso-logo' }, logo({ alto: 52, clase: 'logo-anima' })),
      el('div', {},
        el('h2', {}, 'Personas, operaciones y finanzas de tus empresas en un solo lugar.'),
        el('ul', {}, punto('Una cuenta para todas tus empresas'), punto('Permisos por rol y por módulo'), punto('Funciona en computador, tablet y celular'))),
      el('span', { class: 'acceso-pie' }, `© ${new Date().getFullYear()} ISgestión`)),
    el('div', { class: 'acceso-form' }, form)));
}

// Campo de contraseña con botón para mostrarla
function campoClave(input) {
  const ver = el('button', { type: 'button', class: 'boton-icono', 'aria-label': 'Mostrar contraseña', title: 'Mostrar contraseña' }, icono('ojo', { tam: 16 }));
  ver.addEventListener('click', () => {
    const oculta = input.type === 'password';
    input.type = oculta ? 'text' : 'password';
    ver.setAttribute('aria-label', oculta ? 'Ocultar contraseña' : 'Mostrar contraseña');
    ver.classList.toggle('activo', oculta);
  });
  return el('div', { class: 'campo-clave' }, input, ver);
}

// ---------------------------------------------------------------- Login

function pantallaLogin(mensaje = '') {
  ponerColor(COLOR_MARCA);
  delete document.documentElement.dataset.tema;
  document.title = 'ISgestión';
  const error = el('p', { class: 'texto-error', role: 'alert' }, mensaje);
  const entrar = boton('Ingresar', { tipo: 'primario', type: 'submit' });
  const form = el('form', { class: 'tarjeta-login' },
    el('div', { class: 'acceso-titulo' }, el('h1', {}, 'Ingresar'), el('p', { class: 'texto-suave' }, 'Usa el correo y la contraseña de tu cuenta.')),
    el('div', { class: 'form-fila' },
      el('label', { for: 'login-email' }, 'Correo'),
      el('input', { id: 'login-email', name: 'email', type: 'email', class: 'campo', autocomplete: 'username', required: true })),
    el('div', { class: 'form-fila' },
      el('label', { for: 'login-clave' }, 'Contraseña'),
      campoClave(el('input', { id: 'login-clave', name: 'clave', type: 'password', class: 'campo', autocomplete: 'current-password', required: true }))),
    error,
    entrar,
    // Sin contraseña o sin poder entrar: correo con un enlace para crear una nueva (2026-11-02)
    el('button', { type: 'button', class: 'boton-enlace texto-chico', onclick: async (ev) => {
      const email = form.elements.email.value.trim();
      if (!email || !form.elements.email.checkValidity()) { error.textContent = 'Escribe tu correo y vuelve a tocar "¿Olvidaste tu contraseña?".'; form.elements.email.focus(); return; }
      const b = ev.currentTarget; b.disabled = true; error.textContent = '';
      try {
        await recuperarClave(email, urlApp());
        error.className = 'texto-suave'; error.textContent = `Si ${email} tiene cuenta, le llegó un correo con un enlace para crear una contraseña nueva (revisa también spam).`;
      } catch (e) { error.className = 'texto-error'; error.textContent = e.message; } finally { b.disabled = false; }
    } }, '¿Olvidaste tu contraseña?'),
  );
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    error.className = 'texto-error';
    error.textContent = '';
    entrar.disabled = true;
    const { email, clave } = Object.fromEntries(new FormData(form));
    try {
      const sesion = await iniciarSesion(email.trim(), clave);
      await arrancarSesion(sesion);
    } catch (e) {
      error.textContent = e.message;
      entrar.disabled = false;
    }
  });
  pantallaAcceso(form);
  form.querySelector('input').focus();
}

// Primera contraseña (invitación) o contraseña nueva (recuperación).
function pantallaClave(sesion) {
  const error = el('p', { class: 'texto-error', role: 'alert' });
  const guardar = boton('Guardar contraseña', { tipo: 'primario', type: 'submit' });
  const campo = (id, etiqueta) => el('div', { class: 'form-fila' },
    el('label', { for: id }, etiqueta),
    campoClave(el('input', { id, name: id, type: 'password', class: 'campo', autocomplete: 'new-password', minlength: CLAVE_MINIMA, required: true })));
  const form = el('form', { class: 'tarjeta-login' },
    el('div', { class: 'acceso-titulo' }, el('h1', {}, 'Crea tu contraseña')),
    el('p', {}, `Hola ${sesion.user.email}. Crea tu contraseña para entrar (mínimo ${CLAVE_MINIMA} caracteres).`),
    campo('clave1', 'Contraseña nueva'),
    campo('clave2', 'Repite la contraseña'),
    error,
    guardar,
  );
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const { clave1, clave2 } = Object.fromEntries(new FormData(form));
    if (clave1.length < CLAVE_MINIMA) { error.textContent = `Debe tener al menos ${CLAVE_MINIMA} caracteres.`; return; }
    if (clave1 !== clave2) { error.textContent = 'Las contraseñas no coinciden.'; return; }
    guardar.disabled = true;
    const { error: e } = await db().auth.updateUser({ password: clave1 });
    if (e) { error.textContent = errorAuth(e); guardar.disabled = false; return; }
    await arrancarSesion(sesion);
  });
  pantallaAcceso(form);
  form.querySelector('input').focus();
}

// ---------------------------------------------------------------- Sesión y empresa

async function arrancarSesion(sesion) {
  estado.usuario = { id: sesion.user.id, email: sesion.user.email };
  // Bienvenida con el logo de la última empresa usada mientras carga (core/movil.js); reemplaza la pantalla de carga
  const splash = bienvenidaInicial();
  pantalla(el('div', { class: 'arranque', 'aria-busy': 'true', 'aria-label': 'Cargando' }, logo({ variante: 'isotipo', alto: 44 })));
  try {
    const [empresas] = await Promise.all([cargarEmpresas(), cargarPermisos()]);
    if (!empresas.length) {
      pantalla(
        el('h1', {}, 'Sin acceso'),
        el('p', { class: 'texto-suave' }, `${estado.usuario.email} no tiene empresas asignadas. Pide acceso al administrador.`),
        el('div', {}, boton('Cerrar sesión', { icono: 'salir', onclick: () => salir() })),
      );
      return;
    }
    estado.empresas = empresas;
    const ultima = empresaGuardada();   // la de esta pestaña; si es nueva, la última del navegador
    if (ultima === GRUPO && empresas.length > 1) await activarGrupo();
    else await activarEmpresa(elegirEmpresa(empresas));
  } catch (e) {
    // 2026-12-14 (Enzo, tablet del taller): sin internet al abrir quedaba un mensaje y había que recargar a mano. Ahora
    // dice que la sesión sigue abierta y reintenta sola al volver la conexión (y cada 30 s); no ofrece cerrar sesión.
    console.error(e);
    const sinRed = !navigator.onLine || /fetch|network|conex|timeout|failed/i.test(String(e?.message ?? e));
    const reintentar = () => location.reload();
    setInterval(reintentar, 30000);
    window.addEventListener('online', reintentar, { once: true });
    pantalla(
      el('h1', {}, sinRed ? 'Sin conexión' : 'No se pudo abrir'),
      el('p', { class: 'texto-suave' }, sinRed
        ? 'No hay internet en este momento. La sesión sigue abierta: se vuelve a intentar sola cuando vuelva la conexión.'
        : `${e?.message ?? e}. Se vuelve a intentar sola en 30 segundos.`),
      el('div', {}, boton('Reintentar ahora', { tipo: 'primario', onclick: reintentar })),
    );
  } finally {
    splash.cerrar();
  }
}

async function activarEmpresa(empresa) {
  estado.empresa = empresa;
  recordarEmpresa(empresa.id);
  estado.puede = crearPuede(empresa.id);
  const [modulosEmpresa, manifiestos] = await Promise.all([cargarModulosEmpresa(empresa.id), cargarManifiestos()]);
  estado.modulosEmpresa = modulosEmpresa;
  estado.grupo = null;
  // Los módulos del espacio Grupo (espacio: 'grupo') no van en el menú de una empresa
  estado.visibles = modulosVisibles(manifiestos.filter((m) => !m.espacio), modulosEmpresa, estado.puede);
  montar(empresa);
}

// Espacio Grupo (02 Arquitectura §7, "Grupo ISgroup"): todas las empresas del usuario juntas, con sus propios
// módulos (manifiestos con espacio: 'grupo'). Cada vista calcula cada empresa con los permisos que el usuario tiene
// en ella (ctx.grupo: [{ empresa, puede, modulos }]); un ítem con requiere: [modulo, accion] solo se muestra si el
// usuario tiene ese permiso en alguna empresa (con el módulo activo).
async function activarGrupo() {
  const [modulos, manifiestos] = await Promise.all([Promise.all(estado.empresas.map((e) => cargarModulosEmpresa(e.id))), cargarManifiestos()]);
  estado.grupo = estado.empresas.map((e, i) => ({ empresa: e, puede: crearPuede(e.id), modulos: modulos[i] }));
  const enAlguna = (m, a) => estado.grupo.some((g) => g.modulos.has(m) && g.puede(m, a));
  estado.empresa = empresaGrupo(estado.empresas);
  recordarEmpresa(GRUPO);
  estado.puede = enAlguna;
  estado.modulosEmpresa = new Map();
  estado.visibles = manifiestos.filter((m) => m.espacio === 'grupo')
    .map((m) => ({ ...m, menu: m.menu.filter((it) => !it.requiere || enAlguna(...it.requiere)) }))
    .filter((m) => m.menu.some((it) => !it.oculto));
  montar(estado.empresa);
}

const GRUPO = 'grupo';
function empresaGrupo(empresas) {
  return { id: GRUPO, grupo: true, razon_social: 'Grupo', nombre_fantasia: 'Grupo · todas las empresas', rut: empresas.map((e) => e.rut).join(' · '),
    giro: `${empresas.length} empresas`, color: '#334155', config: {} };
}

function montar(empresa) {
  estado.rutas = new Map();
  // Pantallas recorridas en esta empresa (para "Volver"); se guardan en la pestaña para que sobrevivan a una recarga
  try { const g = JSON.parse(sessionStorage.getItem('isg.historial') ?? 'null'); estado.historial = g?.empresa === empresa?.id ? g.h : []; } catch { estado.historial = []; }
  for (const m of estado.visibles) for (const item of m.menu) estado.rutas.set(item.id, { item, modulo: m });
  // Apartados (una opción del menú con sus pantallas como pestañas) y a qué apartado pertenece cada pantalla
  estado.apartados = apartadosPorCategoria(estado.visibles);
  estado.apartadoDe = new Map([...estado.apartados.porId.values()].flatMap((ap) => ap.items.map((it) => [it.id, ap])));

  ponerColor(empresa.color || COLOR_BASE);
  // Tema visual de la empresa (Administración → Empresa): clasico (sin atributo), taller o moderno
  // Para probar un tema sin cambiarlo en la empresa: ?tema=vidrio en la dirección (queda en este navegador, isg.tema;
  // ?tema=empresa vuelve al de la empresa)
  // El espacio Grupo va con el tema grupo, sólido (Enzo quitó el Vidrio el 2026-12-02; sigue con ?tema=vidrio); cada empresa, con el suyo
  const tema = temaLocal() || (empresa.grupo ? 'grupo' : empresa.config?.tema);
  if (tema && tema !== 'clasico') document.documentElement.dataset.tema = tema; else delete document.documentElement.dataset.tema;
  document.title = `${nombreEmpresa(empresa)} · ISgestión`;
  const conLogo = empresa.grupo ? Promise.resolve(null) : recordarMarca(db(), empresa);   // logo y color para la próxima bienvenida (core/movil.js)
  pintarApp();
  conLogo.then((logo) => ponerLogo(logo));
  navegar();
}

// ---------------------------------------------------------------- Estructura

function pintarApp() {
  cerrarCajon();   // un cajón del teléfono abierto (cambiar de empresa desde él) no debe quedar debajo de la app nueva
  estado.selector = selectorEmpresa();
  ponerLogo(marcaGuardada(estado.empresa.id)?.logo);   // el guardado, sin esperar la descarga
  estado.menu = el('nav', { class: 'menu con-pestana', 'aria-label': 'Menú principal' });
  estado.contenido = el('main', { class: 'contenido' });
  seguirToques(estado.contenido);
  pintarMenu();
  Promise.resolve(db().rpc('es_equipo')).then(({ data }) => { if (data && estado.consola) estado.consola.hidden = false; }).catch(() => {});
  // Teléfono: el menú es un panel lateral que abre el botón de la barra
  // Teléfono (≤760 px): panel que se abre y cierra. Pantallas mayores: barra completa o compacta (solo iconos,
  // se despliega al pasar el mouse); la preferencia se recuerda en el navegador. En tablet parte compacta.
  const telefono = () => matchMedia('(max-width: 760px)').matches;
  let pref = null;
  try { pref = localStorage.getItem('isg.menu'); } catch { /* sin almacenamiento */ }
  // Con la isla (Enzo, 2026-11-30) el menú queda siempre compacto y se despliega al pasar el mouse: sin botón para cambiarlo
  const isla = document.documentElement.dataset.barra === 'isla';
  document.body.classList.toggle('menu-compacto', isla || (pref ? pref === 'compacto' : matchMedia('(max-width: 1100px)').matches));
  const alternarMenu = (abrir) => {
    if (abrir === false || telefono()) { document.body.classList.toggle('menu-abierto', abrir); return; }
    const compacto = document.body.classList.toggle('menu-compacto');
    try { localStorage.setItem('isg.menu', compacto ? 'compacto' : 'completo'); } catch { /* sin almacenamiento */ }
  };
  estado.menu.addEventListener('click', (ev) => { if (ev.target.closest('a')) alternarMenu(false); });
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') alternarMenu(false); });
  raiz.replaceChildren(
    el('div', { class: 'app' },
      el('header', { class: 'barra' },
        el('button', { type: 'button', class: 'boton-icono menu-boton', 'aria-label': 'Mostrar u ocultar el menú', title: 'Mostrar u ocultar el menú', onclick: () => alternarMenu() }, icono('menu')),
        estado.selector,
        // El cliente es el protagonista; ISgestión va chico al lado, como firma ("con ISgestión", igual que en la bienvenida)
        el('span', { class: 'barra-con', title: 'Hecho con ISgestión' }, 'con', logo({ alto: 15 })),
        el('div', { class: 'barra-espacio' }),
        buscadorPantallas(() => estado.menu, { buscarDatos }),
        el('div', { class: 'barra-espacio' }),
        el('div', { class: 'usuario' },
          (estado.consola = el('a', { class: 'boton boton-secundario boton-chico solo-escritorio', href: 'consola/', hidden: true, title: 'Consola de la plataforma (equipo ISgestión)' }, icono('ajustes', { tam: 14 }), 'Consola')),
          el('button', { type: 'button', class: 'correo solo-escritorio', title: 'Mi PIN personal (crear o cambiar)', onclick: () => import('./pin.js?v=a871fc9a').then((m) => m.miPin(db())) }, estado.usuario.email),
          (estado.botonNotif = botonNotificaciones(estado.usuario.id, () => (estado.empresa?.grupo ? estado.empresas[0]?.id : estado.empresa?.id))),
          botonModo(),
          botonSonido(),
          el('button', { type: 'button', class: 'boton-icono solo-escritorio', title: 'Cerrar sesión', 'aria-label': 'Cerrar sesión', onclick: () => salir() }, icono('salir')))),
      franja(estado.usuario.id, () => (estado.empresa?.grupo ? estado.empresas[0]?.id : estado.empresa?.id)),
      // Teléfono (propuesta C, 2026-12-21): barra de arriba con el botón del cajón, la empresa y las notificaciones. En el
      // Inicio no sale: su cabecera azul ya trae los mismos botones
      (estado.barraTel = barraTelefono()),
      el('div', { class: 'cuerpo' }, estado.menu, el('div', { class: 'menu-velo', onclick: () => alternarMenu(false) }), estado.contenido),
      // Teléfono: barra de navegación abajo (core/movil.js; oculta en pantallas grandes)
      (estado.barraMovil = barraMovil({ visibles: estado.visibles, apartados: estado.apartados, rutas: estado.rutas, puede: estado.puede, ctx: contexto })),
      // Ayuda con IA (core/soporte.js): conoce solo las pantallas que esta cuenta ve en el menú
      botonSoporte({
        db: db(),
        empresaId: () => (estado.empresa?.grupo ? estado.empresas[0]?.id : estado.empresa?.id),
        usuarioId: estado.usuario.id,
        pantallas: () => [...estado.rutas.values()].map(({ item, modulo }) => ({ id: item.id, nombre: item.label, modulo: modulo.id, moduloNombre: modulo.nombre, oculto: !!item.oculto })),
        // Enlace a un dato de otra empresa del grupo: se cambia a esa empresa y se abre la pantalla
        cambiarEmpresa: (id, ruta) => {
          const e = estado.empresas.find((x) => x.id === id);
          if (!e) { location.hash = ruta; return; }
          if (e.id === estado.empresa?.id) { location.hash = ruta; return; }
          history.pushState(null, '', ruta);
          activarEmpresa(e);
        },
      }),
    ),
  );
}

// Teléfono: barra de arriba y cajón lateral del menú (core/movil.js, abrirCajon; contenido en core/vistas/mas.js)
function barraTelefono() {
  const varias = estado.empresas.length > 1;
  const marca = marcaGuardada(estado.empresa.id)?.logo;
  const nombre = [marca ? el('img', { src: marca, alt: '' }) : el('span', { class: 'punto', style: `background:${estado.empresa.color || 'var(--empresa)'}` }), el('span', {}, nombreEmpresa(estado.empresa))];
  return el('header', { class: 'barra-tel' },
    botonCajon(),
    varias ? el('button', { type: 'button', class: 'bt-empresa', 'aria-label': `${nombreEmpresa(estado.empresa)}: cambiar empresa`, onclick: elegirEmpresaMovil }, ...nombre, icono('abajo', { tam: 16 }))
      : el('span', { class: 'bt-empresa' }, ...nombre),
    el('button', { type: 'button', class: 'bt-icono', 'aria-label': 'Notificaciones', onclick: () => estado.botonNotif?.click() }, icono('campana', { tam: 22 })));
}
function botonCajon(clase = 'bt-icono') {
  return el('button', { type: 'button', class: `${clase} tel-menu`, 'aria-label': 'Abrir el menú', 'aria-haspopup': 'true', onclick: () => abrirMenuMovil() }, icono('menu', { tam: 22 }));
}
function abrirMenuMovil() {
  const ctx = contexto();
  abrirCajon(cajonMenu(ctx, {
    empresas: estado.empresas, cambiarEmpresa: (e) => { location.hash = '#/'; activarEmpresa(e); }, apartados: estado.apartados,
    modo: modoGuardado, cambiarModo, abrirNotificaciones: () => estado.botonNotif?.click(), salir,
    abrirAyuda: document.querySelector('.sop-boton') ? () => document.querySelector('.sop-boton')?.click() : null,
    iconoDe: (it) => iconoVista({ ...it, modulo: estado.rutas.get(it.id)?.modulo ?? {} }),
  }));
}

// Icono de cada opción del menú (para distinguirlas con la barra compacta): el del manifiesto (item.icono),
// uno según lo que hace la vista, o el del módulo.
const ICONO_VISTA = [
  [/documentos de empresa/i, 'carpeta'], [/panel|resultados|utilidad|grupo/i, 'grafico'], [/tablero/i, 'columnas'], [/agenda|calendario|planificaci/i, 'calendario'],
  [/roles y permisos|firma/i, 'escudo'], [/trabajadores|usuarios|^personas|roles operativos/i, 'users'],
  [/horas|marcaje|asistencia/i, 'reloj'], [/accidentes|salidas m[eé]dicas/i, 'alerta'], [/resumen/i, 'lista'],
  [/precio|cargos y tratos|condiciones/i, 'etiqueta'], [/veh[ií]culos|flota/i, 'camion'], [/servicios/i, 'llave'],
  [/pago|cobro|venta|^caja$|gastos|cuentas|por cobrar|cierres/i, 'dinero'],
  [/stock|movimientos|almacenes|conteo|solicitudes/i, 'caja'], [/tareas|matriz|estado documental/i, 'check'],
  [/auditor/i, 'ojo'], [/empresa|clientes/i, 'building'], [/dise[ñn]o|par[aá]metros|categor[ií]as|tipos de/i, 'ajustes'],
  [/documento|fichas|partes|informe|registros|requisitos|cotizaciones/i, 'documento'],
];
const iconoVista = (it) => it.icono ?? ICONO_VISTA.find(([re]) => re.test(it.label))?.[1] ?? it.modulo.icono;

// Con pocas pantallas (p. ej. alguien que solo tiene Taller), el menú muestra cada pantalla en vez de un apartado con
// pestañas: así un operador ve Tablero, Calendario, Agenda… directo en la columna (pedido de Enzo, 2026-10-27).
const MAX_MENU_EXPANDIDO = 10;

function pintarMenu() {
  const enlace = (href, ic, texto) => el('a', { href }, icono(ic),   // sin title: el menú se despliega al pasar el mouse y el texto ya se ve
    el('span', { class: 'menu-texto' }, texto));
  const total = [...estado.apartados.grupos.values()].flat().reduce((s, ap) => s + ap.items.length, 0);
  estado.menuExpandido = total <= MAX_MENU_EXPANDIDO;
  // Grupos plegables (Enzo, 2026-11-02): el título abre o cierra el grupo y se recuerda en el navegador (isg.menu.cerrados)
  let cerrados = [];
  try { cerrados = JSON.parse(localStorage.getItem('isg.menu.cerrados') ?? '[]'); } catch { /* sin almacenamiento */ }
  const plegar = (ev) => {
    const g = ev.currentTarget.closest('.menu-grupo');
    const cerrado = g.classList.toggle('cerrado');
    ev.currentTarget.setAttribute('aria-expanded', String(!cerrado));
    const ahora = [...estado.menu.querySelectorAll('.menu-grupo.cerrado')].map((x) => x.dataset.grupo);
    try { localStorage.setItem('isg.menu.cerrados', JSON.stringify(ahora)); } catch { /* sin almacenamiento */ }
  };
  const enlaces = (apartados) => apartados.flatMap((ap) => {
    if (estado.menuExpandido) return ap.items.map((it) => { const a = enlace(`#/${it.id}`, iconoVista(it), it.label); a.dataset.vista = it.id; return a; });
    const a = enlace(`#/${ap.items[0].id}`, ap.items.length > 1 ? ap.icono : iconoVista(ap.items[0]), ap.items.length > 1 ? ap.label : ap.items[0].label);
    a.dataset.apartado = ap.id;
    return [a];
  });
  // Orden (Enzo, 2026-11-02): los módulos sin categoría (Tareas) van fijos arriba, junto a Inicio; RRHH al final
  const categorias = [...estado.apartados.grupos].filter(([c]) => c).sort(([a], [b]) => (a === 'RRHH') - (b === 'RRHH'));
  const fijos = estado.apartados.grupos.get('') ?? [];
  const grupos = categorias.map(([categoria, apartados]) =>
    el('div', { class: `menu-grupo${cerrados.includes(categoria) ? ' cerrado' : ''}`, 'data-grupo': categoria },
      el('h3', {}, el('button', { type: 'button', class: 'menu-plegar', 'aria-expanded': String(!cerrados.includes(categoria)), onclick: plegar },
        el('span', {}, categoria), icono('abajo', { tam: 14 }))),
      enlaces(apartados)));
  // En el Grupo no hay Inicio: su primera pantalla hace de inicio
  // Novedades (Núcleo 025): fija debajo de Tareas, con el contador de no leídas
  const novedades = enlace('#/novedades', 'brillo', 'Novedades');
  const contador = el('span', { class: 'menu-contador', hidden: true });
  novedades.append(contador);
  const ponerContador = (n) => { contador.hidden = !n; contador.textContent = n > 9 ? '9+' : String(n); novedades.title = n ? `Novedades (${n} sin leer)` : 'Novedades'; };
  alCambiarContador(ponerContador);
  contarNoLeidas(db()).then(ponerContador).catch(() => {});
  const arriba = [...(estado.empresa.grupo ? [] : [enlace('#/', 'inicio', 'Inicio')]), ...enlaces(fijos), novedades];
  estado.menu.replaceChildren(el('span', { class: 'menu-pestana', 'aria-hidden': 'true' }), el('div', { class: 'menu-logo', 'aria-hidden': 'true' }, logo({ alto: 34 })), ...(arriba.length ? [el('div', { class: 'menu-grupo' }, arriba)] : []), ...grupos);
  actualizarContadores();
}

// Burbuja numerada para pantallas con `contador(api, empresaId, ctx)` en el manifiesto (cuánto hay por atender): en la opción
// del menú (la suma de sus pantallas), en la pestaña, en la barra del teléfono ("Más" suma lo que no está en la barra) y en
// la pantalla Más. Se cuenta al pintar el menú, al cambiar de pantalla (a lo más cada 15 s), cada 2 minutos, al volver a la
// ventana y cuando una vista avisa con window.dispatchEvent(new Event('isg:contadores')). En el Grupo no se cuenta.
async function actualizarContadores() {
  if (!estado.menu || !estado.empresa || estado.empresa.grupo) { estado.conteos = null; return; }
  const empresaId = estado.empresa.id;
  if (estado.conteos?.empresaId !== empresaId) estado.conteos = { empresaId, n: new Map() };
  estado.conteoAl = Date.now();
  const items = [...estado.apartados.porId.values()].flatMap((ap) => ap.items).filter((it) => typeof it.contador === 'function');
  const ctx = contexto('');
  await Promise.all(items.map(async (it) => {
    let n = 0;
    try { n = Number(await it.contador(db(), empresaId, ctx)) || 0; } catch { return; }   // sin conexión: queda el número que había
    if (estado.conteos?.empresaId === empresaId) estado.conteos.n.set(it.id, n);
  }));
  if (estado.conteos?.empresaId === empresaId) pintarContadores();
}

// `origenes`: de qué pantallas sale el número ([{ id, titulo, n }]); se lee al pasar el mouse y tocar la burbuja lleva a la primera
function ponerBurbuja(a, n, origenes = null) {
  let b = a.querySelector(':scope > .menu-contador');
  if (!b) { if (!n) return; a.append((b = el('span', { class: 'menu-contador' }))); }
  b.hidden = !n;
  b.textContent = n > 99 ? '99+' : String(n);
  const detalle = (origenes ?? []).map((o) => `${o.titulo}: ${o.n}`).join(' · ');
  b.title = detalle;
  b.setAttribute('aria-label', detalle ? `${n} por atender (${detalle})` : `${n} por atender`);
  b.onclick = origenes?.length ? (e) => { e.preventDefault(); location.hash = `#/${origenes[0].id}`; } : null;
}

function pintarContadores() {
  if (!estado.conteos || !estado.menu) return;
  const n = (id) => estado.conteos.n.get(id) ?? 0;
  const suma = (ids) => ids.reduce((s, id) => s + n(id), 0);
  const deApartado = (ap) => suma(ap.items.map((it) => it.id));
  const origenes = (ap) => ap.items.filter((it) => n(it.id)).map((it) => ({ id: it.id, titulo: it.pestana ?? it.label, n: n(it.id) }));
  for (const a of estado.menu.querySelectorAll('a[data-vista]')) ponerBurbuja(a, n(a.dataset.vista));
  for (const a of estado.menu.querySelectorAll('a[data-apartado]')) {
    const ap = estado.apartados.porId.get(a.dataset.apartado) ?? { items: [] };
    ponerBurbuja(a, deApartado(ap), origenes(ap));
  }
  for (const a of estado.contenido?.querySelectorAll('.pestanas-apartado a.pestana') ?? []) ponerBurbuja(a, n(a.getAttribute('href').slice(2)));
  for (const a of estado.contenido?.querySelectorAll('a.mas-modulo') ?? []) {
    const id = a.getAttribute('href').slice(2); const ap = estado.apartadoDe.get(id);
    ponerBurbuja(a, ap && ap.items[0].id === id ? deApartado(ap) : n(id));
  }
  const barra = [...(estado.barraMovil?.querySelectorAll('.bm-item') ?? [])];
  const enBarra = barra.map((a) => a.dataset.vista);
  for (const a of barra) ponerBurbuja(a, n(a.dataset.vista));
  // El botón del cajón suma lo que no está en la barra de abajo
  for (const b of document.querySelectorAll('.tel-menu')) ponerBurbuja(b, suma([...estado.conteos.n.keys()].filter((id) => !enBarra.includes(id))));
}
// Al llegar a una pantalla: se pintan los números que hay y, si son de hace más de 15 s, se vuelve a contar
function contadoresAlNavegar() {
  pintarContadores();
  if (Date.now() - (estado.conteoAl ?? 0) > 15000) actualizarContadores();
}
window.addEventListener('focus', () => contadoresAlNavegar());
window.addEventListener('isg:contadores', () => actualizarContadores());
setInterval(() => { if (document.visibilityState === 'visible') actualizarContadores(); }, 120000);

// Logo de la empresa en el selector de la barra, en lugar del punto de color (si la empresa tiene logo)
// Pestaña del menú (opción E elegida por Enzo, 2026-11-30): la dibuja la misma opción activa (CSS, .menu.con-pestana), así
// sigue a su opción aunque el menú se contraiga, se abra o se pliegue un grupo. Al cambiar de pantalla, una copia viaja
// desde la opción anterior a la nueva y desaparece al llegar: solo es la animación de paso, nunca queda una medida vieja.
function viajarPestana(antes) {
  const menu = estado.menu; const p = menu?.querySelector('.menu-pestana');
  const a = menu?.querySelector('a[aria-current="page"]');
  if (!p || !a || !antes || !a.offsetParent || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const rm = menu.getBoundingClientRect(); const ra = a.getBoundingClientRect();
  if (Math.abs(ra.top - antes.top) < 2) return;
  // Parte en la opción anterior y se desliza con transform (sin recalcular la página en cada cuadro); al llegar, la copia
  // se apaga y la opción se llena en el mismo cuadro, sin transición: no hay cuadros con dos pestañas o ninguna.
  const lugar = (r) => ({ top: `${r.top - rm.top + menu.scrollTop}px`, height: `${r.height}px`, left: `${r.left - rm.left}px` });
  clearTimeout(viajarPestana.t);
  a.classList.add('llegando');
  p.classList.add('sin-mov'); Object.assign(p.style, lugar(antes), { transform: 'translate3d(0,0,0)' }); p.hidden = false; p.classList.add('viajando');
  requestAnimationFrame(() => requestAnimationFrame(() => {
    p.classList.remove('sin-mov');
    Object.assign(p.style, { transform: `translate3d(${ra.left - antes.left}px, ${ra.top - antes.top}px, 0)`, height: `${ra.height}px` });
  }));
  viajarPestana.t = setTimeout(() => { a.classList.remove('llegando'); p.classList.remove('viajando'); }, 330);
}

function ponerLogo(logo) {
  const punto = estado.selector?.querySelector('.punto, .selector-logo');
  if (!logo || !punto) return;
  punto.replaceWith(el('img', { class: 'selector-logo', src: logo, alt: '' }));
}

// Teléfono: tocar el logo de la cabecera del Inicio abre esta hoja para cambiar de empresa o pasar al Grupo
function elegirEmpresaMovil() {
  const dlg = el('dialog', { class: 'modal elegir-empresa' });
  const ir = (accion) => () => { dlg.close(); history.replaceState(null, '', `${location.pathname}${location.search}#/`); accion(); };
  const fila = (punto, texto, sub, actual, accion) => el('button', { type: 'button', class: `mas-fila${actual ? ' actual' : ''}`, 'aria-current': String(actual), onclick: actual ? () => dlg.close() : ir(accion) },
    punto, el('span', { class: 'mas-fila-texto' }, el('strong', {}, texto), sub ? el('span', { class: 'texto-suave texto-chico' }, sub) : null),
    actual ? icono('check', { tam: 18 }) : icono('derecha', { tam: 16 }));
  dlg.append(
    el('div', { class: 'modal-cabecera' }, el('h2', {}, 'Cambiar empresa'),
      el('button', { type: 'button', class: 'boton-icono', 'aria-label': 'Cerrar', onclick: () => dlg.close() }, icono('cerrar'))),
    el('div', { class: 'modal-cuerpo' }, el('div', { class: 'mas-lista' },
      fila(el('span', { class: 'selector-grupo-icono' }, icono('building', { tam: 14 })), 'Grupo', 'todas las empresas', !!estado.empresa.grupo, () => activarGrupo()),
      estado.empresas.map((e) => fila(el('span', { class: 'punto', style: `background:${e.color || COLOR_BASE}` }), nombreEmpresa(e), e.rut, e.id === estado.empresa.id, () => activarEmpresa(e))))));
  dlg.addEventListener('close', () => dlg.remove());
  dlg.addEventListener('click', (ev) => { if (ev.target === dlg) dlg.close(); });
  document.body.append(dlg);
  dlg.showModal();
}

// Selector de empresa en la barra (02 Arquitectura §7). Oculto si tiene una sola.
function selectorEmpresa() {
  const nombre = el('span', {}, estado.empresa.grupo ? 'Grupo' : nombreEmpresa(estado.empresa));
  if (estado.empresas.length < 2) {
    return el('div', { class: 'selector' }, el('span', { class: 'selector-boton', 'aria-label': 'Empresa' }, el('span', { class: 'punto' }), nombre));
  }
  const filtro = el('input', { type: 'search', class: 'campo', placeholder: 'Buscar empresa…', 'aria-label': 'Buscar empresa' });
  const opciones = el('div', { role: 'listbox' });
  const lista = el('div', { class: 'selector-lista', hidden: true }, filtro, opciones,
    el('div', { class: 'atajo' }, 'Ctrl+K para cambiar de empresa'));
  const botonSel = el('button', { type: 'button', class: 'selector-boton', 'aria-haspopup': 'listbox', 'aria-expanded': 'false' },
    el('span', { class: 'punto' }), el('span', { class: 'selector-nombre' }, nombre), icono('abajo', { tam: 16 }));

  function pintarOpciones() {
    const q = filtro.value.trim().toLowerCase();
    // Primera opción: el espacio Grupo (todas las empresas juntas)
    const grupo = !q || 'grupo todas las empresas'.includes(q) ? (() => {
      const op = el('button', { type: 'button', class: 'selector-opcion selector-grupo', role: 'option', 'aria-current': String(!!estado.empresa.grupo) },
        el('span', { class: 'selector-logo-op' }, icono('building', { tam: 18 })), el('span', { class: 'selector-op-nombre' }, 'Grupo'), el('span', { class: 'rut' }, 'todas las empresas'));
      op.addEventListener('click', () => { cerrar(); if (!estado.empresa.grupo) { history.replaceState(null, '', `${location.pathname}${location.search}#/`); activarGrupo(); } });
      return op;
    })() : null;
    opciones.replaceChildren(...(grupo ? [grupo] : []), ...estado.empresas
      .filter((e) => !q || `${nombreEmpresa(e)} ${e.rut}`.toLowerCase().includes(q))
      .map((e) => {
        const op = el('button', { type: 'button', class: 'selector-opcion', role: 'option', 'aria-current': String(e.id === estado.empresa.id) },
          marcaOpcion(e),
          el('span', { class: 'selector-op-nombre' }, nombreEmpresa(e)), el('span', { class: 'rut' }, e.rut),
          e.id === estado.empresa.id ? el('span', { class: 'selector-actual', 'aria-hidden': 'true' }, icono('check', { tam: 16 })) : null);
        op.addEventListener('click', () => {
          cerrar(); if (e.id === estado.empresa.id) return;
          if (estado.empresa.grupo) history.replaceState(null, '', `${location.pathname}${location.search}#/`);   // las vistas del Grupo no existen en una empresa
          activarEmpresa(e);
        });
        return op;
      }));
  }
  // Logo de cada empresa en la lista (o su punto de color si no tiene); se firman al abrir la lista por primera vez
  function marcaOpcion(e) {
    const url = estado.logos.get(e.id) ?? (e.id === estado.empresa.id && marcaGuardada(e.id)?.v === 2 ? marcaGuardada(e.id).logo : null);
    return el('span', { class: 'selector-logo-op' }, url ? el('img', { src: url, alt: '' }) : el('span', { class: 'punto', style: `background:${e.color || COLOR_BASE}` }));
  }
  async function cargarLogos() {
    const faltan = estado.empresas.filter((e) => e.logo_url && !estado.logos.has(e.id));
    if (!faltan.length) return;
    // logoChico (core/movil.js) recorta el borde vacío de cada logo
    await Promise.all(faltan.map(async (e) => { try { estado.logos.set(e.id, await logoChico(await urlFirmada(db(), e.logo_url, 120))); } catch { /* sin logo: queda el punto */ } }));
    if (!lista.hidden) pintarOpciones();
  }
  function abrir() {
    lista.hidden = false; botonSel.setAttribute('aria-expanded', 'true');
    filtro.value = ''; pintarOpciones(); filtro.focus(); cargarLogos();
  }
  function cerrar() { lista.hidden = true; botonSel.setAttribute('aria-expanded', 'false'); }

  botonSel.addEventListener('click', () => (lista.hidden ? abrir() : cerrar()));
  filtro.addEventListener('input', pintarOpciones);
  filtro.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') opciones.querySelector('.selector-opcion')?.click();
    if (ev.key === 'Escape') { cerrar(); botonSel.focus(); }
  });
  const contenedor = el('div', { class: 'selector' }, botonSel, lista);
  contenedor.abrir = abrir;
  contenedor.cerrar = cerrar;
  return contenedor;
}

document.addEventListener('keydown', (ev) => {
  if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k' && estado.selector?.abrir) {
    ev.preventDefault();
    estado.selector.abrir();
  }
});
// Casillas redondas (estilos.css): el destello solo cuando la persona marca, no al pintar una lista ya marcada
document.addEventListener('change', (ev) => {
  const c = ev.target;
  if (c.matches?.('.casilla > input[type="checkbox"]:not(.interruptor), input[type="checkbox"].casilla-sola')) c.classList.toggle('casilla-anim', c.checked);
});
document.addEventListener('click', (ev) => {
  if (estado.selector?.cerrar && !estado.selector.contains(ev.target)) estado.selector.cerrar();
});

// ---------------------------------------------------------------- Rutas (#/<modulo>.<vista>?param=valor)

// Arma el enlace a una vista: ruta('rrhh.ficha', { p: id }) → '#/rrhh.ficha?p=…'
export function ruta(id, params = {}) {
  const q = new URLSearchParams(params).toString();
  return `#/${id}${q ? `?${q}` : ''}`;
}

// Contexto que reciben las vistas (y la acción del "+" de la barra del teléfono)
function contexto(query = decodeURIComponent(location.hash.replace(/^#\/?/, '')).split('?')[1] ?? '') {
  return {
    empresa: estado.empresa,
    usuario: estado.usuario,
    puede: estado.puede,
    api: db(),
    params: Object.fromEntries(new URLSearchParams(query)),
    ruta,
    hayVista: (id) => estado.rutas.has(id),   // la pantalla existe para esta empresa y rol (no oculta)
    refrescar: navegar,
    // Espacio Grupo: las empresas con los permisos del usuario en cada una, y abrir una pantalla en una empresa
    grupo: estado.grupo,
    empresas: estado.empresas,
    abrirEnEmpresa: (empresa, hash) => { history.pushState(null, '', `${location.pathname}${location.search}${hash}`); activarEmpresa(empresa); },
  };
}

async function navegar() {
  if (!estado.contenido) return;
  const [id, query = ''] = decodeURIComponent(location.hash.replace(/^#\/?/, '')).split('?');
  // Volver a una pantalla del Grupo desde una empresa (ej.: el detalle de una persona abierto desde Grupo → Cierre):
  // se vuelve al espacio Grupo en vez de mostrar "Sección no disponible"
  if (id.startsWith('grupo.') && !estado.empresa?.grupo && !estado.rutas.has(id) && (estado.empresas?.length ?? 0) > 1) { activarGrupo(); return; }
  const actual = estado.rutas.get(id);
  // Se marca el apartado de la vista (las vistas ocultas, ej.: la ficha, marcan el de su vista padre).
  const resaltar = actual?.item.padre ?? id;
  // Si la pantalla padre está oculta para la empresa (vista compartida), se marca el apartado de su módulo
  const apartado = estado.apartadoDe?.get(resaltar) ?? [...(estado.apartadoDe?.values() ?? [])].find((ap) => ap.items.some((it) => it.id.split('.')[0] === id.split('.')[0]));
  const antes = estado.menu.querySelector('a[aria-current="page"]')?.getBoundingClientRect();   // de dónde parte la pestaña
  for (const a of estado.menu.querySelectorAll('a')) {
    const marcado = a.dataset.vista ? a.dataset.vista === resaltar
      : apartado ? a.dataset.apartado === apartado.id : a.getAttribute('href') === `#/${resaltar}`;
    a.toggleAttribute('aria-current', marcado);
    if (marcado) { a.setAttribute('aria-current', 'page'); a.closest('.menu-grupo.cerrado')?.classList.remove('cerrado'); }
  }
  viajarPestana(antes);
  marcarBarraMovil(estado.barraMovil, id, actual?.item.padre);
  if (estado.barraTel) estado.barraTel.hidden = !id;
  anotarHistorial(id);
  anotarUso(id);
  const turno = ++estado.render;
  const ctx = contexto(query);

  if (id === 'novedades') {
    const nodo = await import('./novedades.js?v=a871fc9a').then((m) => m.default(ctx)).catch((e) => estadoVacio('alerta', 'No se pudieron cargar las novedades', e.message));
    if (turno !== estado.render) return;
    if (estado.vistaActual !== location.hash) nodo.classList.add('vista-entra');
    estado.contenido.replaceChildren(nodo); estado.vistaActual = location.hash; contadoresAlNavegar(); return;
  }

  if (id === 'mas') {
    const nodo = mas(ctx, {
      empresas: estado.empresas, cambiarEmpresa: (e) => { location.hash = '#/'; activarEmpresa(e); }, apartados: estado.apartados,
      modo: modoGuardado, cambiarModo, abrirNotificaciones: () => estado.botonNotif?.click(), salir, iconoDe: (it) => iconoVista({ ...it, modulo: estado.rutas.get(it.id)?.modulo ?? {} }),
    });
    if (estado.vistaActual !== location.hash) nodo.classList.add('vista-entra');
    estado.contenido.replaceChildren(nodo); estado.vistaActual = location.hash; contadoresAlNavegar(); return;
  }

  // En el Grupo, el inicio es su primera pantalla
  if (!id && estado.empresa.grupo) {
    const primera = estado.visibles[0]?.menu.find((it) => !it.oculto);
    if (primera) { history.replaceState(null, '', `${location.pathname}${location.search}#/${primera.id}`); navegar(); return; }
  }
  if (!id) {
    const nodo = inicio(ctx, estado.visibles, { abrirNotificaciones: () => estado.botonNotif?.click(), elegirEmpresa: estado.empresas.length > 1 ? elegirEmpresaMovil : null, botonMenu: () => botonCajon('im-campana') });
    if (estado.vistaActual !== '') nodo.classList.add('vista-entra');
    estado.contenido.replaceChildren(nodo); estado.vistaActual = ''; contadoresAlNavegar(); return;
  }

  if (!actual) {
    // Un enlace de otra empresa (ej.: el taller abierto con InnovaServi elegida): ofrecer abrirlo en las otras
    const nodo = estadoVacio('candado', 'Sección no disponible', 'No existe o tu rol no tiene acceso en esta empresa.');
    const otras = estado.empresas.filter((e) => !e.grupo && e.id !== estado.empresa?.id);
    nodo.querySelector('.listado-acciones').prepend(...otras.map((e) => el('button', { type: 'button', class: 'boton boton-secundario', onclick: () => activarEmpresa(e) }, `Abrir en ${nombreEmpresa(e)}`)));
    estado.contenido.replaceChildren(nodo);
    return;
  }
  // Al refrescar la misma vista no se borra lo que hay mientras carga (evita parpadeo y salto de scroll).
  const nueva = estado.vistaActual !== location.hash;
  if (nueva) estado.contenido.replaceChildren(fantasmaDe(id, actual));
  // La ficha nace de la tarjeta que se tocó (core/ui/transiciones.js; propuesta D)
  const crecer = nueva && actual.item.oculto ? crecerDesdeTarjeta(estado.contenido) : null;
  estado.vistaActual = location.hash;
  try {
    const vista = (await actual.item.vista()).default;
    const nodo = await vista({ ...ctx, config: configModulo(actual.modulo, estado.modulosEmpresa.get(actual.modulo.id)) });
    if (nueva) nodo.classList.add('vista-entra');   // solo al llegar a otra vista, no al refrescar la misma
    // Icono de la vista junto al título (el mismo del menú)
    const h1 = nodo.querySelector?.(':scope > .listado-cabecera > h1, :scope > header > h1, :scope > .listado-cabecera > div > h1');
    if (h1 && !h1.querySelector('.titulo-icono')) h1.prepend(el('span', { class: 'titulo-icono' }, icono(iconoVista({ ...(actual.item.padre ? estado.rutas.get(actual.item.padre)?.item ?? actual.item : actual.item), modulo: actual.modulo }), { tam: 20 })));
    // Pestañas del apartado (si tiene más de una pantalla), sobre la vista; no en las vistas ocultas (fichas)
    const ap = !actual.item.oculto && !estado.menuExpandido ? estado.apartadoDe.get(id) : null;   // con el menú expandido las pestañas ya están en él
    const pestanasAp = !ap ? [] : matchMedia(CORTE_TELEFONO).matches ? itemsTelefono(ap.items, id) : ap.items;   // en el teléfono, sin las de computador (movil: false)
    const contenido = pestanasAp.length > 1
      ? el('div', { class: `apartado${nueva ? ' vista-entra' : ''}` },
        el('nav', { class: 'pestanas pestanas-apartado', 'aria-label': ap.label },
          pestanasAp.map((it) => el('a', { class: 'pestana', href: `#/${it.id}`, 'aria-current': it.id === id ? 'page' : null, title: it.pestana ? it.label : null }, it.pestana ?? it.label))),
        nodo)
      : nodo;
    if (contenido !== nodo) nodo.classList.remove('vista-entra');
    ajustarVolver(nodo, id);
    if (turno === estado.render) {
      const campo = nueva ? null : campoEscribiendo(estado.contenido);
      estado.contenido.replaceChildren(contenido); contadoresAlNavegar(); crecer?.listo();
      if (campo) devolverFoco(contenido, campo);
    }
  } catch (e) {
    crecer?.listo();
    if (esVersionVencida(e)) pedirActualizar();   // su versión ya no está publicada: el aviso pide actualizar
    if (turno === estado.render) {
      estado.contenido.replaceChildren(estadoVacio('alerta', 'No se pudo cargar', esVersionVencida(e) ? 'Esta pantalla es de una versión nueva de ISgestión: toca Actualizar arriba.' : e.message, true));
    }
  }
}
// Uso de pantallas (Núcleo 040, pedido de Enzo 2026-12-14): al entrar a una pantalla distinta de la anterior se anota
// (cuenta, empresa, pantalla, día, PC o teléfono) para el agente semanal "Uso de ISgestión". No se espera ni se avisa si falla.
function anotarUso(id) {
  const vista = (id || 'inicio').toLowerCase();
  const empresa = estado.empresa?.grupo ? null : (estado.empresa?.id ?? null);
  const clave = `${empresa}|${vista}`;
  if (estado.usoUltimo === clave) return;
  estado.usoUltimo = clave;
  try { db().rpc('anotar_uso', { p_empresa: empresa, p_vista: vista, p_telefono: matchMedia(CORTE_TELEFONO).matches }).then(() => null, () => null); } catch { /* sin conexión */ }
}
// "Volver" vuelve a la pantalla de donde se llegó (pedido de Enzo, 2026-11-03): de Facturas a una cotización y
// "Volver" debe dejar en Facturas, no en la lista de cotizaciones. Se anota cada pantalla visitada; ir a la
// penúltima es volver (se saca la última) y cambiar solo los parámetros de la misma pantalla la reemplaza.
function anotarHistorial(id) {
  const h = estado.historial ??= [];
  const hash = location.hash || '#/';
  if (h.at(-1) === hash) return;
  const idDe = (x) => x.replace(/^#\/?/, '').split('?')[0];
  if (h.at(-2) === hash) h.pop();
  else if (h.length && idDe(h.at(-1)) === id) h[h.length - 1] = hash;
  else h.push(hash);
  if (h.length > 50) h.shift();
  try { sessionStorage.setItem('isg.historial', JSON.stringify({ empresa: estado.empresa?.id, h })); } catch { /* sin almacenamiento */ }
}
// Los enlaces "Volver" de las fichas (a.volver, y el del taller en el teléfono) apuntan a la pantalla anterior, con su
// nombre, si se llegó desde otra pantalla; si se abrió directo (enlace, recarga), queda el destino fijo de la vista.
function ajustarVolver(nodo, id) {
  const previo = estado.historial?.at(-2);
  if (!previo) return;
  const idPrevio = previo.replace(/^#\/?/, '').split('?')[0];
  if (idPrevio === id) return;
  const nombre = idPrevio === '' ? 'Inicio' : estado.rutas.get(idPrevio)?.item.label ?? (idPrevio === 'mas' ? 'Más' : null);
  if (!nombre) return;
  for (const a of nodo.querySelectorAll?.('a.volver, a.om-volver') ?? []) {
    if (a.getAttribute('href') === previo) continue;
    a.setAttribute('href', previo);
    a.onclick = null;
    if (a.classList.contains('om-volver')) { a.setAttribute('aria-label', `Volver a ${nombre}`); continue; }
    for (const n of [...a.childNodes]) if (n.nodeType === Node.TEXT_NODE) n.remove();
    a.append(nombre);
  }
}
window.addEventListener('hashchange', navegar);
// Inicio, Tablero, Orden y Agenda tienen versión de teléfono: al cruzar el corte (girar la tablet, achicar la ventana) se repintan
matchMedia(CORTE_TELEFONO).addEventListener('change', () => { if (estado.contenido?.isConnected) navegar(); });

// Pantalla vacía o de error: icono, título, texto y acceso a Inicio (o reintentar)
function estadoVacio(ic, titulo, texto, reintentar = false) {
  return el('section', { class: 'estado-vacio' },
    el('span', { class: 'estado-vacio-icono' }, icono(ic, { tam: 28 })),
    el('h1', {}, titulo),
    el('p', { class: reintentar ? 'texto-error' : 'texto-suave' }, texto),
    el('div', { class: 'listado-acciones' },
      reintentar ? el('button', { type: 'button', class: 'boton boton-primario', onclick: () => navegar() }, 'Reintentar') : null,
      el('a', { class: `boton ${reintentar ? 'boton-secundario' : 'boton-primario'}`, href: '#/' }, 'Ir al inicio')));
}

// Bloques grises animados mientras llega la vista
// Mientras carga una vista: el cargador al centro (aparece tras un instante para no parpadear en cargas rápidas)
// Tarjetas fantasma mientras carga (core/ui/fantasma.js): la forma según la pantalla. Fichas (vistas ocultas) como ficha,
// calendarios como mes, en el teléfono y en las pantallas de tarjetas como tarjetas; lo demás como tabla
const VISTAS_TARJETAS = /tablero|trabajadores|catalogo\.productos|proyectos\.lista|capacitaciones|tareas\.lista|reportes\.lista|pos\.vender/;
function fantasmaDe(id, actual) {
  const ap = !actual.item.oculto && !estado.menuExpandido ? estado.apartadoDe.get(id) : null;
  const tipo = actual.item.oculto ? 'ficha' : /calendario|agenda/.test(id) ? 'calendario'
    : matchMedia(CORTE_TELEFONO).matches || VISTAS_TARJETAS.test(id) ? 'tarjetas' : 'tabla';
  return fantasmaVista(tipo, { pestanas: ap?.items.length ?? 0 });
}

// ---------------------------------------------------------------- Inicio

async function arrancar() {
  cargarManifiestos().catch(() => {});   // el código del menú se baja mientras se conecta y llegan las empresas
  activarCombos(document.body);   // listas largas con búsqueda y sugerencias en toda la app (core/ui/combo.js)
  try {
    await iniciarApi();
    alCambiarSesion((evento) => {
      if (evento === 'SIGNED_OUT') {
        estado.contenido = null;
        estado.selector = null;
        pantallaLogin();
      }
    });
    const sesion = await sesionActual();
    if (enlace) history.replaceState(null, '', `${location.pathname}${location.search}#/`);
    if (enlace?.error) pantallaLogin('El enlace no es válido o ya expiró. Pide una nueva invitación.');
    else if (sesion && (enlace?.tipo === 'invite' || enlace?.tipo === 'recovery')) pantallaClave(sesion);
    else if (sesion) await arrancarSesion(sesion);
    else pantallaLogin();
  } catch (err) {
    pantalla(el('h1', {}, 'ISgestión'), el('p', { class: 'texto-error' }, err.message));
  }
}

arrancar();
// Service worker siempre (antes solo al activar las notificaciones): guarda el código de la versión en el dispositivo (sw.js)
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js', { scope: './' }).catch(() => null);
iniciarNavidad();   // nieve y luces solo con ?navidad=1 (videos de marketing), core/navidad.js
vigilarVersion();   // aviso cuando se publica una versión nueva (core/version.js)

// Buscador de la isla: clientes (y proveedores) y patentes de la empresa actual, solo lectura y con los permisos de la
// cuenta (RLS). Cada resultado lleva a la pantalla que esta empresa tiene para verlo; si no tiene ninguna, no aparece.
async function buscarDatos(texto) {
  const empresa = estado.empresa; if (!empresa || empresa.grupo) return [];
  const limpio = texto.replace(/[^\p{L}\p{N} .-]/gu, ' ').trim(); if (limpio.length < 2) return [];
  const patente = limpio.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const hay = (id) => estado.rutas.has(id);
  const tareas = [];
  // Innova no ve Clientes y proveedores (está en el Grupo): sus clientes se abren como mandantes de Acreditación
  const vistaCliente = ['taller.clientes', 'terceros.listado', 'acreditacion.mandante'].find(hay) ?? null;
  if (vistaCliente) tareas.push(db().from('terceros').select('id, rut, razon_social, nombre_fantasia, tipo').eq('empresa_id', empresa.id).is('deleted_at', null)
    .or(`razon_social.ilike.%${limpio}%,nombre_fantasia.ilike.%${limpio}%,rut.ilike.%${limpio}%`).limit(6)
    .then(({ data }) => (data ?? []).map((t) => {
      const cliente = (t.tipo ?? []).includes('cliente');
      const destino = vistaCliente !== 'terceros.listado' && !cliente ? (hay('terceros.listado') ? 'terceros.listado' : null) : vistaCliente;
      const grupo = !cliente ? 'Proveedor' : destino === 'acreditacion.mandante' ? 'Mandante' : 'Cliente';
      return destino && { href: ruta(destino, { id: t.id }), nombre: t.nombre_fantasia || t.razon_social, detalle: t.rut || '', grupo, icono: 'building' };
    }).filter(Boolean)));
  if (patente.length >= 2 && hay('taller.vehiculo')) tareas.push(db().from('tal_vehiculos').select('id, patente, marca, modelo').eq('empresa_id', empresa.id).is('deleted_at', null)
    .ilike('patente', `%${patente}%`).limit(6)
    .then(({ data }) => (data ?? []).map((v) => ({ href: ruta('taller.vehiculo', { id: v.id }), nombre: v.patente, detalle: [v.marca, v.modelo].filter(Boolean).join(' '), grupo: 'Vehículo', icono: 'auto' }))));
  if (patente.length >= 2 && hay('flota.vehiculo')) tareas.push(db().from('flo_vehiculos').select('id, patente, marca, modelo').eq('empresa_id', empresa.id).is('deleted_at', null)
    .ilike('patente', `%${patente}%`).limit(6)
    .then(({ data }) => (data ?? []).map((v) => ({ href: ruta('flota.vehiculo', { id: v.id }), nombre: v.patente, detalle: [v.marca, v.modelo].filter(Boolean).join(' '), grupo: 'Flota', icono: 'auto' }))));
  // Órdenes y cotizaciones por número ("248", "000248", "N° 248", "#248")
  const numero = /^\s*(?:n[°º.]?\s*|#\s*)?(\d{1,9})\s*$/i.exec(texto)?.[1];
  const n = numero ? Number(numero) : null;
  if (n && hay('taller.orden')) tareas.push(db().from('tal_ordenes').select('id, numero, estado, tal_vehiculos(patente, marca, modelo)').eq('empresa_id', empresa.id).eq('numero', n).limit(1)
    .then(({ data }) => (data ?? []).map((o) => ({ href: ruta('taller.orden', { id: o.id }), nombre: `Orden N° ${String(o.numero).padStart(6, '0')}`,
      detalle: [o.tal_vehiculos?.patente, o.tal_vehiculos?.marca, o.tal_vehiculos?.modelo].filter(Boolean).join(' '), grupo: 'Orden', icono: 'llave' }))));
  if (n && hay('cotizaciones.editor')) tareas.push(db().from('cot_cotizaciones').select('id, numero, estado, terceros(razon_social, nombre_fantasia)').eq('empresa_id', empresa.id).is('deleted_at', null).eq('numero', n).limit(1)
    .then(({ data }) => (data ?? []).map((c) => ({ href: ruta('cotizaciones.editor', { id: c.id }), nombre: `Cotización N° ${String(c.numero).padStart(6, '0')}`,
      detalle: c.terceros?.nombre_fantasia || c.terceros?.razon_social || '', grupo: 'Cotización', icono: 'documento' }))));
  const listas = await Promise.all(tareas.map((t) => t.catch(() => [])));
  return listas.flat();
}
