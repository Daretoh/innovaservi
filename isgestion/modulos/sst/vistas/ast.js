// Documentos de terreno (2026-12-29, pedido de Enzo: junta "En terreno" y "AST y permisos", que con las charlas quedó chica). Lo que la
// cuadrilla necesita, por faena. Cuatro partes, con pestañas (?ver=):
//   · Faenas: la semana; cada faena-día con su charla, su AST y permiso (rellenar, imprimir, adjuntar el firmado) y su carga.
//   · Charlas: las dadas y quién falta por firmar (modulos/terreno/charlas.js).
//   · Formatos: los del cliente (PDF, SST 009) y los nuestros, para ir directo a rellenar (sugerencia de Jocelyn, 18-dic).
//   · Carpetas: lo listo, una carpeta por cliente con formato propio y "Nuestros formatos" para el resto.
// La misma pantalla abre Faenas → Documentos de terreno (módulo terreno, capataces). Rellenar sigue en vistas/formatos.js (?id=).
import { el } from '../../../core/ui/dom.js?v=9ecfa1ed';
import { icono } from '../../../core/ui/iconos.js?v=9ecfa1ed';
import { boton } from '../../../core/ui/tabla.js?v=9ecfa1ed';
import { avisar } from '../../../core/ui/aviso.js?v=9ecfa1ed';
import { abrirFormulario } from '../../../core/ui/modal.js?v=9ecfa1ed';
import { subirArchivo, urlFirmada, eliminarArchivo } from '../../../core/adjuntos.js?v=9ecfa1ed';
import { hoyISO, lunesDe, sumarDias, fechaLarga, hhmm } from '../../../core/ui/formato.js?v=9ecfa1ed';
import { plegable } from '../../../core/ui/plegable.js?v=9ecfa1ed';
import { navSemana, cabeceraDia } from '../../../core/ui/semana.js?v=9ecfa1ed';
import { cargarDocsTerreno, bloqueDocsTerreno, estadoCarpeta, chipsCarpeta, formatosParaImprimir, bloqueFormatosImprimir } from '../../ope/terreno-docs.js?v=9ecfa1ed';
import { rutaFormatos, puedeRellenar, clientesTerreno } from '../../terreno/datos.js?v=9ecfa1ed';
import { charlasDadas, bloqueCharlas, botonCharla, filaDada } from '../../terreno/charlas.js?v=9ecfa1ed';
import { cargarCarga } from '../carga.js?v=9ecfa1ed';
import { detectarCampos } from '../formatos.js?v=9ecfa1ed';
import { TIPOS_FORMATO, abrirLlenado, elegirFaena } from './formatos.js?v=9ecfa1ed';

const estado = { lunes: null };
const PARTES = [['faenas', 'Faenas'], ['charlas', 'Charlas'], ['formatos', 'Formatos'], ['carpetas', 'Carpetas']];
const nombreTipo = { ast: 'AST', permiso: 'Permiso de trabajo', otro: 'Formato' };
const DIAS_CARPETA = 90;

export default async function vista(ctx) {
  if (!document.getElementById('sst-formatos-css')) document.head.append(el('link', { id: 'sst-formatos-css', rel: 'stylesheet', href: new URL('../formatos.css?v=9ecfa1ed', import.meta.url).href }));
  const conFaenas = ctx.puede('ope', 'ver');
  const lunes = estado.lunes ?? lunesDe(hoyISO());
  const domingo = sumarDias(lunes, 6);
  const desde = sumarDias(hoyISO(), -DIAS_CARPETA);
  const [fs, cli, nuestros, llenados, firmados, semana, charlas] = await Promise.all([
    ctx.api.from('sst_formatos').select('id, nombre, tipo, tercero_id, campos, activo, created_at').eq('empresa_id', ctx.empresa.id).is('deleted_at', null).order('nombre'),
    clientesTerreno(ctx).then((c) => (c ? { data: c } : ctx.api.from('terceros').select('id, razon_social, nombre_fantasia').eq('empresa_id', ctx.empresa.id).is('deleted_at', null).contains('tipo', ['cliente']).order('razon_social'))),
    formatosParaImprimir(ctx),
    ctx.api.from('sst_formato_llenados').select('id, formato_id, faena_id, mas_faenas, fecha, titulo, archivo, created_at, ope_faenas(titulo, tercero_id)').eq('empresa_id', ctx.empresa.id).is('deleted_at', null).gte('fecha', desde).order('fecha', { ascending: false }).order('created_at', { ascending: false }).limit(300),
    conFaenas ? ctx.api.from('ope_terreno_docs').select('id, faena_id, fecha, tipo, nombre, archivo, created_at, ope_faenas(titulo, tercero_id)').eq('empresa_id', ctx.empresa.id).is('deleted_at', null).in('tipo', ['ast', 'permiso']).gte('fecha', desde).order('fecha', { ascending: false }).limit(300) : { data: [] },
    conFaenas ? cargarSemanaCarpeta(ctx, lunes, domingo) : null,
    charlasDadas(ctx),
  ]);
  if (fs.error) throw fs.error;
  const formatos = fs.data;
  const clientes = cli.data ?? [];
  const nomCli = (id) => { const c = clientes.find((x) => x.id === id); return c ? c.nombre_fantasia || c.razon_social : 'Cliente'; };

  const partes = PARTES.filter(([k]) => k !== 'faenas' || semana);
  const ver = partes.some(([k]) => k === ctx.params.ver) ? ctx.params.ver : partes[0][0];
  const ruta = (v) => ctx.ruta(ctx.hayVista?.('sst.formatos') || !ctx.hayVista?.('terreno.faenas') ? 'sst.formatos' : 'terreno.faenas', { ver: v });
  const porFirmar = charlas.filter((c) => c.estado !== 'firmado').length;
  const titulo = el('header', { class: 'listado-cabecera' },
    el('div', {}, el('h1', {}, 'Documentos de terreno'),
      el('p', { class: 'texto-suave' }, 'La semana completa: charlas, AST, permisos y carga de cada faena. Lo del día se hace en la Bitácora.')),
    el('div', { class: 'listado-acciones' },
      ver === 'formatos' && ctx.puede('sst', 'crear') ? boton('Subir formato del cliente', { icono: 'mas', onclick: () => subirFormato(ctx, clientes) }) : null,
      botonCharla(ctx, null, charlas)));
  const barra = el('div', { class: 'segmento ast-partes', role: 'group', 'aria-label': 'Partes de Documentos de terreno' }, partes.map(([k, t]) =>
    el('button', { type: 'button', 'aria-pressed': String(k === ver), onclick: () => { location.hash = ruta(k); } }, k === 'charlas' && porFirmar ? `${t} (${porFirmar})` : t)));

  return el('section', { class: 'listado' }, titulo, barra,
    ver === 'charlas' ? bloqueCharlas(ctx, charlas)
      : ver === 'formatos' ? bloqueFormatos(ctx, { formatos, nuestros, nomCli })
        : ver === 'carpetas' ? bloqueCarpetas(ctx, { formatos, llenados: llenados.data ?? [], firmados: firmados.data ?? [], nomCli })
          : bloqueSemana(ctx, semana, { formatos, nuestros, lunes, charlas }));
}

// ---------- La semana: lo que pide cada faena ----------
async function cargarSemanaCarpeta(ctx, lunes, domingo) {
  const ayudas = await import('../../ope/datos.js?v=9ecfa1ed');
  const [base, semana, docs, llen] = await Promise.all([
    ayudas.cargarBase(ctx), ayudas.cargarSemana(ctx, lunes, domingo), cargarDocsTerreno(ctx, lunes, domingo),
    ctx.api.from('sst_formato_llenados').select('id, formato_id, faena_id, mas_faenas, fecha, archivo').eq('empresa_id', ctx.empresa.id).is('deleted_at', null).gte('fecha', lunes).lte('fecha', domingo),
  ]);
  return { base, semana, docs, llen: llen.data ?? [], ayudas, carga: await cargarCarga(ctx, semana) };
}

function bloqueSemana(ctx, { base, semana, docs, llen, ayudas, carga }, { formatos, nuestros, lunes, charlas }) {
  const { faenasDelDia, etiquetaFaena, carpetaTerreno, dotacionDe, dotTotal, horarioDe } = ayudas;
  const activos = formatos.filter((x) => x.activo);
  const formatosDe = (f) => activos.filter((x) => !x.tercero_id || x.tercero_id === f.tercero_id);
  const rellenado = (fm, f, d) => llen.find((x) => x.formato_id === fm.id && (x.faena_id === f.id || x.mas_faenas?.includes(f.id)) && x.fecha === d);
  const hoy = hoyISO();
  const dias = Array.from({ length: 7 }, (_, i) => sumarDias(lunes, i));
  const bloques = dias.map((d) => {
    const fs = faenasDelDia(semana.faenas, d);
    if (!fs.length) return null;
    return el('div', { class: `ter-dia ficha${d === hoy ? ' ter-dia-hoy' : ''}` },
      cabeceraDia(d, el('span', { class: 'texto-suave texto-chico' }, `${fs.length} faena${fs.length === 1 ? '' : 's'}`)),
      fs.map((f) => {
        const p = semana.planDe(f, d);
        const c = carpetaTerreno(f, base);
        const h = horarioDe(f, p);
        const gente = p?.ope_plan_personas?.length ?? dotTotal(dotacionDe(f, p));
        const lista = docs.get(`${f.id}|${d}`) ?? [];
        const est = estadoCarpeta(c, lista);
        const k = carga(f, p);
        const suyas = charlas.filter((x) => x.faena_id === f.id && x.fecha === d);
        const firmaron = suyas.reduce((n, x) => n + x.personas.filter((y) => y.firma === 'firmada').length, 0);
        const enCharla = suyas.reduce((n, x) => n + x.personas.length, 0);
        return plegable({
          clave: `ast|${f.id}|${d}`,
          titulo: [f.titulo, etiquetaFaena(f, base).texto].filter(Boolean).join(' · '),
          meta: [h.ini ? `${hhmm(h.ini)}${h.fin ? `–${hhmm(h.fin)}` : ''}` : null, gente ? `${gente} persona${gente === 1 ? '' : 's'}` : null,
            k.items ? `${k.items} de carga` : null, lista.length ? `${lista.length} adjunto${lista.length === 1 ? '' : 's'}` : null].filter(Boolean).join(' · '),
          ico: 'documento',
          chips: [suyas.length ? el('span', { class: `chip ${firmaron === enCharla ? 'chip-ok' : 'chip-prox'}` }, icono(firmaron === enCharla ? 'check' : 'megafono', { tam: 12 }), `Charla ${firmaron}/${enCharla}`) : null,
            ...chipsCarpeta(est), c.informe ? el('span', { class: 'chip chip-na' }, icono('camara', { tam: 12 }), 'Reporte') : null],
          cuerpo: [
            el('div', { class: 'listado-cabecera' }, el('h3', {}, 'Charla'),
              ctx.puede('ope', 'ver') ? el('a', { class: 'boton boton-secundario boton-chico', href: ctx.ruta('ope.plan', { f: f.id, d }) }, 'Ver faena', icono('derecha', { tam: 14 })) : null),
            suyas.map((x) => filaDada(ctx, x)),
            suyas.length ? null : el('p', { class: 'texto-suave texto-chico' }, d > hoy ? 'Se registra el día de la faena.' : 'Aún sin charla registrada.'),
            d <= hoy ? botonCharla(ctx, { faenaId: f.id, fecha: d }, charlas, suyas.length ? 'Dar otra charla' : 'Dar la charla', 'secundario') : null,
            el('h3', {}, 'AST y permiso'),
            est.length ? null : el('p', { class: 'texto-suave texto-chico' }, 'No pide AST ni permiso de trabajo (se marca en el Calendario o en la faena).'),
            formatosDe(f).length ? el('div', { class: 'ter-formatos' },
              el('span', { class: 'texto-chico texto-suave' }, 'Formatos del cliente:'),
              formatosDe(f).map((fm) => {
                const ya = rellenado(fm, f, d);
                return ya
                  ? el('a', { class: 'boton boton-secundario boton-chico', href: rutaFormatos(ctx, { id: fm.id, l: ya.id }) }, icono(ya.archivo ? 'check' : 'editar', { tam: 14 }), `${fm.nombre}${ya.archivo ? ' (listo)' : ' (borrador)'}`)
                  : puedeRellenar(ctx) ? boton(`Rellenar ${fm.nombre}`, { icono: 'editar', onclick: () => abrirLlenado(ctx, fm, { faenaId: f.id, fecha: d }).catch((e) => avisar(e.message, 'error')) }) : null;
              })) : null,
            bloqueFormatosImprimir(ctx, nuestros, etiquetaFaena(f, base).texto, { faenaId: f.id, fecha: d, terceroId: f.tercero_id }),
            bloqueDocsTerreno(ctx, { f, fecha: d, docs: lista, alCambiar: () => ctx.refrescar() }),
            el('h3', {}, 'Carga'),
            k.bloque(),
          ],
        });
      }));
  }).filter(Boolean);
  // Solo hasta hoy: una faena futura todavía no tiene su AST firmada
  const pendientes = dias.filter((d) => d <= hoy).flatMap((d) => faenasDelDia(semana.faenas, d).flatMap((f) => estadoCarpeta(carpetaTerreno(f, base), docs.get(`${f.id}|${d}`) ?? []).filter((x) => !x.ok)));
  const mover = (n) => { estado.lunes = sumarDias(lunes, n); ctx.refrescar(); };
  return el('div', { class: 'ast-seccion' },
    navSemana({ lunes, alMover: (n) => mover(n * 7), alHoy: () => { estado.lunes = null; ctx.refrescar(); } }),
    pendientes.length ? el('p', { class: 'aviso-bandeja' }, icono('alerta', { tam: 16 }), `Falta adjuntar ${pendientes.length}: ${['AST', 'Permiso de trabajo'].map((t) => { const n = pendientes.filter((x) => x.texto === t).length; return n ? `${n} ${t}` : null; }).filter(Boolean).join(' y ')}.`) : null,
    bloques.length ? bloques : el('p', { class: 'texto-suave' }, 'No hay faenas esta semana.'));
}

// ---------- Formatos para rellenar ----------
function bloqueFormatos(ctx, { formatos, nuestros, nomCli }) {
  const porCliente = new Map();
  for (const f of formatos.filter((x) => x.activo || ctx.puede('sst', 'editar'))) { const k = f.tercero_id ?? ''; if (!porCliente.has(k)) porCliente.set(k, []); porCliente.get(k).push(f); }
  const filaCliente = (f) => el('div', { class: 'doc-fila' },
    el('div', { class: 'doc-nombre' }, el('strong', {}, f.nombre), el('span', { class: 'texto-suave texto-chico' }, `${nombreTipo[f.tipo]} · ${(f.campos ?? []).length} campos${f.activo ? '' : ' · inactivo'}`)),
    el('div', { class: 'doc-acciones' },
      puedeRellenar(ctx) ? boton('Rellenar', { icono: 'editar', tipo: 'primario', onclick: () => elegirFaena(ctx, f).catch((e) => avisar(e.message, 'error')) }) : null,
      ctx.puede('sst', 'editar') ? boton('Ajustar campos', { icono: 'ajustes', onclick: () => { location.hash = rutaFormatos(ctx, { id: f.id, modo: 'ajustar' }); } }) : null));
  const ver = async (ruta) => {
    const v = window.open('', '_blank');
    try { const u = await urlFirmada(ctx.api, ruta, 300); if (v) v.location = u; else window.open(u, '_blank', 'noopener'); }
    catch (e) { v?.close(); avisar(e.message, 'error'); }
  };
  const filaNuestra = (d) => el('div', { class: 'doc-fila' },
    el('div', { class: 'doc-nombre' }, el('strong', {}, [d.codigo, d.titulo].filter(Boolean).join(' · ')), el('span', { class: 'texto-suave texto-chico' }, d.sst_doc_categorias?.nombre ?? '')),
    el('div', { class: 'doc-acciones' },
      d.vigente?.contenido?.secciones?.length ? boton('Rellenar con una faena', { icono: 'editar', tipo: 'primario', onclick: () => elegirFaena(ctx, { nombre: d.titulo, tercero_id: null }, async (faenaId, fecha) => {
        if (!faenaId) { if (d.vigente?.archivo) await ver(d.vigente.archivo); return; }
        const { imprimirConFaena } = await import('../formatos-propios.js?v=9ecfa1ed');
        await imprimirConFaena(ctx, d, { faenaId, fecha });
      }).catch((e) => avisar(e.message, 'error')) }) : null,
      d.vigente?.archivo ? boton('En blanco', { icono: 'descargar', onclick: () => ver(d.vigente.archivo) }) : null,
      ctx.puede('sst', 'ver') ? el('a', { class: 'boton boton-chico', href: ctx.ruta('sst.editar', { id: d.id }) }, icono('editar', { tam: 14 }), 'Editar') : null));
  return el('div', { class: 'ast-seccion' },
    el('p', { class: 'texto-suave texto-chico' }, 'Los del cliente se rellenan sobre su PDF y se imprimen tal cual. Los nuestros se imprimen con la fecha, el trabajo, el supervisor y (si quieres) los trabajadores de la faena. Las firmas se hacen en terreno.'),
    [...porCliente.entries()].map(([k, lista]) => el('div', { class: 'ficha doc-grupo' }, el('h2', {}, k ? nomCli(k) : 'Formatos del cliente (todos los clientes)'), lista.map(filaCliente))),
    nuestros.length ? el('div', { class: 'ficha doc-grupo' }, el('h2', {}, 'Nuestros formatos'), nuestros.map(filaNuestra)) : null,
    !formatos.length && !nuestros.length ? el('p', { class: 'texto-suave' }, 'Aún no hay formatos. Sube la AST o el permiso del cliente en PDF, o crea los nuestros en Documentos preventivos (carpeta "Formatos de terreno").') : null);
}

// ---------- Carpetas: lo listo, por cliente ----------
function bloqueCarpetas(ctx, { formatos, llenados, firmados, nomCli }) {
  const conCarpeta = new Set(formatos.map((f) => f.tercero_id).filter(Boolean));
  const carpetaDe = (terceroId) => (terceroId && conCarpeta.has(terceroId) ? terceroId : '');
  const carpetas = new Map([...conCarpeta].map((id) => [id, []]));
  carpetas.set('', []);
  const formato = (id) => formatos.find((f) => f.id === id);
  for (const x of llenados) {
    const fm = formato(x.formato_id);
    carpetas.get(carpetaDe(fm?.tercero_id ?? x.ope_faenas?.tercero_id))?.push({ fecha: x.fecha, creado: x.created_at, llenado: x, fm });
  }
  for (const x of firmados) carpetas.get(carpetaDe(x.ope_faenas?.tercero_id))?.push({ fecha: x.fecha, creado: x.created_at, firmado: x });
  const ver = async (ruta) => {
    const v = window.open('', '_blank');
    try { const u = await urlFirmada(ctx.api, ruta, 300); if (v) v.location = u; else window.open(u, '_blank', 'noopener'); }
    catch (e) { v?.close(); avisar(e.message, 'error'); }
  };
  const fila = (it) => {
    if (it.llenado) {
      const x = it.llenado;
      return el('a', { class: 'doc-fila', href: rutaFormatos(ctx, { id: x.formato_id, l: x.id }) },
        el('div', { class: 'doc-nombre' }, el('strong', {}, `${it.fm?.nombre ?? 'Formato'}${x.ope_faenas?.titulo ? ` · ${x.ope_faenas.titulo}` : x.titulo ? ` · ${x.titulo}` : ''}`),
          el('span', { class: 'texto-suave texto-chico' }, `${fechaLarga(x.fecha)} · rellenado en ISgestión`)),
        el('span', { class: `chip ${x.archivo ? 'chip-ok' : 'chip-prox'}` }, x.archivo ? 'PDF listo' : 'Borrador'));
    }
    const x = it.firmado;
    return el('div', { class: 'doc-fila' },
      el('div', { class: 'doc-nombre' }, el('strong', {}, `${nombreTipo[x.tipo] ?? 'Documento'} firmado${x.ope_faenas?.titulo ? ` · ${x.ope_faenas.titulo}` : ''}`),
        el('span', { class: 'texto-suave texto-chico' }, `${fechaLarga(x.fecha)} · ${x.nombre}`)),
      el('div', { class: 'doc-acciones' }, boton('Ver', { icono: 'ojo', onclick: () => ver(x.archivo) })));
  };
  const orden = [...carpetas.keys()].filter(Boolean).sort((a, b) => nomCli(a).localeCompare(nomCli(b))).concat(['']);
  return el('div', { class: 'ast-seccion' },
    el('p', { class: 'texto-suave texto-chico' }, `Lo rellenado y lo firmado de los últimos ${DIAS_CARPETA} días: una carpeta por cliente con formato propio y "Nuestros formatos" para el resto.`),
    orden.map((k) => {
      const items = carpetas.get(k).sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)) || String(b.creado).localeCompare(String(a.creado)));
      return plegable({
        clave: `ast-carpeta|${k}`,
        titulo: k ? nomCli(k) : 'Nuestros formatos',
        meta: items.length ? `${items.length} documento${items.length === 1 ? '' : 's'}` : 'vacía',
        ico: 'carpeta',
        cuerpo: items.length ? items.map(fila) : el('p', { class: 'texto-suave texto-chico' }, 'Todavía no hay nada aquí.'),
      });
    }));
}

// ---------- Subir un formato del cliente ----------
function subirFormato(ctx, clientes) {
  return abrirFormulario({
    titulo: 'Subir formato del cliente',
    mensaje: 'El PDF tal como lo entrega el cliente (en blanco). ISgestión busca solo las casillas y espacios para rellenar; después puedes ajustarlos.',
    campos: [
      { id: 'nombre', etiqueta: 'Nombre', requerido: true, ayuda: 'Ej.: AST Cermaq, Permiso de trabajo crítico Cermaq.' },
      { id: 'tipo', etiqueta: 'Tipo', opciones: TIPOS_FORMATO, valor: 'ast' },
      { id: 'cliente', etiqueta: 'Cliente', opciones: [['', 'General (todos los clientes)'], ...clientes.map((c) => [c.id, c.nombre_fantasia || c.razon_social])] },
      { id: 'archivo', etiqueta: 'PDF del formato', tipo: 'file', accept: 'application/pdf,.pdf', requerido: true, multiple: false },
    ],
    textoGuardar: 'Subir',
    alGuardar: async (v) => {
      if (!v.archivo?.size) throw new Error('Elige el PDF.');
      const bytes = new Uint8Array(await v.archivo.arrayBuffer());
      const { paginas, campos } = await detectarCampos(bytes, (t) => avisar(t));
      const { ruta } = await subirArchivo(ctx.api, { empresaId: ctx.empresa.id, modulo: 'sst', archivo: v.archivo, tabla: 'sst_formatos', tipos: ['application/pdf'] });
      const { data, error } = await ctx.api.from('sst_formatos').insert({ empresa_id: ctx.empresa.id, tercero_id: v.cliente || null, nombre: v.nombre.trim(), tipo: v.tipo, archivo: ruta, paginas, campos }).select('id').single();
      if (error) { await eliminarArchivo(ctx.api, ruta).catch(() => {}); throw new Error(error.message); }
      avisar(`Formato subido: ${campos.length} campos encontrados. Revisa y ajusta los que falten.`);
      location.hash = rutaFormatos(ctx, { id: data.id, modo: 'ajustar' });
    },
  });
}
