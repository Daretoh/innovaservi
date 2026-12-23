// Voz y acciones del chat de Ayuda (2026-12-09, pedido de Enzo).
// Voz: dictar la pregunta con el reconocimiento del navegador (SpeechRecognition, es-CL; Chrome, Edge y Android; en
// iPhone depende de Safari) y escuchar la respuesta (speechSynthesis). Sin servicios pagados: todo en el dispositivo.
// El dictado sigue escuchando en las pausas cortas y envía tras ~2 s de silencio (o al volver a tocar el micrófono).
// Lee en voz alta solo con el parlante encendido; mientras lee aparece una barra con Detener y la voz, elegida entre las del equipo (las "Natural" de Edge y las
// de Google primero); la elección y si lee siempre quedan en el navegador.
// Acciones: el asistente solo PROPONE (crear o terminar una tarea); aquí se muestra la tarjeta con Confirmar y Cancelar
// y, al confirmar, la acción se hace con la sesión de la persona, igual que en la pantalla de Tareas (RLS de siempre).
import { el } from './ui/dom.js?v=7092fa90';
import { icono } from './ui/iconos.js?v=7092fa90';

const Reconocer = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
const sintesis = globalThis.speechSynthesis;
const CLAVE_VOZ = 'isg.ayuda.voz', CLAVE_NOMBRE = 'isg.ayuda.voz.nombre';
const leer = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const guardar = (k, v) => { try { localStorage.setItem(k, v); } catch { /* sin almacenamiento */ } };
const leerPref = () => leer(CLAVE_VOZ) === '1';

// Avisos de "está hablando" para mostrar u ocultar Detener
const oyentes = new Set();
const avisarHablando = (si) => oyentes.forEach((fn) => fn(si));

// Botón de micrófono: escucha mientras se habla (aunque haya pausas cortas) y, tras ~2 s de silencio o al volver a
// tocarlo, envía lo dictado. null si el navegador no reconoce voz.
const SILENCIO_MS = 2000;
// iPhone y iPad: Safari exige partir el micrófono en el mismo toque y falla con el modo continuo
const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
// Android: el modo continuo de Chrome repite frases y se corta solo; sin él, Chrome termina al dejar de hablar y se envía
const ANDROID = /Android/i.test(navigator.userAgent);
export function microfono(entrada, alTerminar) {
  if (!Reconocer) return null;
  // En iPhone se usa siempre el mismo reconocedor: crear uno nuevo en cada toque deja mudo al segundo
  let teclado = false, unico = null, rec = null, sesion = 0, base = '', silencio = null, vigia = null, enviar = true, eventos = [];
  const boton = el('button', { type: 'button', class: 'boton-icono sop-mic', title: 'Dictar: habla y se envía al terminar', 'aria-label': 'Dictar la pregunta' }, icono('microfono', { tam: 18 }));
  const ERRORES = { 'no-speech': 'no oyó voz', 'audio-capture': 'sin audio (otra app usa el micrófono)', 'not-allowed': 'sin permiso del micrófono', 'service-not-allowed': 'sin permiso del dictado', network: 'sin conexión para reconocer', aborted: 'se cortó' };
  // Deja el botón listo para otra vez; si "mandar", envía lo dictado. Cada sesión de escucha termina una sola vez.
  const terminar = (n, mandar = true, aviso = null) => {
    if (n !== sesion || !rec) return;
    clearTimeout(silencio); clearTimeout(vigia);
    rec = null;
    boton.classList.remove('escuchando'); boton.setAttribute('aria-label', 'Dictar la pregunta');
    const texto = entrada.value.trim();
    // Diagnóstico: si no quedó nada dictado, el cuadro dice qué respondió el navegador
    const error = eventos.find((e) => e.startsWith('error:'))?.slice(6);
    if (IOS && !texto) teclado = true;
    entrada.placeholder = IOS && !texto ? 'Toca el micrófono para dictar con el teclado' : aviso ?? (texto ? 'Escribe tu pregunta…' : `Micrófono: ${error ? (ERRORES[error] ?? error) : eventos.includes('voz') ? 'no entendió' : 'no oyó nada'} (${eventos.join(', ') || 'sin respuesta'}). Vuelve a tocarlo.`);
    if (mandar && texto) alTerminar(texto);
  };
  // Pide terminar y, si el navegador no avisa (pasa en iPhone), lo da por terminado igual
  const parar = (n) => {
    if (n !== sesion || !rec) return;
    try { rec.stop(); } catch { /* ya estaba detenido */ }
    clearTimeout(vigia);
    vigia = setTimeout(() => terminar(n, enviar), 1500);
  };
  const empezar = () => {
    const n = ++sesion;
    base = entrada.value.trim() ? `${entrada.value.trim()} ` : '';
    enviar = true; eventos = [];
    const r = IOS ? (unico ??= new Reconocer()) : new Reconocer();
    rec = r;
    r.lang = 'es-CL'; r.interimResults = true; r.continuous = !IOS && !ANDROID; r.maxAlternatives = 1;
    let partio = false;
    const anota = (e) => { if (n === sesion && !eventos.includes(e)) eventos.push(e); };
    r.onstart = () => { partio = true; anota('inicio'); };
    r.onaudiostart = () => { partio = true; anota('audio'); };
    r.onspeechstart = () => anota('voz');
    r.onresult = (ev) => {
      if (n !== sesion) return;
      const dicho = [...ev.results].map((x) => x[0].transcript).join(' ').replace(/\s+/g, ' ').trim();
      entrada.value = base + dicho; entrada.dispatchEvent(new Event('input'));
      // Cada palabra reinicia la espera: al quedar en silencio, termina y envía
      clearTimeout(silencio);
      silencio = setTimeout(() => parar(n), SILENCIO_MS);
    };
    r.onerror = (ev) => {
      anota(`error:${ev.error}`);
      if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') { enviar = false; terminar(n, false); }
    };
    r.onend = () => { anota('fin'); terminar(n, enviar); };
    boton.classList.add('escuchando'); boton.setAttribute('aria-label', 'Escuchando: toca para terminar');
    entrada.placeholder = 'Escuchando… toca el micrófono para terminar';
    try { r.start(); } catch (e) {
      // En iPhone, si el reconocedor quedó tomado, se descarta y el próximo toque usa uno nuevo
      unico = null; anota(`error:${e?.name || 'start'}`); terminar(n, false); return;
    }
    // Si el navegador no lo deja partir, se avisa en vez de quedar mudo
    setTimeout(() => {
      if (!partio && n === sesion && rec) { enviar = false; try { r.abort(); } catch { /* nada */ } unico = null; anota('no partió'); terminar(n, false); }
    }, 2500);
    // Si en 8 s no oyó nada, se apaga sola (no queda pegada escuchando)
    clearTimeout(silencio);
    silencio = setTimeout(() => { if (!entrada.value.trim() || entrada.value.trim() === base.trim()) { enviar = false; parar(n); } }, 8000);
  };
  boton.addEventListener('click', () => {
    if (rec) { parar(sesion); return; }
    // iPhone tras una falla: el dictado del teclado de Safari no falla; se abre el teclado en el mismo toque
    if (teclado) { callar(); entrada.placeholder = 'Toca el micrófono del teclado (abajo) y habla; después Enviar'; entrada.focus(); return; }
    // Se calla la lectura y parte en el mismo toque (Safari rechaza el micrófono si se espera)
    callar();
    empezar();
  });
  return boton;
}

// Voces en español del equipo, las de mejor calidad primero
function voces() {
  const todas = (sintesis?.getVoices() ?? []).filter((v) => v.lang?.toLowerCase().startsWith('es'));
  // Primero Alonso (la voz del video de Trabajos SPOT, Natural de Edge), después las Natural chilenas y las demás
  const peso = (v) => (/alonso/i.test(v.name) && /natural|online/i.test(v.name) ? -100 : 0) + (/natural|neural|online/i.test(v.name) ? 0 : /google/i.test(v.name) ? 1 : 2) * 10 + (v.lang === 'es-CL' ? 0 : /es-(419|US|MX|AR|CO)/.test(v.lang) ? 1 : 2);
  return todas.sort((a, b) => peso(a) - peso(b) || a.name.localeCompare(b.name));
}
const vozElegida = () => { const vs = voces(); return vs.find((v) => v.name === leer(CLAVE_NOMBRE)) ?? vs[0] ?? null; };

export const vozActiva = () => leerPref() && !!sintesis;
export function callar() { try { sintesis?.cancel(); } catch { /* nada */ } avisarHablando(false); }
export function hablar(markdown) {
  if (!sintesis) return;
  const texto = String(markdown)
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\*\*/g, '').replace(/^[-*•]\s+/gm, '').replace(/^\d+[.)]\s+/gm, '')
    .replace(/\$\s?([\d.]+)/g, '$1 pesos').replace(/#\/\S+/g, '').replace(/\n+/g, '. ');
  callar();
  const u = new SpeechSynthesisUtterance(texto);
  const v = vozElegida();
  if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'es-CL';
  // Como en el video: un poco más rápida y grave
  u.rate = 1.06; u.pitch = 0.95;
  u.onstart = () => avisarHablando(true);
  u.onend = u.onerror = () => avisarHablando(false);
  sintesis.speak(u);
}

// Barra que aparece sobre el cuadro de texto MIENTRAS lee: Detener y elegir la voz (las mejores primero)
export function barraLectura() {
  if (!sintesis) return null;
  const elegir = el('select', { class: 'sop-voz-elegir', 'data-nativo': '', title: 'Cambiar la voz', 'aria-label': 'Cambiar la voz' });
  const pintarVoces = () => {
    const vs = voces(), actual = vozElegida()?.name;
    elegir.replaceChildren(...vs.map((v) => el('option', { value: v.name, selected: v.name === actual }, `${v.name.replace(/^(Microsoft|Google)\s+/, '').replace(/\s*-\s*Spanish.*$/i, '')} (${v.lang})`)));
    elegir.hidden = vs.length < 2;
  };
  elegir.addEventListener('change', () => { guardar(CLAVE_NOMBRE, elegir.value); hablar('Hola, así suena esta voz.'); });
  sintesis.addEventListener?.('voiceschanged', pintarVoces);
  const barra = el('div', { class: 'sop-lectura', hidden: true, role: 'status' },
    el('span', { class: 'sop-lectura-texto' }, icono('parlante', { tam: 16 }), 'Leyendo en voz alta'),
    elegir,
    el('button', { type: 'button', class: 'boton boton-primario boton-chico', onclick: () => callar() }, 'Detener'));
  oyentes.add((si) => { if (si) pintarVoces(); barra.hidden = !si; });
  return barra;
}

// Parlante del encabezado: leer las respuestas en voz alta, encendido o apagado (al encender dice una frase de prueba,
// con la barra de Detener y la voz a la vista)
export function controlesVoz() {
  if (!sintesis) return null;
  const b = el('button', { type: 'button', class: 'boton-icono sop-voz' });
  const pintar = () => {
    const si = leerPref();
    b.classList.toggle('activo', si);
    b.title = si ? 'Leer respuestas en voz alta: encendido (toca para apagar)' : 'Leer respuestas en voz alta: apagado (toca para encender)';
    b.setAttribute('aria-label', b.title); b.setAttribute('aria-pressed', String(si));
    b.replaceChildren(icono(si ? 'parlante' : 'parlante_off', { tam: 18 }));
  };
  b.addEventListener('click', () => {
    const si = !leerPref(); guardar(CLAVE_VOZ, si ? '1' : '0'); pintar();
    if (si) hablar('Lectura en voz alta encendida. Puedes cambiar la voz aquí abajo.'); else callar();
  });
  pintar();
  return b;
}

const fechaTexto = (f) => (f ? new Date(`${f}T12:00:00`).toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long' }) : 'sin fecha');
const PRIO = { baja: 'Baja', media: 'Media', alta: 'Alta' };

// Tarjeta de una acción propuesta por el asistente, con Confirmar y Cancelar
export function tarjetaAccion(db, empresaId, a) {
  const detalles = a.tipo === 'crear_tarea'
    ? [['Título', a.titulo], ['Fecha', fechaTexto(a.fecha)], ['Prioridad', PRIO[a.prioridad] ?? a.prioridad], ['Responsable', a.responsable ?? 'Sin responsable'], ...(a.detalle ? [['Detalle', a.detalle]] : [])]
    : a.tipo === 'completar_tarea' ? [['Tarea', a.titulo]] : null;
  if (!detalles) return null;
  const titulo = a.tipo === 'crear_tarea' ? 'Crear tarea' : 'Marcar tarea como terminada';
  const pie = el('div', { class: 'sop-accion-pie' });
  const caja = el('div', { class: 'sop-accion' },
    el('div', { class: 'sop-accion-titulo' }, icono('check', { tam: 14 }), titulo),
    el('dl', {}, ...detalles.flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, String(v))])), pie);

  async function hacer() {
    if (a.tipo === 'crear_tarea') {
      const { categoriaAuto } = await import('../modulos/tareas/datos.js?v=7092fa90');
      const { error } = await db.from('tar_tareas').insert({
        empresa_id: empresaId(), titulo: a.titulo, detalle: a.detalle || null, fecha: a.fecha || null, prioridad: a.prioridad || 'media',
        responsable_id: a.responsable_id || null, repetir: 'no', categoria: categoriaAuto(a.titulo),
      });
      if (error) throw new Error(error.message);
      return 'Tarea creada.';
    }
    const { data, error } = await db.rpc('tar_estado', { p_tarea: a.tarea_id, p_estado: 'hecha' });
    if (error) throw new Error(error.message);
    return data ? 'Terminada. La siguiente repetición ya quedó creada.' : 'Tarea terminada.';
  }

  const confirmar = el('button', { type: 'button', class: 'boton boton-primario boton-chico' }, 'Confirmar');
  const cancelar = el('button', { type: 'button', class: 'boton boton-secundario boton-chico', onclick: () => pie.replaceChildren(el('span', { class: 'texto-suave texto-chico' }, 'Cancelado. No se hizo nada.')) }, 'Cancelar');
  confirmar.addEventListener('click', async () => {
    confirmar.disabled = true; cancelar.disabled = true;
    try {
      const ok = await hacer();
      pie.replaceChildren(el('span', { class: 'sop-accion-ok' }, icono('check', { tam: 14 }), ok), el('a', { class: 'sop-enlace', href: '#/tareas.lista' }, 'Ver tareas'));
    } catch (e) {
      confirmar.disabled = false; cancelar.disabled = false;
      pie.prepend(el('p', { class: 'texto-error texto-chico' }, e.message));
    }
  });
  pie.append(confirmar, cancelar);
  return caja;
}
