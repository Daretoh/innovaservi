// Trabajadores en la ficha del mandante (2026-12-23, propuesta A con botón C elegida por Enzo):
//   · Por trabajador: una fila por persona y una barrita por documento, agrupadas por categoría; tocar una celda abre
//     sus documentos con lo que corresponde hacer (ver, subir, enviar a firmar).
//   · Por documento: cada documento con a quiénes les falta y un botón para enviárselo a todos.
// Salen los que van al mandante: los asignados en Faenas (30 días atrás y adelante) más los elegidos a mano (acr_personal).
import { el } from '../../core/ui/dom.js?v=8ba11047';
import { icono } from '../../core/ui/iconos.js?v=8ba11047';
import { boton } from '../../core/ui/tabla.js?v=8ba11047';
import { abrirFormulario } from '../../core/ui/modal.js?v=8ba11047';
import { avisar } from '../../core/ui/aviso.js?v=8ba11047';
import { fechaLarga, hoyISO, sumarDias } from '../../core/ui/formato.js?v=8ba11047';
import { cargarAcreditacion, estadoTrabajador, tipoDe, docTrabajador, descargarZip, ESTADOS } from './trabajadores.js?v=8ba11047';
import { firmadosSst, firmadoPara, pasarAFicha, pasarTodos, verFirmados, verArchivo } from './papeles.js?v=8ba11047';
import { ventana } from './selector.js?v=8ba11047';
import { normal } from './catalogo.js?v=8ba11047';

const CATS = [
  ['Identidad y contrato', (t) => /^(cedula|antecedentes|licencia|contrato|perfil|datos)/.test(t.slug)],
  ['Exámenes', (t) => /^(examen|salud)/.test(t.slug)],
  ['Reglamento e IRL', (t) => /^(riohs|odi|induccion|accidentes|karin)/.test(t.slug) || /^(IRL|RIOHS|RI)\b/.test(t.preventivo?.codigo ?? '')],
  ['EPP', (t) => /^(epp|cap_epp)/.test(t.slug) || /\bEPP\b/.test(t.preventivo?.codigo ?? '')],
  ['PTS firmados', (t) => /^pts/.test(t.slug) || /^PTS/.test(t.preventivo?.codigo ?? '')],
  ['Capacitaciones', (t) => t.categoria === 'capacitacion' || /^CAP/.test(t.preventivo?.codigo ?? '')],
  ['Otros', () => true],
];
const categoria = (t) => CATS.find(([, f]) => f(t))[0];
const SEG = { ok: 'ok', prox: 'prox', venc: 'venc', pend: 'venc', buk: 'buk', na: 'na' };
const CHIP = { ok: 'chip-ok', prox: 'chip-prox', venc: 'chip-venc', pend: 'chip-venc', buk: 'chip-buk', na: 'chip-na' };
const estado = { modo: 'A', todos: false, abierta: null, docs: new Set() };   // se conserva al refrescar

export const barra = (ks) => el('span', { class: 'acr-seg', 'aria-hidden': 'true' }, ks.map((k) => el('i', { class: `s-${SEG[k] ?? k}` })));
const corto = (p) => [String(p.nombres ?? '').split(' ')[0], p.apellido_paterno].filter(Boolean).join(' ');

// Datos de los que van a este mandante (y lugar): los usa también la carpeta para los puntos "de cada trabajador"
export async function prepararTrabajadores(ctx, cliente, sitioId = null) {
  const e = ctx.empresa.id; const hoy = hoyISO();
  const [d, firmas, mano, plan] = await Promise.all([
    cargarAcreditacion(ctx), firmadosSst(ctx),
    ctx.api.from('acr_personal').select('*').eq('empresa_id', e).eq('tercero_id', cliente.id),
    ctx.puede('ope', 'ver') ? ctx.api.from('ope_plan').select('fecha, ope_faenas!inner(tercero_id, sitio_id), ope_plan_personas(persona_id)').eq('empresa_id', e)
      .eq('ope_faenas.tercero_id', cliente.id).gte('fecha', sumarDias(hoy, -30)).lte('fecha', sumarDias(hoy, 30)) : Promise.resolve({ data: [] }),
  ]);
  if (mano.error) throw mano.error;
  const faenas = new Set();
  for (const p of plan.data ?? []) if (!sitioId || !p.ope_faenas.sitio_id || p.ope_faenas.sitio_id === sitioId) for (const x of p.ope_plan_personas ?? []) faenas.add(x.persona_id);
  const van = new Set(faenas);
  for (const x of mano.data) if (x.va) van.add(x.persona_id); else van.delete(x.persona_id);
  const activos = d.rrhh.vinculos.filter((v) => v.estado === 'activo' && v.personas);
  const filas = activos.map((v) => ({ v, id: v.persona_id, nombre: corto(v.personas), completo: d.m.nombreCompleto(v.personas), va: van.has(v.persona_id), est: estadoTrabajador(d, cliente.id, sitioId, v.persona_id) }))
    .sort((a, b) => a.completo.localeCompare(b.completo));
  // Dos con el mismo nombre y apellido: se distinguen por el segundo apellido
  for (const f of filas) f.repite = filas.some((x) => x !== f && x.nombre === f.nombre);
  for (const f of filas) if (f.repite && f.v.personas.apellido_materno) f.nombre += ` ${f.v.personas.apellido_materno}`;
  return { d, firmas, mano: mano.data, faenas, filas, losQueVan: filas.filter((f) => f.va), sitioId };
}

// Un punto "de cada trabajador": cuántos de los que van tienen todos sus documentos. null si no hay cómo saberlo
export function avancePunto(T, links) {
  const tipos = links.map((l) => (l.etiqueta && !l.tipo_slug && !l.sst_documento_id ? { falta: l.etiqueta } : tipoDe(T.d, l))).filter(Boolean);
  if (!tipos.length || !T.losQueVan.length) return null;
  const ks = T.losQueVan.map((f) => (tipos.every((t) => !t.falta && ['ok', 'prox', 'buk', 'na'].includes(docTrabajador(T.d, t, f.id).k)) ? 'ok' : 'venc'));
  return { ok: ks.filter((k) => k === 'ok').length, n: ks.length, ks };
}

export function seccionTrabajadores(ctx, cliente, T, { quePide = null } = {}) {
  const { d, sitioId } = T;
  const editable = ctx.puede('acreditacion', 'editar');
  const nombreCli = cliente.nombre_fantasia || cliente.razon_social;
  const sitios = d.sitios.filter((s) => s.tercero_id === cliente.id);
  const nadie = !T.losQueVan.length;
  const ver = nadie || estado.todos ? T.filas : T.losQueVan;
  // Documentos que se piden, por categoría
  const tipos = [...new Map(d.req.filter((r) => r.tercero_id === cliente.id && (!r.sitio_id || r.sitio_id === sitioId)).map((r) => tipoDe(d, r)).filter(Boolean).map((t) => [t.slug, t])).values()];
  const cats = CATS.map(([n]) => [n, tipos.filter((t) => categoria(t) === n)]).filter(([, l]) => l.length);

  // Documento preventivo que cumple un documento de RRHH (por su código), para enviarlo a firmar
  const paraFirmar = (t) => {
    if (!ctx.puede('sst', 'crear')) return [];
    if (t.preventivo) return [t.preventivo.id];
    return (t.codigos ?? []).flatMap((c) => [...(T.preventivos?.values() ?? [])].filter((p) => p.activo && p.codigo === c && p.versiones.some((x) => /\.pdf$/i.test(x.archivo ?? ''))).map((p) => p.id));
  };
  const enviar = async (personas, documentos) => {
    try { const m = await import('../sst/individual.js?v=8ba11047'); await m.abrirEntregaIndividual(ctx, { destino: `${cliente.id}|${sitioId ?? ''}`, personas, documentos, alGuardado: () => ctx.refrescar() }); }
    catch (e) { avisar(e.message, 'error'); }
  };
  const chico = (t, onclick, titulo = null) => el('button', { type: 'button', class: 'boton boton-secundario boton-chico', title: titulo, onclick }, t);

  // Qué hacer con un documento de una persona
  const accion = (f, x) => {
    const l = [];
    if (x.ruta) l.push(chico('Ver', () => verArchivo(ctx, x.ruta)));
    if (x.k === 'pend' || x.k === 'venc') {
      const s = x.t.fuente === 'sst' ? null : firmadoPara(x.t, T.firmas.get(f.id) ?? []);
      if (s && ctx.puede('rrhh', 'editar')) l.push(chico('Usar el firmado', () => pasarAFicha(ctx, { tipo: x.t, firmado: s, personaId: f.id, nombre: f.completo, doc: x.doc, alCambiar: () => ctx.refrescar() }), `Firmado en Prevención SST el ${fechaLarga(s.fecha)}: ${s.titulo}`));
      const docs = paraFirmar(x.t);
      if (docs.length) l.push(chico('Enviar a firmar', () => enviar([f.id], docs)));
      else if (!s && x.t.fuente !== 'sst') l.push(el('a', { class: 'boton boton-secundario boton-chico', href: ctx.ruta('rrhh.ficha', { p: f.id }) }, 'Subir'));
    }
    return l;
  };

  const tablaA = () => {
    const cuerpo = el('tbody', {});
    const pintar = () => cuerpo.replaceChildren(...ver.flatMap((f) => {
      const celdas = cats.map(([n, l]) => {
        const ds = l.map((t) => f.est.docs.find((x) => x.t.slug === t.slug)).filter(Boolean);
        const bien = ds.filter((x) => ['ok', 'prox', 'buk', 'na'].includes(x.k)).length; const clave = `${f.id}|${n}`;
        return el('td', {}, el('button', { type: 'button', class: 'acr-cel', 'aria-expanded': String(estado.abierta === clave), title: ds.map((x) => `${x.t.nombre}: ${x.texto}`).join('\n'),
          onclick: () => { estado.abierta = estado.abierta === clave ? null : clave; pintar(); } },
        el('span', {}, ds.every((x) => x.k === 'buk') ? 'En Buk' : `${bien} de ${ds.length}`), barra(ds.map((x) => x.k))));
      });
      const fila = el('tr', { class: f.va || nadie ? '' : 'acr-no-va' }, el('td', {}, el('a', { href: ctx.ruta('rrhh.ficha', { p: f.id }) }, el('strong', {}, f.nombre)), el('div', { class: 'texto-suave texto-chico' }, [f.v.cargo, f.va || nadie ? null : 'no va'].filter(Boolean).join(' · '))),
        celdas, el('td', {}, el('div', { class: 'acr-fin' }, el('span', { class: `chip ${f.est.clase}` }, f.est.k === 'faltan' ? `Le faltan ${f.est.faltan.length}` : f.est.texto),
          el('span', { class: 'acr-ico' },
            editable ? el('button', { type: 'button', class: 'boton-icono', title: 'Marcar: enviado o validado por el cliente', 'aria-label': `Marcar a ${f.nombre}`, onclick: () => marcar(f) }, icono('check', { tam: 15 })) : null,
            (T.firmas.get(f.id) ?? []).length ? el('button', { type: 'button', class: 'boton-icono', title: `Todo lo que firmó en Prevención SST (${T.firmas.get(f.id).length})`, 'aria-label': `Firmados de ${f.nombre}`, onclick: () => verFirmados(ctx, f.completo, T.firmas.get(f.id)) }, icono('documento', { tam: 15 })) : null,
            el('button', { type: 'button', class: 'boton-icono', title: 'Descargar su ZIP', 'aria-label': `ZIP de ${f.nombre}`, onclick: (ev) => descargarZip(ctx, d, cliente, [f.v], ev.currentTarget, sitioId) }, icono('descargar', { tam: 15 }))))));
      const [pid, cat] = (estado.abierta ?? '').split('|');
      if (pid !== f.id) return [fila];
      const ds = f.est.docs.filter((x) => categoria(x.t) === cat);
      const firmables = [...new Set(ds.filter((x) => x.k === 'pend').flatMap((x) => paraFirmar(x.t)))];
      return [fila, el('tr', { class: 'acr-abierta' }, el('td', { colspan: String(cats.length + 2) }, el('div', { class: 'acr-deta' },
        el('div', { class: 'acr-deta-cab' }, el('strong', {}, `${f.nombre}: ${cat}`), firmables.length > 1 ? boton(`Enviar los ${firmables.length} a firmar`, { onclick: () => enviar([f.id], firmables) }) : null),
        ds.map((x) => el('div', { class: 'acr-it' }, el('span', {}, x.t.nombre), el('span', { class: 'acr-it-fin' }, el('span', { class: `chip ${CHIP[x.k]}` }, x.texto), accion(f, x)))))))];
    }));
    pintar();
    return el('div', { class: 'tabla-contenedor' }, el('table', { class: 'tabla acr-tabla' }, el('thead', {}, el('tr', {}, el('th', {}, 'Trabajador'), cats.map(([n]) => el('th', {}, n)), el('th', {}, 'Estado'))), cuerpo));
  };

  const listaC = () => el('div', { class: 'acr-docs' }, cats.map(([n, l]) => [el('h3', {}, n), l.map((t) => {
    const x = ver.map((f) => [f, f.est.docs.find((y) => y.t.slug === t.slug)]).filter(([, y]) => y);
    const mal = x.filter(([, y]) => y.k === 'pend' || y.k === 'venc').map(([f]) => f); const prox = x.filter(([, y]) => y.k === 'prox').map(([f]) => f);
    const de = (k) => x.filter(([, y]) => y.k === k).map(([f]) => f); const nombres = (fs) => fs.map((f) => f.nombre).join(', ');
    const todoBuk = x.length > 0 && x.every(([, y]) => y.k === 'buk'); const docs = paraFirmar(t);
    // Cerrado: cuántos. Abierto: el nombre de cada uno, primero a quienes les falta, con qué hacer
    const chips = todoBuk ? [['Está en Buk', 'chip-buk']] : [[de('pend').length && `Falta a ${de('pend').length}`, 'chip-venc'], [de('venc').length && `Vencido: ${de('venc').length}`, 'chip-venc'], [prox.length && `Por vencer: ${prox.length}`, 'chip-prox'], [!mal.length && !prox.length && 'Al día', 'chip-ok']].filter(([n]) => n);
    const abierto = estado.docs.has(t.slug);
    const detalle = el('div', { class: 'acr-deta', hidden: abierto ? null : true },
      x.filter(([, y]) => ['pend', 'venc', 'prox'].includes(y.k)).map(([f, y]) => el('div', { class: 'acr-it' }, el('span', {}, f.nombre), el('span', { class: 'acr-it-fin' }, el('span', { class: `chip ${CHIP[y.k]}` }, y.texto), accion(f, y)))),
      [['Lo tienen', de('ok')], ['En Buk', de('buk')], ['No aplica', de('na')]].filter(([, l2]) => l2.length).map(([n2, l2]) => el('p', { class: 'texto-chico' }, el('strong', {}, `${n2} (${l2.length}): `), nombres(l2))));
    return el('div', { class: 'acr-doc-caja' }, el('div', { class: 'acr-doc' },
      el('button', { type: 'button', class: 'acr-doc-boton', 'aria-expanded': String(abierto), onclick: (ev) => {
        const ab = !estado.docs.has(t.slug); if (ab) estado.docs.add(t.slug); else estado.docs.delete(t.slug);
        ev.currentTarget.setAttribute('aria-expanded', String(ab)); detalle.hidden = !ab; } },
      icono('derecha', { tam: 15 }), el('strong', {}, t.nombre), barra(x.map(([, y]) => y.k)), el('span', { class: 'acr-doc-chips' }, chips.map(([n2, cl]) => el('span', { class: `chip ${cl}` }, n2)))),
      el('span', {}, mal.length && docs.length ? chico(mal.length === 1 ? 'Enviar a firmar' : `Enviar a los ${mal.length}`, () => enviar(mal.map((f) => f.id), docs)) : null)), detalle);
  })]));

  function marcar(f) {
    const est = f.est;
    abrirFormulario({
      titulo: `${f.completo} · ${nombreCli}`,
      campos: [
        { id: 'estado', etiqueta: 'Estado', opciones: [['enviado', 'Enviado al cliente'], ['validado', 'Validado por el cliente'], ['rechazado', 'Rechazado'], ...(est.v ? [['quitar', 'Quitar la marca']] : [])], valor: est.v?.estado ?? (est.k === 'listo' ? 'enviado' : 'validado') },
        ...(sitios.length ? [{ id: 'sitio', etiqueta: 'Lugar', opciones: [['', 'Todos los lugares'], ...sitios.map((s) => [s.id, s.nombre])], valor: est.v ? est.v.sitio_id ?? '' : sitioId ?? '' }] : []),
        { id: 'desde', etiqueta: 'Desde', tipo: 'date', valor: est.v?.desde ?? hoyISO() },
        { id: 'hasta', etiqueta: 'Vigente hasta (vacío = sin vencimiento)', tipo: 'date', valor: est.v?.hasta ?? '' },
        { id: 'nota', etiqueta: 'Nota', valor: est.v?.nota ?? '' },
      ],
      alGuardar: async (x) => {
        if (x.estado === 'quitar') { const { error } = await ctx.api.from('acr_validaciones').delete().eq('id', est.v.id); if (error) throw new Error(error.message); ctx.refrescar(); return; }
        const fila = { estado: x.estado, sitio_id: x.sitio || null, desde: x.desde || null, hasta: x.hasta || null, nota: x.nota.trim() || null };
        const r = est.v ? await ctx.api.from('acr_validaciones').update(fila).eq('id', est.v.id)
          : await ctx.api.from('acr_validaciones').insert({ ...fila, empresa_id: ctx.empresa.id, tercero_id: cliente.id, persona_id: f.id });
        if (r.error) throw new Error(r.error.code === '23505' ? 'Ya hay una marca para este trabajador en ese lugar.' : r.error.message);
        avisar('Guardado.'); ctx.refrescar();
      },
    });
  }

  // Quiénes van: parte de Faenas y se corrige a mano
  function quienesVan() {
    const sel = new Set(T.losQueVan.map((f) => f.id));
    const v = ventana(`Quiénes van a ${nombreCli}`, { textoGuardar: 'Guardar', alGuardar: async () => {
      const e = ctx.empresa.id; const errores = [];
      for (const f of T.filas) {
        const quiero = sel.has(f.id); if (quiero === f.va) continue;
        const m = T.mano.find((x) => x.persona_id === f.id);
        // Si coincide con Faenas no hace falta la marca a mano
        const r = !sitioId && quiero === T.faenas.has(f.id) && m ? await ctx.api.from('acr_personal').delete().eq('id', m.id)
          : m ? await ctx.api.from('acr_personal').update({ va: quiero }).eq('id', m.id)
            : await ctx.api.from('acr_personal').insert({ empresa_id: e, tercero_id: cliente.id, persona_id: f.id, va: quiero });
        if (r.error) errores.push(r.error.message);
      }
      if (errores.length) throw new Error(errores[0]);
      avisar('Guardado.'); ctx.refrescar();
    } });
    const lista = el('div', { class: 'acr-quienes' }, T.filas.map((f) => el('label', { class: 'casilla', 'data-n': normal(`${f.completo} ${f.v.cargo ?? ''}`) },
      el('input', { type: 'checkbox', checked: f.va, onchange: (ev) => { if (ev.currentTarget.checked) sel.add(f.id); else sel.delete(f.id); } }),
      el('span', {}, f.completo, el('span', { class: 'texto-suave texto-chico' }, ` ${[f.v.cargo, T.faenas.has(f.id) ? 'asignado en Faenas' : null].filter(Boolean).join(' · ')}`)))));
    v.cuerpo.append(el('p', { class: 'texto-suave' }, 'Los asignados a sus faenas salen solos. Marca o desmarca para corregirlo.'),
      el('input', { type: 'search', class: 'campo', placeholder: 'Buscar trabajador', 'aria-label': 'Buscar trabajador', oninput: (ev) => { const q = normal(ev.currentTarget.value); for (const x of lista.children) x.hidden = !x.dataset.n.includes(q); } }), lista);
  }

  // Lo que falta (sin vencimiento) y ya está firmado en Prevención SST, para pasarlo de una vez
  const porPasar = ctx.puede('rrhh', 'editar') ? ver.flatMap((f) => f.est.faltan.filter((t) => !t.vence && t.fuente !== 'sst').map((t) => {
    const s = firmadoPara(t, T.firmas.get(f.id) ?? []);
    return s ? { tipo: t, firmado: s, personaId: f.id, nombre: f.completo, doc: d.rrhh.doc(f.id, t.slug) } : null;
  }).filter(Boolean)) : [];

  const cont = el('div', {});
  const pintar = () => cont.replaceChildren(estado.modo === 'A' ? tablaA() : listaC());
  const modos = [['A', 'Por trabajador'], ['C', 'Por documento']].map(([k, t]) => el('button', { type: 'button', 'aria-pressed': String(estado.modo === k), onclick: (ev) => {
    estado.modo = k; for (const b of ev.currentTarget.parentElement.children) b.setAttribute('aria-pressed', String(b === ev.currentTarget)); pintar(); } }, t));
  if (tipos.length) pintar();
  const resumen = Object.entries(ESTADOS).map(([k, [n, c]]) => { const x = ver.filter((f) => f.est.k === k).length; return x ? el('span', { class: `chip ${c}` }, `${n}: ${x}`) : null; });
  return el('div', { class: 'ficha doc-grupo acr-carpeta', id: 'acr-trabajadores' },
    el('div', { class: 'listado-cabecera' }, el('div', {}, el('h2', {}, 'Trabajadores'),
      el('p', { class: 'texto-suave texto-chico' }, nadie ? `Nadie asignado a ${nombreCli} en 30 días: se muestran los ${T.filas.length} activos. Elige quiénes van.` : `${T.losQueVan.length} ${T.losQueVan.length === 1 ? 'va' : 'van'} a ${nombreCli}.`)),
    el('div', { class: 'listado-acciones' },
      editable ? boton('Quiénes van', { icono: 'users', onclick: quienesVan }) : null,
      porPasar.length ? boton(`Pasar firmados (${porPasar.length})`, { icono: 'documento', title: 'Lo que falta y la persona ya firmó en Prevención SST, a su ficha de RRHH', onclick: () => pasarTodos(ctx, porPasar, () => ctx.refrescar()) }) : null,
      tipos.length && ver.length ? boton('ZIP', { icono: 'descargar', title: 'Carpeta por trabajador con lo que pide el cliente', onclick: (ev) => descargarZip(ctx, d, cliente, ver.map((f) => f.v), ev.currentTarget, sitioId) }) : null)),
    tipos.length ? el('div', { class: 'acr-barra-modo' }, el('div', { class: 'acr-modos', role: 'group', 'aria-label': 'Cómo verlo' }, modos), resumen,
      nadie ? null : el('button', { type: 'button', class: 'boton-enlace', onclick: () => { estado.todos = !estado.todos; ctx.refrescar(); } }, estado.todos ? 'Ver solo a los que van' : `Ver a los ${T.filas.length}`)) : null,
    tipos.length ? cont : el('div', {}, el('p', { class: 'texto-suave' }, 'Aún no se elige qué documentos pide a cada trabajador.'), editable && quePide ? boton('Qué pide', { icono: 'ajustes', onclick: quePide }) : null));
}
