// Parte de trabajo: datos del informe, fotos y videos por etapa, vista previa, confirmar y reabrir.
// Ruta: #/reportes.parte?id=<parte_id>
import { el } from '../../../core/ui/dom.js?v=611b4517';
import { icono } from '../../../core/ui/iconos.js?v=611b4517';
import { boton } from '../../../core/ui/tabla.js?v=611b4517';
import { abrirFormulario } from '../../../core/ui/modal.js?v=611b4517';
import { avisar } from '../../../core/ui/aviso.js?v=611b4517';
import { subirArchivo, urlFirmada, eliminarArchivo, limiteVideo, megas } from '../../../core/adjuntos.js?v=611b4517';
import { prepararVideo } from '../../../core/video.js?v=611b4517';
import { panelSubida } from '../../../core/ui/subida.js?v=611b4517';
import { fechaLarga, nombreDia, fechaCorta } from '../../../core/ui/formato.js?v=611b4517';
import { botonesFotos } from '../../../core/ui/camara.js?v=611b4517';
import { marcarFoto } from '../../../core/ui/marcar.js?v=611b4517';
import { guardarFoto, fotosPendientes, sincronizar, alCambiar, esSinSenal, avance, descartarFoto } from '../cola.js?v=611b4517';
import { cargarParte, ETAPAS, opcionesEtapa, valorEtapa, desdeValorEtapa, nombreTercero, comprimirFoto, urlsFirmadas, faenasDistintas } from '../datos.js?v=611b4517';

let etapaSubida = 'antes';

export default async function vista(ctx) {
  // Sin señal (2026-12-09): el parte se abre como estaba la última vez que se cargó en este teléfono y las fotos se
  // pueden seguir sacando (quedan guardadas aquí); los datos del informe no se editan hasta volver la señal.
  const guardado = `isg.rep.parte.${ctx.params.id}`;
  let datos; let sinRed = false;
  try {
    datos = await cargarParte(ctx, ctx.params.id);
    try { if (datos.parte) localStorage.setItem(guardado, JSON.stringify(datos)); } catch { /* sin espacio: no importa */ }
  } catch (e) {
    const copia = localStorage.getItem(guardado);
    if (!copia || !esSinSenal(e)) throw e;
    datos = JSON.parse(copia); sinRed = true;
  }
  const volver = el('a', { class: 'volver', href: ctx.ruta('reportes.lista') }, icono('volver', { tam: 16 }), 'Partes de trabajo');
  if (!datos.parte) return el('section', { class: 'listado' }, volver, el('h1', {}, 'Parte no encontrado'));
  const { parte, faenas } = datos;
  // Las imágenes de las observaciones (etapa 'obs', máx. 4) van aparte de las fotos por etapa
  const fotosObs = datos.media.filter((m) => m.etapa === 'obs');
  const media = datos.media.filter((m) => m.etapa !== 'obs');
  const confirmado = parte.estado === 'confirmado';
  const puedeFotos = !confirmado && ctx.puede('reportes', 'editar') && ctx.puede('reportes', 'crear');
  const editable = puedeFotos && !sinRed;
  const urls = sinRed ? new Map() : await urlsFirmadas(ctx.api, datos.media.map((m) => m.ruta)).catch(() => new Map());
  // Fotos guardadas en este teléfono que todavía no suben: se ven en su etapa con "Por subir"
  const enCola = await fotosPendientes(parte.id);
  const distintas = faenasDistintas(faenas);
  const varias = distintas.length > 1;
  const procesos = parte.procesos ?? [];
  const opciones = opcionesEtapa(procesos);
  if (!opciones.some(([k]) => k === etapaSubida)) etapaSubida = 'antes';   // el paso elegido era de otro parte

  // ---- Datos (se guardan al salir de cada campo)
  const campo = (id, etiqueta, valor, largo = false, sugerido = '') => {
    const c = largo
      ? Object.assign(el('textarea', { class: 'campo', rows: 3, disabled: !editable, id: `p-${id}` }), { value: valor ?? '' })
      : el('input', { class: 'campo', value: valor ?? '', disabled: !editable, id: `p-${id}`, placeholder: sugerido });
    c.addEventListener('change', async () => {
      const { error } = await ctx.api.from('rep_partes').update({ [id]: c.value.trim() || null }).eq('id', parte.id);
      if (error) avisar(error.message, 'error'); else avisar('Guardado.');
    });
    return el('div', { class: 'form-fila' }, el('label', { for: `p-${id}` }, etiqueta), c);
  };

  // ---- Subida de fotos y videos. Cámara: varias fotos seguidas sin salir de la página (core/ui/camara.js), eligiendo ahí
  // mismo a qué etapa o proceso va cada una; Galería: varias ya tomadas (también videos).
  // Fotos (2026-12-09, Enzo: sin internet "se borran todas las fotos"): cada una se achica y se guarda primero en el
  // teléfono y después se sube desde ahí (modulos/reportes/cola.js); si no hay señal quedan guardadas y se suben solas.
  // El avance va en un panel fijo que al terminar deja el resultado a la vista.
  const destinoFila = (k) => ({ ...desdeValorEtapa(k), faena_id: distintas.length === 1 ? distintas[0].faena_id : null });
  let subiendo = false;
  const subir = async (archivos) => {
    if (!archivos.length || subiendo) return;
    subiendo = true; fotosBtn.camara.disabled = true; fotosBtn.galeria.disabled = true;
    const fotos = archivos.filter((a) => !a.type.startsWith('video/'));
    const videos = archivos.filter((a) => a.type.startsWith('video/'));
    const panel = panelSubida({ icono: fotos.length ? 'camara' : 'video' });
    let orden = media.length + enCola.length;
    let guardadas = 0; let directas = 0; const errores = [];
    // Fotos que ya esperaban en el teléfono (de antes): se suben junto con estas y cuentan aparte del conteo de quedan
    const antes = guardadasAntes(await fotosPendientes(parte.id).catch(() => []));
    // 1) Fotos: achicar y guardar en el teléfono (si el navegador no deja guardar, se suben directo como antes)
    for (const [i, a] of fotos.entries()) {
      const destino = a.destino ?? etapaSubida;
      panel.estado(`Guardando foto ${i + 1} de ${fotos.length} · ${nombreDe(destino)}`, (i + 1) / Math.max(fotos.length, 1) * 0.15);
      let archivo = null;
      try {
        archivo = await comprimirFoto(a);
        await guardarFoto({ empresaId: ctx.empresa.id, parteId: parte.id, archivo, fila: { tipo: 'foto', ...destinoFila(destino), orden: orden++, nombre: a.name } });
        guardadas += 1;
      } catch (e) {
        if (!archivo) { errores.push(e.message); continue; }
        try { await subirUna(archivo, 'foto', destino, orden++, a.name); directas += 1; } catch (e2) { errores.push(esSinSenal(e2) ? 'Sin señal y el teléfono no dejó guardar la foto.' : e2.message); }
      }
    }
    // 2) Subir lo guardado (también lo que quedó de antes), con su avance
    let quedan = 0;
    if (guardadas) {
      const pintarAvance = () => { if (avance.activo && avance.total) panel.estado(`Subiendo fotos: ${Math.min(avance.hechas + 1, avance.total)} de ${avance.total}`, 0.15 + 0.85 * (avance.hechas / avance.total)); };
      const quitar = alCambiar(pintarAvance);
      const r = await sincronizar(ctx.api, ctx.empresa.id);
      quitar();
      if (r?.errores?.length) errores.push(...r.errores);
      quedan = (await fotosPendientes(parte.id)).filter((x) => !x.rechazada).length;
    }
    // 3) Videos: directo (pesan demasiado para guardarlos en el teléfono)
    let videosOk = 0;
    for (const [i, a] of videos.entries()) {
      const cuenta = videos.length > 1 ? ` · ${i + 1} de ${videos.length}` : '';
      try {
        const archivo = await prepararVideo(a, { maximo: limiteVideo(), alProgreso: (fr, t) => panel.estado(`${t}${cuenta}`, fr) });
        await subirUna(archivo, 'video', a.destino ?? etapaSubida, orden++, a.name, (n, total) => panel.estado(`Subiendo ${archivo.name} · ${megas(n)} de ${megas(total)}${cuenta}`, n / total));
        videosOk += 1;
      } catch (e) { errores.push(esSinSenal(e) ? 'Sin señal: los videos se suben con conexión.' : e.message); }
    }
    // quedan incluye las que esperaban de antes: sin restar, con fotos viejas sin señal el aviso decía "-3 fotos subidas"
    const subidas = (guardadas ? Math.max(0, guardadas + antes - quedan) : 0) + directas;
    const partes = [subidas ? `${subidas} ${subidas === 1 ? 'foto subida' : 'fotos subidas'}` : '', videosOk ? `${videosOk} ${videosOk === 1 ? 'video subido' : 'videos subidos'}` : ''].filter(Boolean);
    if (quedan) panel.fin(`${partes.length ? `${partes.join(' y ')}. ` : ''}Sin señal: ${quedan === 1 ? 'queda 1 foto guardada' : `quedan ${quedan} fotos guardadas`} en este teléfono; se suben solas al volver la señal.`, 'aviso', 9000);
    else if (errores.length) panel.fin(`${partes.length ? `${partes.join(' y ')}. ` : ''}No se pudo: ${errores[0]}`, 'error', 9000);
    else panel.fin(`Listo: ${partes.join(' y ') || 'nada que subir'}.`, 'ok', 4000);
    subiendo = false; fotosBtn.camara.disabled = false; fotosBtn.galeria.disabled = false;
    ctx.refrescar();
  };
  function guardadasAntes(lista) { return lista.filter((x) => !x.rechazada).length; }
  async function subirUna(archivo, tipo, destino, orden, nombre, alProgreso) {
    const { ruta } = await subirArchivo(ctx.api, { empresaId: ctx.empresa.id, modulo: 'reportes', archivo, tabla: 'rep_partes', registroId: parte.id, maxBytes: limiteVideo(), alProgreso });
    const { error } = await ctx.api.from('rep_media').insert({ parte_id: parte.id, empresa_id: ctx.empresa.id, ruta, tipo, ...destinoFila(destino), orden, nombre, tamano: archivo.size });
    if (error) { await eliminarArchivo(ctx.api, ruta).catch(() => {}); throw new Error(error.message); }
  }
  // Fotos guardadas sin señal que esperan subir (de este parte)
  const pendientesFotos = el('div', { class: 'aviso-bandeja rep-cola-fotos', role: 'status', hidden: true });
  const pintarPendientes = async () => {
    if (pendientesFotos.isConnected) pendientesFotos.dataset.visto = '1';
    else if (pendientesFotos.dataset.visto) { quitarOyente(); return; }   // se cambió de pantalla
    const lista = await fotosPendientes(parte.id);
    pendientesFotos.hidden = !lista.length;
    if (!lista.length) { if (pendientesFotos.dataset.habia && !subiendo) { pendientesFotos.dataset.habia = ''; ctx.refrescar(); } return; }
    pendientesFotos.dataset.habia = '1';
    const rechazadas = lista.filter((x) => x.rechazada);
    const n = lista.length - rechazadas.length;
    pendientesFotos.replaceChildren(icono('reloj', { tam: 16 }),
      el('span', {}, [
        n ? (avance.activo ? `Subiendo ${n} foto${n === 1 ? '' : 's'} guardada${n === 1 ? '' : 's'} en este teléfono…` : `${n} foto${n === 1 ? '' : 's'} guardada${n === 1 ? '' : 's'} en este teléfono, por subir (sin señal). Se suben solas al volver la señal.`) : null,
        rechazadas.length ? `${rechazadas.length} foto${rechazadas.length === 1 ? '' : 's'} no se pudo subir: ${rechazadas[0].error ?? 'la base la rechazó'}.` : null,
      ].filter(Boolean).join(' ')),
      rechazadas.length ? el('button', { type: 'button', class: 'boton', onclick: async () => {
        if (!confirm(`¿Descartar ${rechazadas.length === 1 ? 'la foto que no se pudo subir' : `las ${rechazadas.length} fotos que no se pudieron subir`}? Se borran de este equipo.`)) return;
        for (const x of rechazadas) await descartarFoto(x.id);
      } }, 'Descartar') : null,
      el('button', { type: 'button', class: 'boton', onclick: async () => {
        const r = await sincronizar(ctx.api, ctx.empresa.id, { reintentar: true });
        if (r?.errores?.length) avisar(r.errores[0], 'error'); else if (!r?.subidas) avisar('Todavía sin señal.', 'error');
      } }, 'Subir ahora'));
  };
  const quitarOyente = alCambiar(pintarPendientes);
  setTimeout(() => { pintarPendientes(); sincronizar(ctx.api, ctx.empresa.id); }, 0);
  // A dónde van las fotos (2026-12-09, Enzo: con Cámara 1 y 2 "no sabía a qué estaba subiendo las fotos"): botones
  // fijos arriba (se quedan a la vista al bajar), uno por etapa y proceso con su cantidad; tocar uno lo elige y lleva a
  // sus fotos. En la cámara se puede cambiar sin cerrarla y cada foto lleva su destino.
  const CORTO = { terreno: 'AST y permiso' };
  const nombreDe = (k) => CORTO[k] ?? opciones.find(([x]) => x === k)?.[1] ?? '';
  const destinos = opciones.filter(([k]) => k !== 'sin').map(([k]) => [k, nombreDe(k)]);
  const cuantas = (k) => media.filter((m) => valorEtapa(m, procesos) === k).length;
  const idSeccion = (k) => `rep-et-${k.replace(/[^a-z0-9-]/gi, '-')}`;
  const fotosBtn = botonesFotos({ alElegir: subir, titulo: () => `Fotos: ${nombreDe(etapaSubida)}`, textoListo: 'Subir', accept: 'image/*,video/*',
    destinos, destino: () => etapaSubida });
  const filaDestinos = el('div', { class: 'rep-destinos-fila', role: 'radiogroup', 'aria-label': 'A dónde van las fotos' });
  const textoDestino = el('strong', {});
  const pintarDestinos = () => {
    textoDestino.textContent = nombreDe(etapaSubida);
    filaDestinos.replaceChildren(...destinos.map(([k, t]) => el('button', { type: 'button', role: 'radio', class: 'rep-destino', 'aria-checked': String(k === etapaSubida),
      onclick: () => elegirDestino(k, true) }, el('span', {}, t), cuantas(k) ? el('small', {}, String(cuantas(k))) : null)));
  };
  const elegirDestino = (k, ir) => {
    etapaSubida = k; pintarDestinos();
    filaDestinos.querySelector('[aria-checked="true"]')?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
    const sec = document.getElementById(idSeccion(k));
    if (ir && sec) {
      const alto = barraDestinos.getBoundingClientRect().height + 12;
      window.scrollTo({ top: sec.getBoundingClientRect().top + window.scrollY - alto - (parseFloat(getComputedStyle(barraDestinos).top) || 0), behavior: 'smooth' });
    }
  };
  const camaraEn = (k) => { elegirDestino(k, false); fotosBtn.camara.click(); };
  const barraDestinos = el('div', { class: 'rep-destinos' },
    el('p', { class: 'rep-destinos-titulo' }, 'Las fotos van a: ', textoDestino),
    filaDestinos,
    el('div', { class: 'fotos-botones' }, fotosBtn.camara, fotosBtn.galeria));
  pintarDestinos();

  // ---- Marcar una foto (rayar, flechas, círculos, texto: core/ui/marcar.js). La marcada reemplaza a la del informe y la
  // original queda en ruta_original (Reportes 009) para volver a ella; si se marca de nuevo se dibuja sobre la marcada.
  const marcar = async (m) => {
    let archivo;
    try { archivo = await marcarFoto(urls.get(m.ruta), { titulo: 'Marcar foto', colorEmpresa: ctx.empresa.color }); } catch (e) { avisar(e.message, 'error'); return; }
    if (!archivo) return;
    try {
      const listo = await comprimirFoto(archivo);
      const { ruta } = await subirArchivo(ctx.api, { empresaId: ctx.empresa.id, modulo: 'reportes', archivo: listo, tabla: 'rep_partes', registroId: parte.id });
      const { error } = await ctx.api.from('rep_media').update({ ruta, ruta_original: m.ruta_original ?? m.ruta, tamano: listo.size }).eq('id', m.id);
      if (error) { await eliminarArchivo(ctx.api, ruta).catch(() => {}); throw new Error(error.message); }
      if (m.ruta_original) await eliminarArchivo(ctx.api, m.ruta).catch(() => {});   // la marcada anterior
      avisar('Foto marcada.');
      ctx.refrescar();
    } catch (e) { avisar(e.message, 'error'); }
  };
  const volverOriginal = async (m) => {
    const { error } = await ctx.api.from('rep_media').update({ ruta: m.ruta_original, ruta_original: null }).eq('id', m.id);
    if (error) { avisar(error.message, 'error'); return; }
    await eliminarArchivo(ctx.api, m.ruta).catch(() => {});
    avisar('Volvió la foto original.');
    ctx.refrescar();
  };
  const botonesMarcar = (m) => [
    el('button', { type: 'button', class: 'boton-icono', title: 'Marcar (rayar, flechas, texto)', 'aria-label': 'Marcar la foto', onclick: () => marcar(m) }, icono('lapiz', { tam: 15 })),
    m.ruta_original ? el('button', { type: 'button', class: 'boton-icono', title: 'Volver a la foto original', 'aria-label': 'Volver a la foto original', onclick: () => volverOriginal(m) }, icono('deshacer', { tam: 15 })) : null,
  ].filter(Boolean);

  // ---- Imágenes de las observaciones: hasta 4 (la base también lo exige), salen en el informe debajo de las observaciones
  const MAX_OBS = 4;
  const cupoObs = () => Math.max(0, MAX_OBS - fotosObs.length);
  const progresoObs = el('span', { class: 'texto-suave', 'aria-live': 'polite' });
  let subiendoObs = false;
  const subirObs = async (archivos) => {
    if (subiendoObs) return;
    const fotos = archivos.filter((a) => !a.type.startsWith('video/'));
    if (fotos.length < archivos.length) avisar('En las observaciones solo van imágenes: los videos no se subieron.', 'error');
    if (fotos.length > cupoObs()) avisar(`Las observaciones admiten hasta ${MAX_OBS} imágenes: se suben ${cupoObs()}.`, 'error');
    const lista = fotos.slice(0, cupoObs());
    if (!lista.length) return;
    subiendoObs = true; obsBtn.camara.disabled = true; obsBtn.galeria.disabled = true;
    let ok = 0; let orden = fotosObs.length;
    for (const [i, a] of lista.entries()) {
      progresoObs.textContent = `Subiendo ${i + 1} de ${lista.length}…`;
      try {
        const archivo = await comprimirFoto(a);
        const { ruta } = await subirArchivo(ctx.api, { empresaId: ctx.empresa.id, modulo: 'reportes', archivo, tabla: 'rep_partes', registroId: parte.id });
        const { error } = await ctx.api.from('rep_media').insert({
          parte_id: parte.id, empresa_id: ctx.empresa.id, ruta, tipo: 'foto', etapa: 'obs', orden: orden++, nombre: a.name, tamano: archivo.size,
        });
        if (error) { await eliminarArchivo(ctx.api, ruta).catch(() => {}); throw new Error(error.message); }
        ok += 1;
      } catch (e) { avisar(e.message, 'error'); }
    }
    if (ok) avisar(ok === 1 ? 'Se subió 1 imagen.' : `Se subieron ${ok} imágenes.`);
    ctx.refrescar();
  };
  const obsBtn = botonesFotos({ alElegir: subirObs, titulo: 'Imágenes de las observaciones', textoListo: 'Subir', accept: 'image/*', max: cupoObs, textoGaleria: 'Galería' });
  const bloqueObs = editable || fotosObs.length ? el('div', { class: 'form-fila rep-obs-fotos' },
    el('label', {}, `Imágenes de las observaciones (${fotosObs.length} de ${MAX_OBS})`),
    fotosObs.length ? el('div', { class: 'galeria' }, fotosObs.map((m) => el('div', { class: 'media-tarjeta' },
      el('a', { href: urls.get(m.ruta), target: '_blank', rel: 'noopener' }, el('img', { src: urls.get(m.ruta), alt: m.nombre ?? 'Imagen', loading: 'lazy' })),
      editable ? el('div', { class: 'media-acciones' }, ...botonesMarcar(m), el('button', {
        type: 'button', class: 'boton-icono', title: 'Quitar', 'aria-label': 'Quitar imagen',
        onclick: async () => {
          const { error } = await ctx.api.from('rep_media').delete().eq('id', m.id);
          if (error) { avisar(error.message, 'error'); return; }
          await eliminarArchivo(ctx.api, m.ruta).catch(() => {});
          if (m.ruta_original) await eliminarArchivo(ctx.api, m.ruta_original).catch(() => {});
          avisar('Imagen quitada.'); ctx.refrescar();
        },
      }, icono('basura', { tam: 15 }))) : null))) : null,
    editable && cupoObs() ? el('div', { class: 'listado-acciones fotos-botones' }, obsBtn.camara, obsBtn.galeria, progresoObs) : null,
    editable ? el('p', { class: 'texto-suave texto-chico' }, 'Salen en el informe debajo de las observaciones.') : null) : null;

  // ---- Procesos personalizados: pasos con nombre dentro de Proceso (ej.: Primera y Segunda desinsectación)
  const guardarProcesos = async (lista) => {
    const { error } = await ctx.api.from('rep_partes').update({ procesos: lista }).eq('id', parte.id);
    if (error) throw new Error(error.message);
    ctx.refrescar();
  };
  const fotosDe = (x) => media.filter((m) => m.etapa === 'proceso' && m.proceso === x.id).length;
  const formProceso = (x = null) => abrirFormulario({
    titulo: x ? 'Editar proceso' : 'Agregar proceso',
    mensaje: x ? '' : 'Un paso del trabajo con nombre propio (ej.: Primera desinsectación). Sale con su título en el informe, entre Antes y Después.',
    campos: [
      { id: 'nombre', etiqueta: 'Nombre del proceso', requerido: true, valor: x?.nombre ?? '' },
      { id: 'nota', etiqueta: 'Nota para el informe (opcional, ej.: 2 horas de espera)', valor: x?.nota ?? '' },
    ],
    textoGuardar: x ? 'Guardar' : 'Agregar',
    alGuardar: async (v) => {
      const datosP = { nombre: v.nombre.trim().slice(0, 60), nota: v.nota.trim().slice(0, 140) };
      await guardarProcesos(x ? procesos.map((y) => (y.id === x.id ? { ...y, ...datosP } : y)) : [...procesos, { id: crypto.randomUUID(), ...datosP }]);
    },
  });
  const quitarProceso = (x) => abrirFormulario({
    titulo: `Quitar ${x.nombre}`,
    mensaje: fotosDe(x) ? `Sus ${fotosDe(x)} fotos no se borran: pasan a Proceso.` : 'No tiene fotos.',
    campos: [], textoGuardar: 'Quitar',
    alGuardar: async () => {
      const { error } = await ctx.api.from('rep_media').update({ proceso: null }).eq('parte_id', parte.id).eq('proceso', x.id);
      if (error) throw new Error(error.message);
      await guardarProcesos(procesos.filter((y) => y.id !== x.id));
    },
  });
  const moverProceso = (i, dir) => { const l = [...procesos]; [l[i], l[i + dir]] = [l[i + dir], l[i]]; guardarProcesos(l).catch((e) => avisar(e.message, 'error')); };
  const bloqueProcesos = editable || procesos.length ? el('div', { class: 'galeria-etapa' },
    el('h3', {}, 'Procesos del trabajo'),
    procesos.map((x, i) => el('div', { class: 'doc-fila' },
      el('span', { class: 'doc-nombre' }, el('strong', {}, x.nombre), el('span', { class: 'texto-suave texto-chico' }, [x.nota, `${fotosDe(x)} ${fotosDe(x) === 1 ? 'foto' : 'fotos'}`].filter(Boolean).join(' · '))),
      editable ? el('div', { class: 'media-acciones' },
        el('button', { type: 'button', class: 'boton-icono', title: 'Subir', 'aria-label': `Subir ${x.nombre}`, disabled: i === 0, onclick: () => moverProceso(i, -1) }, icono('volver', { tam: 15 })),
        el('button', { type: 'button', class: 'boton-icono', title: 'Bajar', 'aria-label': `Bajar ${x.nombre}`, disabled: i === procesos.length - 1, onclick: () => moverProceso(i, 1) }, icono('derecha', { tam: 15 })),
        el('button', { type: 'button', class: 'boton-icono', title: 'Editar', 'aria-label': `Editar ${x.nombre}`, onclick: () => formProceso(x) }, icono('editar', { tam: 15 })),
        el('button', { type: 'button', class: 'boton-icono', title: 'Quitar', 'aria-label': `Quitar ${x.nombre}`, onclick: () => quitarProceso(x) }, icono('basura', { tam: 15 }))) : null)),
    editable ? boton('Agregar proceso', { icono: 'mas', onclick: () => formProceso() }) : null) : null;

  // ---- Galería por etapa
  const mover = async (m, lista, dir) => {
    const i = lista.indexOf(m); const otro = lista[i + dir];
    if (!otro) return;
    const [a, b] = [m.orden, otro.orden === m.orden ? m.orden + dir : otro.orden];
    const r1 = await ctx.api.from('rep_media').update({ orden: b }).eq('id', m.id);
    const r2 = await ctx.api.from('rep_media').update({ orden: a }).eq('id', otro.id);
    if (r1.error || r2.error) avisar((r1.error ?? r2.error).message, 'error');
    ctx.refrescar();
  };
  // Secciones dentro del parte (ej.: Cámara 1 / Cámara 2): las que ya tienen las fotos, en orden de aparición
  const secciones = [...new Set(media.map((m) => m.seccion).filter(Boolean))];
  const ponerSeccion = async (m, valor) => {
    const { error } = await ctx.api.from('rep_media').update({ seccion: valor || null }).eq('id', m.id);
    if (error) avisar(error.message, 'error');
    ctx.refrescar();
  };
  const tarjeta = (m, lista) => {
    const url = urls.get(m.ruta);
    if (!url) return el('div', { class: 'media-tarjeta' }, el('div', { class: 'media-video' }, icono(m.tipo === 'video' ? 'video' : 'camara', { tam: 28 }), el('span', { class: 'texto-chico' }, 'Se ve con señal')));
    const selector = el('select', { class: 'campo', disabled: !editable, 'aria-label': 'Etapa' }, opciones.map(([k, t]) => el('option', { value: k, selected: valorEtapa(m, procesos) === k }, t)));
    selector.addEventListener('change', async () => { const { error } = await ctx.api.from('rep_media').update(desdeValorEtapa(selector.value)).eq('id', m.id); if (error) avisar(error.message, 'error'); ctx.refrescar(); });
    const selFaena = varias ? el('select', { class: 'campo', disabled: !editable, 'aria-label': 'Faena' },
      el('option', { value: '' }, 'Sin faena'), distintas.map((f) => el('option', { value: f.faena_id, selected: m.faena_id === f.faena_id }, f.ope_faenas?.titulo ?? 'Faena'))) : null;
    selFaena?.addEventListener('change', async () => { const { error } = await ctx.api.from('rep_media').update({ faena_id: selFaena.value || null }).eq('id', m.id); if (error) avisar(error.message, 'error'); ctx.refrescar(); });
    const selSeccion = editable || m.seccion ? el('select', { class: 'campo', disabled: !editable, 'aria-label': 'Sección', title: 'Sección del informe (ej.: Cámara 1 / Cámara 2)' },
      el('option', { value: '' }, 'Sin sección'), secciones.map((x) => el('option', { value: x, selected: m.seccion === x }, x)), el('option', { value: '__nueva' }, 'Nueva sección…')) : null;
    selSeccion?.addEventListener('change', () => {
      if (selSeccion.value !== '__nueva') { ponerSeccion(m, selSeccion.value); return; }
      selSeccion.value = m.seccion ?? '';
      abrirFormulario({ titulo: 'Nueva sección', mensaje: 'Para separar en el informe dos trabajos de una misma faena (ej.: Cámara 1 y Cámara 2).',
        campos: [{ id: 'nombre', etiqueta: 'Nombre de la sección', requerido: true }], textoGuardar: 'Crear',
        alGuardar: async (v) => ponerSeccion(m, v.nombre.trim().slice(0, 60)) });
    });
    return el('div', { class: 'media-tarjeta' },
      m.tipo === 'video'
        ? el('a', { class: 'media-video', href: url, target: '_blank', rel: 'noopener' }, icono('video', { tam: 32 }), el('span', { class: 'texto-chico' }, 'Video'))
        : el('a', { href: url, target: '_blank', rel: 'noopener' }, el('img', { src: url, alt: m.nombre ?? 'Foto', loading: 'lazy' })),
      selector, selFaena, selSeccion,
      editable ? el('div', { class: 'media-acciones' },
        el('button', { type: 'button', class: 'boton-icono', title: 'Mover antes', 'aria-label': 'Mover antes', onclick: () => mover(m, lista, -1) }, icono('volver', { tam: 15 })),
        ...(m.tipo === 'foto' ? botonesMarcar(m) : []),
        el('button', { type: 'button', class: 'boton-icono', title: 'Mover después', 'aria-label': 'Mover después', onclick: () => mover(m, lista, 1) }, icono('derecha', { tam: 15 })),
        el('button', {
          type: 'button', class: 'boton-icono', title: 'Eliminar', 'aria-label': 'Eliminar archivo',
          onclick: async () => {
            const { error } = await ctx.api.from('rep_media').delete().eq('id', m.id);
            if (error) { avisar(error.message, 'error'); return; }
            await eliminarArchivo(ctx.api, m.ruta).catch(() => {});
            if (m.ruta_original) await eliminarArchivo(ctx.api, m.ruta_original).catch(() => {});
            avisar('Eliminado.'); ctx.refrescar();
          },
        }, icono('basura', { tam: 15 }))) : null);
  };
  // Antes, cada proceso y Después se ven aunque estén vacíos (con su botón de cámara); lo demás solo si tiene fotos
  const siempre = (k) => puedeFotos && (k === 'antes' || k === 'despues' || k.startsWith('proceso:') || (k === 'proceso' && !procesos.length));
  const galeria = opciones.map(([k, t]) => {
    const lista = media.filter((m) => valorEtapa(m, procesos) === k);
    const cola = enCola.filter((x) => valorEtapa(x.fila, procesos) === k);
    if (!lista.length && !cola.length && !siempre(k)) return null;
    const nota = k.startsWith('proceso:') ? procesos.find((x) => `proceso:${x.id}` === k)?.nota : '';
    return el('div', { class: 'galeria-etapa', id: idSeccion(k) },
      el('div', { class: 'rep-seccion-cab' }, el('h3', {}, `${k.startsWith('proceso:') ? 'Proceso: ' : ''}${t} (${lista.length + cola.length})`),
        puedeFotos ? el('button', { type: 'button', class: 'boton boton-chico', title: `Sacar fotos para ${t}`, onclick: () => camaraEn(k) }, icono('camara', { tam: 16 }), 'Fotos aquí') : null),
      nota ? el('p', { class: 'texto-suave texto-chico' }, nota) : null,
      lista.length || cola.length ? el('div', { class: 'galeria' }, lista.map((m) => tarjeta(m, lista)), cola.map((x) => el('div', { class: 'media-tarjeta rep-por-subir' },
        el('img', { src: URL.createObjectURL(x.blob), alt: 'Foto por subir' }), el('span', { class: 'chip chip-prox' }, icono('reloj', { tam: 13 }), 'Por subir'))))
        : el('p', { class: 'texto-suave texto-chico' }, 'Sin fotos todavía.'));
  }).filter(Boolean);
  const sinOrdenar = media.filter((m) => m.etapa === 'sin').length;

  // ---- Acciones del informe
  const acciones = [];
  acciones.push(boton('Vista previa', { icono: 'ojo', onclick: (ev) => previa(ctx, datos, ev.currentTarget) }));
  if (!confirmado && ctx.puede('reportes', 'editar')) acciones.push(boton('Confirmar informe', { icono: 'check', tipo: 'primario', onclick: () => confirmar(ctx, datos) }));
  if (confirmado && parte.pdf_ruta) acciones.push(boton('Descargar PDF', { icono: 'descargar', onclick: async () => { try { window.open(await urlFirmada(ctx.api, parte.pdf_ruta, 300), '_blank', 'noopener'); } catch (e) { avisar(e.message, 'error'); } } }));
  if (confirmado && ctx.puede('reportes', 'editar')) acciones.push(boton('Reabrir', { icono: 'editar', onclick: () => reabrir(ctx, parte) }));

  return el('section', { class: 'listado rep-parte' },
    volver,
    el('header', { class: 'listado-cabecera' },
      el('div', {},
        el('h1', {}, nombreTercero(parte.terceros)),
        el('p', { class: 'texto-suave' }, [parte.ope_sitios?.nombre ?? parte.lugar, fechaLarga(parte.fecha)].filter(Boolean).join(' · '))),
      el('div', { class: 'listado-acciones' }, el('span', { class: `chip ${confirmado ? 'chip-ok' : 'chip-prox'}` }, confirmado ? `Confirmado ${new Date(parte.confirmado_at).toLocaleDateString('es-CL')}` : 'Borrador'), acciones)),
    sinRed ? el('p', { class: 'aviso-bandeja' }, icono('alerta', { tam: 16 }), 'Sin señal: ves el parte como estaba la última vez que lo abriste en este teléfono. Las fotos que saques quedan guardadas aquí y se suben solas al volver la señal; los datos del informe se editan con señal.') : null,
    confirmado ? el('p', { class: 'aviso-bandeja' }, icono('alerta', { tam: 16 }), 'Informe confirmado: el parte está bloqueado. Para cambiarlo, reábrelo y vuelve a confirmar.') : null,
    el('div', { class: 'plan-editor' },
      el('div', { class: 'ficha doc-grupo' },
        el('h2', {}, 'Faenas incluidas'),
        faenas.length ? faenas.map((f) => el('p', {}, `${nombreDia(f.fecha)} ${fechaCorta(f.fecha)} — ${f.ope_faenas?.titulo ?? ''}`)) : el('p', { class: 'texto-suave' }, 'Sin faenas (parte suelto).')),
      el('div', { class: 'ficha doc-grupo' },
        el('h2', {}, 'Datos del informe'),
        el('h3', { class: 'ind-sub' }, 'Empresa mandante'),
        el('p', { class: 'texto-suave texto-chico' }, 'Vacío = los datos del cliente (Clientes y proveedores). Lo que escribas aquí va en este informe y se sugiere en los próximos partes del mismo cliente.'),
        campo('mandante_razon', 'Empresa (razón social)', parte.mandante_razon, false, parte.terceros?.razon_social || nombreTercero(parte.terceros)),
        campo('mandante_rut', 'RUT', parte.mandante_rut, false, parte.terceros?.rut ?? ''),
        campo('mandante_direccion', 'Dirección', parte.mandante_direccion, false, parte.ope_sitios?.direccion || parte.terceros?.direccion || parte.lugar || ''),
        el('h3', { class: 'ind-sub' }, 'Detalle del trabajo'),
        campo('solicitado_por', 'Solicitado por', parte.solicitado_por),
        campo('responsable', 'Responsable de la faena', parte.responsable),
        campo('lugar', 'Lugar', parte.lugar),
        campo('fecha_texto', 'Fecha de la faena (texto en el informe)', parte.fecha_texto, false, [...new Set(faenas.map((f) => f.fecha))].sort().map(fechaLarga).join(', ') || fechaLarga(parte.fecha)),
        campo('trabajo', 'Trabajo realizado (una línea por trabajo; se suman los títulos de las faenas)', parte.trabajo, true),
        campo('observaciones', 'Observaciones', parte.observaciones, true),
        bloqueObs)),
    el('div', { class: 'ficha doc-grupo rep-fotos' },
      el('div', { class: 'listado-cabecera' },
        el('h2', {}, `Fotos y videos (${media.length})`),
        pendientesFotos),
      puedeFotos ? barraDestinos : null,
      sinOrdenar ? el('p', { class: 'aviso-bandeja' }, icono('alerta', { tam: 16 }), `${sinOrdenar} sin ordenar: asígnales una etapa (Antes, Proceso, Después o Registro documental); las sin ordenar no van al informe.`) : null,
      bloqueProcesos,
      galeria.length ? galeria : el('p', { class: 'texto-suave' }, 'Aún no hay fotos.'),
      puedeFotos ? el('p', { class: 'texto-suave texto-chico' }, 'Elige arriba a dónde van y toca Cámara: sacas todas las fotos seguidas (en la cámara también puedes cambiar a dónde van) y se suben juntas al tocar Subir. Cada foto se guarda primero en el teléfono: sin señal no se pierde y se sube sola al volver la señal.') : null,
      el('p', { class: 'texto-suave texto-chico' }, 'Las fotos se achican antes de subir (lado mayor 1.600 px). Los videos (hasta 200 MB; si pesan más se achican antes de subir) se guardan pero no van al PDF. La AST y el permiso de trabajo (etapa propia) quedan de respaldo en el parte y tampoco van al informe.')),
  );
}

async function previa(ctx, datos, b) {
  b.disabled = true;
  try {
    const { generarInforme } = await import('../informe.js?v=611b4517');
    const doc = await generarInforme(ctx, datos);
    window.open(doc.output('bloburl'), '_blank', 'noopener');
  } catch (e) { avisar(`No se pudo generar: ${e.message}`, 'error'); } finally { b.disabled = false; }
}

function confirmar(ctx, datos) {
  const fotos = datos.media.filter((m) => m.tipo === 'foto' && !['sin', 'terreno'].includes(m.etapa)).length;
  abrirFormulario({
    titulo: 'Confirmar informe',
    mensaje: `Se genera el PDF con ${fotos} ${fotos === 1 ? 'foto' : 'fotos'}, se guarda y el parte queda bloqueado. Puedes reabrirlo después si hay que corregir.`,
    campos: [],
    textoGuardar: 'Confirmar',
    alGuardar: async () => {
      const { generarInforme } = await import('../informe.js?v=611b4517');
      const doc = await generarInforme(ctx, datos);
      const archivo = new File([doc.output('blob')], `informe-${datos.parte.fecha}.pdf`, { type: 'application/pdf' });
      const { ruta } = await subirArchivo(ctx.api, { empresaId: ctx.empresa.id, modulo: 'reportes', archivo, tabla: 'rep_partes', registroId: datos.parte.id });
      const anterior = datos.parte.pdf_ruta;
      const { error } = await ctx.api.from('rep_partes').update({ estado: 'confirmado', pdf_ruta: ruta, confirmado_at: new Date().toISOString(), confirmado_por: ctx.usuario.id }).eq('id', datos.parte.id);
      if (error) { await eliminarArchivo(ctx.api, ruta).catch(() => {}); throw new Error(error.message); }
      if (anterior) await eliminarArchivo(ctx.api, anterior).catch(() => {});
      avisar('Informe confirmado y guardado.');
      ctx.refrescar();
    },
  });
}

function reabrir(ctx, parte) {
  abrirFormulario({
    titulo: 'Reabrir parte',
    mensaje: 'El parte vuelve a borrador para corregirlo. El PDF actual se reemplaza cuando confirmes de nuevo.',
    campos: [],
    textoGuardar: 'Reabrir',
    alGuardar: async () => {
      const { error } = await ctx.api.from('rep_partes').update({ estado: 'borrador' }).eq('id', parte.id);
      if (error) throw new Error(error.message);
      avisar('Parte reabierto.');
      ctx.refrescar();
    },
  });
}
