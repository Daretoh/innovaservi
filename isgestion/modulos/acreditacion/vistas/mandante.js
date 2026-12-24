// Carpeta de un mandante (2026-12-23): sus puntos ordenados por los ítems de las bases del cliente (Leer requisitos) o por
// tipo si no se han leído; cada punto con los documentos que lo cumplen y su estado; lo mensual por mes; trabajadores.
// Ruta: #/acreditacion.mandante?id=<tercero>
import { el } from '../../../core/ui/dom.js?v=8ba11047';
import { icono } from '../../../core/ui/iconos.js?v=8ba11047';
import { boton } from '../../../core/ui/tabla.js?v=8ba11047';
import { abrirFormulario } from '../../../core/ui/modal.js?v=8ba11047';
import { avisar } from '../../../core/ui/aviso.js?v=8ba11047';
import { subirArchivo, eliminarArchivo } from '../../../core/adjuntos.js?v=8ba11047';
import { fechaLarga, diaLocal, hoyISO, moverMes, nombreMes } from '../../../core/ui/formato.js?v=8ba11047';
import { cargarDocumentos, cargarLigados, cumplimientoMandante, estadoPunto, nombreTercero, mesActual } from '../datos.js?v=8ba11047';
import { REQUISITOS } from '../sugeridos.js?v=8ba11047';
import { abrir } from './documentos.js?v=8ba11047';
import { esNomina, generarNomina } from '../nomina.js?v=8ba11047';
import { prepararTrabajadores, seccionTrabajadores, avancePunto, barra } from '../tabla-trabajadores.js?v=8ba11047';
import { armarCatalogo, docsDePunto, idDe, paraBase } from '../catalogo.js?v=8ba11047';
import { abrirQuePide, documentosDelPunto } from '../que-pide.js?v=8ba11047';
import { ponerCss } from '../selector.js?v=8ba11047';
import { seccionEntregas } from '../entregas.js?v=8ba11047';

const ARCHIVOS = ['application/pdf', 'image/jpeg', 'image/png',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'];
const estado = { fin: null, lugar: {}, cerrados: new Set(), carpetas: new Set() };   // último mes visible (por defecto el actual), lugar elegido por mandante e ítems plegados

export default async function vista(ctx) {
  const terceroId = ctx.params.id;
  const [{ data: c }, reqTodos, cum, docs, links, bases, sit] = await Promise.all([
    ctx.api.from('terceros').select('id, razon_social, nombre_fantasia').eq('id', terceroId).maybeSingle(),
    ctx.api.from('acr_requisitos').select('*').eq('tercero_id', terceroId).order('orden').order('nombre'),
    ctx.api.from('acr_cumplimientos').select('*').eq('empresa_id', ctx.empresa.id),
    cargarDocumentos(ctx),
    cargarLigados(ctx),
    ctx.api.from('acr_bases').select('*').eq('tercero_id', terceroId).order('created_at', { ascending: false }),
    ctx.api.from('ope_sitios').select('id, nombre').eq('empresa_id', ctx.empresa.id).eq('tercero_id', terceroId).order('nombre').then((r) => r, () => ({ data: [] })),
    ponerCss(),
  ]);
  const volver = el('a', { class: 'volver', href: ctx.ruta('acreditacion.mandantes') }, icono('volver', { tam: 16 }), 'Requisitos por mandante');
  if (!c) return el('section', { class: 'listado' }, volver, el('h1', {}, 'Mandante no encontrado'));
  if (reqTodos.error) throw reqTodos.error;
  // Lugares del mandante (Faenas): SAL LOBOS → Camanchaca, Salmones Austral, Aquachile… Cada uno pide lo suyo (Acreditación 004)
  const sitios = sit.error ? [] : (sit.data ?? []);
  let lugar = estado.lugar[terceroId] ?? '';
  if (lugar && !sitios.some((x) => x.id === lugar)) lugar = '';
  const deLugar = (sid) => reqTodos.data.filter((r) => !r.sitio_id || (sid && r.sitio_id === sid));
  const req = { data: deLugar(lugar) };
  const nombreLugar = (sid) => sitios.find((x) => x.id === sid)?.nombre ?? '';
  if (cum.error) throw cum.error;
  const ids = new Set(req.data.map((r) => r.id));
  const propios = cum.data.filter((x) => ids.has(x.requisito_id));
  const k = cumplimientoMandante(req.data, propios, docs.tipos, { docs, links });
  const kDe = (sid) => { const rs = deLugar(sid); const is = new Set(rs.map((r) => r.id)); return rs.length ? cumplimientoMandante(rs, cum.data.filter((x) => is.has(x.requisito_id)), docs.tipos, { docs, links }) : null; };
  const puede = { crear: ctx.puede('acreditacion', 'crear'), editar: ctx.puede('acreditacion', 'editar') };

  // Meses visibles: 6 hasta el mes actual (el actual se puede ir subiendo antes de que se exija)
  const fin = estado.fin ?? mesActual();
  const meses = Array.from({ length: 6 }, (_, i) => moverMes(fin, i - 5));
  const anterior = moverMes(mesActual(), -1);

  // Estado de un mes (o del requisito único) como botón para marcarlo
  const marca = (r, p) => {
    if (p !== 'unica' && p < r.desde) return el('span', { class: 'texto-suave' }, '—');
    const x = propios.find((y) => y.requisito_id === r.id && y.periodo === p);
    let chip;
    if (x) chip = el('span', { class: `chip ${x.estado === 'subido' ? 'chip-ok' : 'chip-na'}` }, x.estado === 'subido' ? 'Subido' : 'No aplica');
    else { const exigible = p === 'unica' || p <= anterior; chip = el('span', { class: `chip ${exigible ? 'chip-venc' : 'chip-pend'}` }, exigible ? 'Pendiente' : 'Por subir'); }
    return el('span', { class: 'celda-marca' },
      puede.editar || puede.crear
        ? el('button', { type: 'button', class: 'celda-boton', title: x ? `${x.estado === 'subido' ? 'Subido' : 'No aplica'} el ${fechaLarga(x.fecha)}${x.nota ? ` · ${x.nota}` : ''}` : 'Marcar', onclick: () => marcar(ctx, r, p, x) }, chip)
        : chip,
      p === 'unica' && x ? el('span', { class: 'texto-suave texto-chico' }, `cargado ${fechaLarga(x.fecha)}`) : null,
      x?.archivo ? el('button', { type: 'button', class: 'boton-icono', title: 'Ver archivo', 'aria-label': 'Ver archivo', onclick: () => abrir(ctx, x.archivo) }, icono('ojo', { tam: 14 })) : null,
      // Nómina de trabajadores: se genera con quienes tuvieron horas en este mandante ese mes
      p !== 'unica' && esNomina(r) && puede.crear && (puede.editar || !x)
        ? el('button', { type: 'button', class: 'boton-icono', title: 'Generar la nómina del mes', 'aria-label': `Generar la nómina de ${nombreMes(p)}`, onclick: () => generarNomina(ctx, c, r, p, x) }, icono('documento', { tam: 14 }))
        : null);
  };
  const editar = (r) => requisito(ctx, c, r, { sitios, lugar, links, tipos: docs.tipos });
  const nombreReq = (r) => el('div', {},
    puede.editar ? el('a', { href: '#', onclick: (ev) => { ev.preventDefault(); editar(r); } }, r.nombre) : r.nombre,
    r.nota ? el('div', { class: 'texto-suave texto-chico' }, r.nota) : null,
    lugar && !r.sitio_id ? el('span', { class: 'chip chip-na' }, 'Todos los lugares') : null,
    r.activo ? null : el('span', { class: 'chip chip-na' }, 'Inactivo'));

  // Trabajadores que van (para sus puntos y su tabla) y todo lo que se puede elegir en "Qué pide"
  const T = ctx.puede('rrhh', 'ver') ? await prepararTrabajadores(ctx, c, lugar || null).catch((err) => ({ error: err.message })) : null;
  if (T && !T.error) T.preventivos = docs.preventivos;
  const items = () => armarCatalogo({ docs, tiposRrhh: T?.d?.rrhh.tipos ?? [], terceroId, mensuales: req.data.filter((r) => r.periodicidad === 'mensual').map((r) => r.nombre) });
  const quePide = async () => {
    let reqTrab = T?.d?.req;
    if (!reqTrab) { const x = await ctx.api.from('acr_req_trabajador').select('*').eq('tercero_id', terceroId); if (x.error) { avisar(x.error.message, 'error'); return; } reqTrab = x.data; }
    abrirQuePide(ctx, { c, nombre: nombreTercero(c), items: items(), req: reqTodos.data, links, tipos: docs.tipos, reqTrab, lugar, nombreLugar: nombreLugar(lugar),
      nuevoRequisito: (nombre) => requisito(ctx, c, null, { sitios, lugar, links, tipos: docs.tipos, nombre }) });
  };

  const CHIP_P = { ok: ['Listo', 'chip-ok'], prox: ['Por vencer', 'chip-prox'], venc: ['Vencido', 'chip-venc'], sin: ['Falta', 'chip-venc'] };
  const porId = new Map(items().map((x) => [x.id, x]));
  // Un punto único: qué piden · qué documento lo cumple · estado
  const filaPunto = (r) => {
    const de = propios.filter((x) => x.requisito_id === r.id); const l = docsDePunto(r, links, docs.tipos);
    let derecha; let papeles;
    if (r.clase === 'terreno') { derecha = el('span', { class: 'chip chip-na' }, 'En terreno'); papeles = el('span', { class: 'texto-suave texto-chico' }, 'Se revisa antes de ir'); } else if (r.clase === 'trabajador') {
      const a = T && !T.error ? avancePunto(T, l) : null; const falta = l.filter((d) => !idDe(d)).map((d) => d.etiqueta);
      papeles = [l.filter(idDe).map((d) => el('span', {}, porId.get(idDe(d))?.nombre ?? 'Documento del trabajador')), falta.map((t) => el('span', { class: 'acr-falta' }, `No existe aún: ${t}`)), l.length ? null : el('span', { class: 'texto-suave' }, 'Se marca a mano')];
      derecha = !l.length ? marca(r, 'unica') : falta.length ? el('span', { class: 'chip chip-venc' }, 'Falta') : a ? el('a', { href: '#acr-trabajadores', class: 'acr-av', title: `${a.ok} de los ${a.n} que van tienen todo`, onclick: (ev) => { ev.preventDefault(); document.getElementById('acr-trabajadores')?.scrollIntoView({ behavior: 'smooth' }); } }, el('span', {}, `${a.ok} de ${a.n}`), barra(a.ks))
        : el('span', { class: 'chip chip-na' }, 'Por trabajador');
    } else {
      const e = estadoPunto(r, de, docs, links);
      papeles = e.docs.length ? e.docs.map((d) => (d.falta ? el('span', { class: e.marca ? 'texto-suave' : 'acr-falta' }, e.marca ? d.nombre : `No existe aún: ${d.nombre}`)
        : el('a', { class: ['ok', 'prox', 'cargado'].includes(d.est.k) ? '' : 'acr-falta', href: d.preventivo ? ctx.ruta('sst.documentos', { id: d.preventivo.id }) : d.tipo ? ctx.ruta('acreditacion.tipo', { id: d.tipo.id }) : null },
          `${d.nombre}${d.est.k === 'sin' ? ' (sin archivo)' : d.est.k === 'venc' ? ' (vencido)' : ''}`))) : el('span', { class: 'texto-suave' }, e.marca?.archivo ? 'Con el archivo que se subió' : 'Sin documento elegido');
      const [t, cl] = e.k === 'parte' ? [`${e.bien} de ${e.docs.length}`, 'chip-prox'] : CHIP_P[e.k];
      // Con documentos el estado sale solo; también se puede marcar a mano (se subió a la plataforma del mandante)
      derecha = e.marca || !e.docs.length ? marca(r, 'unica') : puede.editar || puede.crear
        ? el('button', { type: 'button', class: 'celda-boton', title: 'Marcar a mano: subido o no aplica', onclick: () => marcar(ctx, r, 'unica', null) }, el('span', { class: `chip ${cl}` }, t)) : el('span', { class: `chip ${cl}` }, t);
    }
    return el('div', { class: `acr-punto${r.activo ? '' : ' fila-inactiva'}` }, el('span', { class: 'acr-num' }, r.numero ?? ''), nombreReq(r),
      el('div', { class: 'acr-papeles' }, el('div', {}, papeles), puede.editar && r.clase !== 'terreno' ? el('button', { type: 'button', class: 'boton-icono', title: 'Elegir los documentos que lo cumplen', 'aria-label': `Documentos de ${r.nombre}`, onclick: () => documentosDelPunto(ctx, { r, items: items(), links, tipos: docs.tipos }) }, icono('editar', { tam: 14 })) : null),
      el('div', { class: 'acr-estado' }, derecha));
  };

  const mover = (n) => { estado.fin = moverMes(fin, n); ctx.refrescar(); };
  const tablaMensual = (l) => [el('div', { class: 'nav-periodo' },
    el('button', { type: 'button', class: 'boton-icono', 'aria-label': 'Meses anteriores', onclick: () => mover(-6) }, icono('volver')),
    el('strong', {}, `${nombreMes(meses[0])} – ${nombreMes(meses[5])}`),
    el('button', { type: 'button', class: 'boton-icono', 'aria-label': 'Meses siguientes', onclick: () => mover(6) }, icono('derecha')),
    estado.fin ? boton('Hoy', { onclick: () => { estado.fin = null; ctx.refrescar(); } }) : null),
  el('div', { class: 'tabla-contenedor' }, el('table', { class: 'tabla' },
    el('thead', {}, el('tr', {}, el('th', {}, 'Cada mes'), meses.map((p) => el('th', {}, nombreMes(p))))),
    el('tbody', {}, l.map((r) => el('tr', { class: r.activo ? '' : 'fila-inactiva' }, el('td', {}, r.numero ? el('span', { class: 'acr-num' }, `${r.numero}. `) : null, nombreReq(r)), meses.map((p) => el('td', {}, marca(r, p)))))))),
  el('p', { class: 'texto-suave texto-chico' }, 'Un mes se exige desde el mes siguiente: lo rojo ya debería estar subido.')];

  // Ítems de la carpeta: los del papel del cliente, en su orden; lo que no viene en él, agrupado por tipo
  const GRUPO = (r) => r.seccion || (r.periodicidad === 'mensual' ? 'Cada mes' : r.clase === 'trabajador' ? 'De cada trabajador' : r.clase === 'terreno' ? 'En terreno' : 'De la empresa');
  const visibles = req.data.filter((r) => r.activo); const inactivos = req.data.filter((r) => !r.activo);
  const grupos = new Map();
  for (const r of [...visibles].sort((a, b) => (a.seccion ? 0 : 1) - (b.seccion ? 0 : 1) || a.orden - b.orden || a.nombre.localeCompare(b.nombre))) grupos.set(GRUPO(r), [...(grupos.get(GRUPO(r)) ?? []), r]);
  const pendientesDe = (l) => k.filas.filter((f) => l.includes(f.r)).reduce((n, f) => n + (f.meses ? f.meses.filter((p) => !f.de.some((x) => x.periodo === p)).length : ['ok', 'prox'].includes(f.est.k) ? 0 : 1), 0);
  // Un punto de cada trabajador está pendiente si le falta un documento o alguno de los que van no lo tiene
  const debeTrab = (r) => { const l = docsDePunto(r, links, docs.tipos); if (!l.length) return !propios.some((x) => x.requisito_id === r.id); if (l.some((d) => !idDe(d))) return true; const a = T && !T.error ? avancePunto(T, l) : null; return !!a && a.ok < a.n; };
  let porHacer = 0;
  const carpeta = [...grupos].map(([n, l]) => {
    const falta = pendientesDe(l) + l.filter((r) => r.clase === 'trabajador' && debeTrab(r)).length; porHacer += falta; const cuenta = l.some((r) => r.clase !== 'terreno'); const men = l.filter((r) => r.periodicidad === 'mensual');
    return el('details', { class: 'acr-item', open: estado.cerrados.has(`${terceroId}|${n}`) ? null : true, ontoggle: (ev) => { const kk = `${terceroId}|${n}`; if (ev.currentTarget.open) estado.cerrados.delete(kk); else estado.cerrados.add(kk); } },
      el('summary', {}, icono('derecha', { tam: 16 }), el('strong', {}, n), el('span', { class: 'texto-suave texto-chico' }, `${l.length} ${l.length === 1 ? 'punto' : 'puntos'}`),
        cuenta ? el('span', { class: `chip ${falta ? 'chip-venc' : 'chip-ok'}` }, falta ? `${falta} ${falta === 1 ? 'pendiente' : 'pendientes'}` : 'Al día') : null),
      l.filter((r) => r.periodicidad !== 'mensual').map(filaPunto), men.length ? tablaMensual(men) : null);
  });

  // Resumen de arriba
  const unicas = k.filas.filter((f) => f.est); const listas = unicas.filter((f) => ['ok', 'prox'].includes(f.est.k)).length;
  const mens = k.filas.filter((f) => f.meses); const mesesDebe = mens.reduce((n, f) => n + f.meses.filter((p) => !f.de.some((x) => x.periodo === p)).length, 0);
  const terreno = visibles.filter((r) => r.clase === 'terreno').length;
  const van = T && !T.error ? T.losQueVan : []; const vanOk = van.filter((f) => f.est.k !== 'faltan' && f.est.k !== 'rechazado').length;
  const caja = (t, n, extra) => el('div', { class: 'acr-caja' }, el('span', { class: 'texto-suave texto-chico' }, t), el('strong', {}, n), extra);
  const resumen = visibles.length || van.length ? el('div', { class: 'acr-cajas' },
    unicas.length ? caja('Documentos de la empresa', `${listas} de ${unicas.length}`, barra(unicas.map((f) => ({ ok: 'ok', prox: 'prox', parte: 'prox' })[f.est.k] ?? 'venc'))) : null,
    van.length ? caja('Trabajadores que van', `${vanOk} de ${van.length}`, barra(van.map((f) => (['faltan', 'rechazado'].includes(f.est.k) ? 'venc' : f.est.k === 'por_vencer' ? 'prox' : 'ok')))) : T && !T.error ? caja('Trabajadores que van', 'Sin elegir', el('span', { class: 'texto-suave texto-chico' }, 'Elígelos en Quiénes van')) : null,
    mens.length ? caja('Cada mes', mesesDebe ? `Debes ${mesesDebe}` : 'Al día', el('span', { class: 'texto-suave texto-chico' }, `${mens.length} ${mens.length === 1 ? 'documento' : 'documentos'} hasta ${nombreMes(anterior)}`)) : null,
    terreno ? caja('En terreno', `${terreno} ${terreno === 1 ? 'punto' : 'puntos'}`, el('span', { class: 'texto-suave texto-chico' }, 'Se revisan antes de ir')) : null) : null;

  const acciones = [];
  if (puede.crear && puede.editar) acciones.push(boton('Leer requisitos', { icono: 'brillo', tipo: reqTodos.data.length ? 'secundario' : 'primario', title: 'Sube las bases o requisitos del cliente (PDF, Word o fotos): la IA ordena la carpeta y tú la revisas antes de guardar',
    onclick: async () => { const m = await import('../lector-bases.js?v=8ba11047'); m.abrirLector(ctx, { c, nombre: nombreTercero(c), items: items(), docs, req: reqTodos.data, cumplimientos: cum.data, sitios, lugar, conTrabajadores: !!T && !T.error }); } }));
  if (puede.editar) acciones.push(boton('Qué pide', { icono: 'ajustes', onclick: quePide }));
  if (puede.crear) acciones.push(boton('Agregar', { icono: 'mas', title: lugar ? `Agregar un requisito de ${nombreLugar(lugar)}` : 'Agregar un requisito', onclick: () => requisito(ctx, c, null, { sitios, lugar, links, tipos: docs.tipos }) }));
  if (puede.crear && !reqTodos.data.length) acciones.push(boton('Cargar los sugeridos', { icono: 'mas', onclick: (ev) => sugeridos(ctx, c, docs.tipos, ev.currentTarget) }));
  const base = (bases.data ?? []).find((b) => (b.sitio_id ?? '') === lugar) ?? (bases.data ?? []).find((b) => !b.sitio_id) ?? null;

  // Pestañas: General (lo que piden todos los lugares) y cada lugar (lo general + lo propio), con su % al día
  const pct = (x) => (x ? el('span', { class: `chip ${x.pct === 100 ? 'chip-ok' : x.pct >= 80 ? 'chip-prox' : 'chip-venc'}` }, `${x.pct}%`) : null);
  const pestanas = sitios.length ? el('div', { class: 'acr-lugares', role: 'tablist', 'aria-label': 'Lugar' },
    [['', 'General (todos los lugares)'], ...sitios.map((x) => [x.id, x.nombre])].map(([sid, t]) =>
      el('button', { type: 'button', role: 'tab', class: 'acr-lugar-tab', 'aria-selected': String(sid === lugar),
        onclick: () => { estado.lugar[terceroId] = sid; ctx.refrescar(); } }, t, pct(kDe(sid)),
        sid && !reqTodos.data.some((r) => r.sitio_id === sid) ? el('span', { class: 'texto-suave texto-chico' }, 'sin propios') : null))) : null;

  return el('section', { class: 'listado' },
    volver,
    el('header', { class: 'listado-cabecera' },
      el('div', {}, el('h1', {}, lugar ? `${nombreTercero(c)} → ${nombreLugar(lugar)}` : nombreTercero(c)), el('p', { class: 'texto-suave' }, req.data.length ? `Documentos de la empresa: ${k.pct}% al día · ${k.pendientes ? `${k.pendientes} ${k.pendientes === 1 ? 'pendiente' : 'pendientes'}` : 'nada pendiente'}` : 'Sin requisitos configurados')),
      el('div', { class: 'listado-acciones' }, acciones)),
    pestanas,
    lugar ? el('p', { class: 'texto-suave texto-chico' }, `Lo que pide ${nombreLugar(lugar)}: lo general del mandante más lo propio de este lugar.`) : null,
    resumen,
    visibles.length ? el('details', { class: 'ficha doc-grupo acr-carpeta acr-plegable', open: estado.carpetas.has(terceroId) ? true : null, ontoggle: (ev) => { if (ev.target !== ev.currentTarget) return; if (ev.currentTarget.open) estado.carpetas.add(terceroId); else estado.carpetas.delete(terceroId); } },
      el('summary', {}, icono('derecha', { tam: 18 }), el('h2', {}, 'Carpeta'), el('span', { class: 'texto-suave texto-chico' }, `${visibles.length} ${visibles.length === 1 ? 'punto' : 'puntos'}`),
        porHacer ? el('span', { class: 'chip chip-venc' }, `${porHacer} ${porHacer === 1 ? 'pendiente' : 'pendientes'}`) : el('span', { class: 'chip chip-ok' }, 'Al día')),
      base ? el('p', { class: 'texto-suave texto-chico' }, 'Según ', base.archivo ? el('a', { href: '#', onclick: (ev) => { ev.preventDefault(); abrir(ctx, base.archivo); } }, base.nombre) : base.nombre, `, leído el ${fechaLarga(diaLocal(base.created_at))}`) : null, carpeta)
      : el('p', { class: 'texto-suave' }, lugar ? `Agrega lo que pide ${nombreLugar(lugar)}.` : 'Sube las bases del cliente con Leer requisitos, o elige lo que pide en Qué pide.'),
    inactivos.length ? el('details', { class: 'acr-inactivos' }, el('summary', { class: 'texto-suave texto-chico' }, `Ya no se piden (${inactivos.length})`), inactivos.map((r) => el('div', { class: 'acr-punto fila-inactiva' }, el('span', {}), nombreReq(r)))) : null,
    T ? (T.error ? el('p', { class: 'texto-error' }, `Trabajadores: ${T.error}`) : seccionTrabajadores(ctx, c, T, { quePide })) : null,
    await seccionEntregas(ctx, c, { sitio: lugar || null }).catch((err) => el('p', { class: 'texto-error' }, `Documentos firmados: ${err.message}`)));
}

// Marcar un mes (o el requisito único): subido con archivo opcional, o no aplica; o quitar la marca
function marcar(ctx, r, periodo, x) {
  abrirFormulario({
    titulo: `${r.nombre} · ${periodo === 'unica' ? 'único' : nombreMes(periodo)}`,
    mensaje: x ? `${x.estado === 'subido' ? 'Subido' : 'No aplica'} el ${fechaLarga(x.fecha)}.` : 'Marca que lo subiste a la plataforma del mandante. El archivo es opcional (sirve de respaldo).',
    campos: [
      { id: 'estado', etiqueta: 'Estado', opciones: [['subido', 'Subido'], ['no_aplica', 'No aplica'], ...(x ? [['quitar', 'Quitar la marca (queda pendiente)']] : [])], valor: x?.estado ?? 'subido' },
      { id: 'fecha', etiqueta: 'Fecha', tipo: 'date', valor: x?.fecha ?? hoyISO() },
      { id: 'archivo', etiqueta: x?.archivo ? 'Reemplazar archivo (opcional)' : 'Archivo de respaldo (opcional)', tipo: 'file', accept: ARCHIVOS.join(',') },
      { id: 'nota', etiqueta: 'Nota', valor: x?.nota ?? '' },
    ],
    alGuardar: async (v) => {
      if (v.estado === 'quitar') {
        const { error } = await ctx.api.from('acr_cumplimientos').delete().eq('id', x.id);
        if (error) throw new Error(error.message);
        if (x.archivo) await eliminarArchivo(ctx.api, x.archivo).catch(() => {});
        avisar('Marca quitada.'); ctx.refrescar(); return;
      }
      const nuevo = v.archivo?.size
        ? (await subirArchivo(ctx.api, { empresaId: ctx.empresa.id, modulo: 'acreditacion', archivo: v.archivo, tabla: 'acr_cumplimientos', tipos: ARCHIVOS })).ruta
        : null;
      const datos = { estado: v.estado, fecha: v.fecha || hoyISO(), nota: v.nota.trim() || null, ...(nuevo ? { archivo: nuevo } : {}) };
      const r2 = x
        ? await ctx.api.from('acr_cumplimientos').update(datos).eq('id', x.id)
        : await ctx.api.from('acr_cumplimientos').insert({ ...datos, empresa_id: ctx.empresa.id, requisito_id: r.id, periodo });
      if (r2.error) { if (nuevo) await eliminarArchivo(ctx.api, nuevo).catch(() => {}); throw new Error(r2.error.message); }
      if (nuevo && x?.archivo) await eliminarArchivo(ctx.api, x.archivo).catch(() => {});
      avisar('Guardado.'); ctx.refrescar();
    },
  });
}

const TIPOS_PUNTO = [['empresa|unica', 'De la empresa'], ['empresa|mensual', 'Cada mes'], ['trabajador|unica', 'De cada trabajador'], ['terreno|unica', 'En terreno (se revisa antes de ir)']];

function requisito(ctx, c, r, { sitios = [], lugar = '', links = [], tipos = [], nombre = '' } = {}) {
  abrirFormulario({
    titulo: r ? 'Requisito' : `Nuevo requisito · ${nombreTercero(c)}`,
    mensaje: r ? null : 'Los documentos que lo cumplen se eligen después, con el lápiz de su fila.',
    campos: [
      { id: 'nombre', etiqueta: 'Qué piden', requerido: true, valor: r?.nombre ?? nombre },
      { id: 'tipo', etiqueta: 'Tipo', opciones: TIPOS_PUNTO, valor: r ? `${r.clase}|${r.periodicidad}` : 'empresa|unica' },
      ...(sitios.length ? [{ id: 'sitio_id', etiqueta: 'Lo pide', opciones: [['', 'Todos los lugares del mandante'], ...sitios.map((x) => [x.id, `Solo ${x.nombre}`])], valor: r ? r.sitio_id ?? '' : lugar }] : []),
      { id: 'desde', etiqueta: 'Si es de cada mes: se exige desde', tipo: 'month', requerido: true, valor: r?.desde ?? mesActual() },
      { id: 'seccion', etiqueta: 'Ítem de las bases (opcional)', valor: r?.seccion ?? '' },
      { id: 'numero', etiqueta: 'Número en las bases (opcional)', valor: r?.numero ?? '' },
      { id: 'nota', etiqueta: 'Nota (dónde se sube, quién lo emite)', valor: r?.nota ?? '' },
      ...(r ? [{ id: 'activo', etiqueta: 'Estado', opciones: [['true', 'Lo pide'], ['false', 'Ya no lo pide (no cuenta para el %)'], ...(ctx.puede('acreditacion', 'eliminar') ? [['eliminar', 'Eliminar con su historial']] : [])], valor: String(r.activo) }] : []),
    ],
    textoGuardar: r ? 'Guardar' : 'Agregar',
    alGuardar: async (v) => {
      if (v.activo === 'eliminar') {
        const { error } = await ctx.api.from('acr_requisitos').delete().eq('id', r.id);
        if (error) throw new Error(error.message);
        avisar('Requisito eliminado.'); ctx.refrescar(); return;
      }
      const [clase, periodicidad] = v.tipo.split('|');
      const datos = { nombre: v.nombre.trim(), clase, periodicidad, desde: v.desde, seccion: v.seccion.trim() || null, numero: v.numero.trim() || null, nota: v.nota.trim() || null,
        ...(sitios.length ? { sitio_id: v.sitio_id || null } : {}), ...(r ? { activo: v.activo === 'true' } : { orden: 500 }) };
      // Al cambiar de tipo se conservan los documentos que sirven para el nuevo
      const cambia = r && (r.clase !== clase || (r.sitio_id ?? null) !== (datos.sitio_id ?? null)); const puntoDocs = (l) => ctx.api.rpc('acr_punto_docs', { p_requisito: r.id, p_docs: l });
      const de = cambia ? docsDePunto(r, links, tipos).map((d) => (idDe(d) ? paraBase(idDe(d)) : { etiqueta: d.etiqueta })).filter((b) => (clase === 'trabajador' ? !b.tipo_id : !b.slug)) : [];
      if (cambia && r.clase === 'trabajador') { const { error } = await puntoDocs([]); if (error) throw new Error(error.message); }
      const res = r
        ? await ctx.api.from('acr_requisitos').update(datos).eq('id', r.id)
        : await ctx.api.from('acr_requisitos').insert({ ...datos, empresa_id: ctx.empresa.id, tercero_id: c.id });
      if (res.error) throw new Error(res.error.code === '23505' ? 'Ya hay un requisito con ese nombre para ese lugar.' : res.error.message);
      if (cambia) { const { error } = await puntoDocs(de); if (error) throw new Error(error.message); }
      avisar('Guardado.'); ctx.refrescar();
    },
  });
}

async function sugeridos(ctx, c, tipos, b) {
  b.disabled = true;
  const porNombre = new Map(tipos.map((t) => [t.nombre, t.id]));
  const { error } = await ctx.api.from('acr_requisitos').insert(REQUISITOS.filter((x) => x[1] !== 'mensual').map(([nombre, periodicidad, doc, nota], i) => ({
    empresa_id: ctx.empresa.id, tercero_id: c.id, nombre, periodicidad, tipo_id: doc ? porNombre.get(doc) ?? null : null, desde: mesActual(), nota, orden: i + 1,
  })));
  if (error) { avisar(error.message, 'error'); b.disabled = false; return; }
  avisar('Requisitos sugeridos cargados. Quita los que este mandante no pida.');
  ctx.refrescar();
}
