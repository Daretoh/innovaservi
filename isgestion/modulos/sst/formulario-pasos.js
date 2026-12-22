// Rellenar un formato del cliente desde el teléfono: los mismos campos de la hoja, en pasos con botones grandes.
// Cada campo del formato (sst_formatos.campos) dice dónde va:
//   paso, seccion  → en qué paso y bajo qué título aparece (los de la misma sección van juntos)
//   aMano          → firma o casilla que se completa en el papel: no se pregunta, se queda en blanco
//   copia          → se puede traer de otro formato ya rellenado (etapas, peligros, EPP; nunca precauciones ni personas)
//   unica          → casillas donde va una sola (ej.: Personal interno / contratista)
//   pregunta, opcion ('si' | 'no') → par de casillas SÍ / NO N/A de una misma pregunta; `sinNo`: solo SÍ / N/A
//   condicional    → la sección entera se responde solo si ese trabajo se hace
//   equis          → casilla que el cliente pide marcar con una X (ej.: Trabajos por realizar): un solo botón "Se hace"
// Un formato sin pasos se rellena sobre la hoja, como siempre. Los valores son los mismos en las dos vistas.
import { el } from '../../core/ui/dom.js?v=53b87a42';
import { icono } from '../../core/ui/iconos.js?v=53b87a42';
import { boton } from '../../core/ui/tabla.js?v=53b87a42';

export const tienePasos = (campos) => (campos ?? []).some((c) => c.paso);
const visibles = (campos) => campos.filter((c) => c.paso && !c.aMano);

// ---------- Preguntas con dos casillas ----------
export function respuesta(par, valores) {
  if (par.si && valores[par.si.id]) return 'si';
  const v = par.no && valores[par.no.id];
  if (!v) return '';
  return v === 'na' || par.si?.sinNo ? 'na' : 'no';
}
export function responder(par, r, valores) {
  for (const c of [par.si, par.no]) if (c) delete valores[c.id];
  if (r === 'si') valores[par.si.id] = 'si';
  else if (r) valores[par.no.id] = r;   // la casilla NO N/A: x = no, N = no aplica
}

// Lo que se trae de otro formato: reemplaza solo los campos que se pueden copiar
export function copiarDe(campos, origen, valores) {
  for (const c of campos) if (c.copia) { if (origen[c.id]) valores[c.id] = origen[c.id]; else delete valores[c.id]; }
}

// Cuánto texto cabe legible en la casilla de la hoja (letra de 6 puntos)
const cabe = (c) => Math.floor(c.w / 3) * Math.max(1, Math.floor(c.h / 6.9));

const botonesOpcion = (opciones, actual, alElegir, deshabilitado) => {
  const caja = el('div', { class: 'fp-opciones', role: 'group' });
  const pintar = (v) => caja.replaceChildren(...opciones.map(([k, t]) => {
    const b = el('button', { type: 'button', class: `fp-opcion fp-${k}${v === k ? ' fp-activa' : ''}`, 'aria-pressed': v === k ? 'true' : 'false', disabled: deshabilitado }, t);
    b.addEventListener('click', () => { const n = v === k ? '' : k; alElegir(n); pintar(n); });   // tocar de nuevo la quita
    return b;
  }));
  pintar(actual);
  return caja;
};

export function formularioPasos({ campos, valores, puede, guardar, cargarPersonas, copiar, terminar }) {
  const lista = visibles(campos);
  const pasos = [...new Set(lista.map((c) => c.paso))];
  const raiz = el('div', { class: 'fp' });
  let actual = 0; let personas = null;

  const poner = (c, v) => { if (v) valores[c.id] = v; else delete valores[c.id]; guardar(); };

  function texto(c) {
    const largo = c.tipo === 'multilinea';
    const t = el(largo ? 'textarea' : 'input', { class: 'fp-texto', id: `fp-${c.id}`, rows: largo ? 3 : null, disabled: !puede, autocomplete: 'off' });
    const nota = el('span', { class: 'fp-nota', hidden: true }, 'Es largo para el espacio de la hoja: se imprimirá muy chico.');
    const revisar = () => { nota.hidden = !(largo && t.value.length > cabe(c)); };
    t.value = valores[c.id] ?? ''; revisar();
    t.addEventListener('input', () => { poner(c, t.value); revisar(); });
    return el('div', { class: 'fp-campo' }, el('label', { for: `fp-${c.id}` }, c.etiqueta || 'Campo'), t, nota);
  }

  const casilla = (c) => el('div', { class: 'fp-pregunta' }, el('span', {}, c.etiqueta),
    botonesOpcion(c.equis ? [['x', 'Se hace']] : [['si', 'Sí'], ['no', 'No'], ['na', 'N/A']], valores[c.id] ?? '', (v) => poner(c, v), !puede));

  function parDe(id, cs) { const p = cs.filter((x) => x.pregunta === id); return { si: p.find((x) => x.opcion === 'si'), no: p.find((x) => x.opcion === 'no') }; }
  const pregunta = (par) => el('div', { class: 'fp-pregunta' }, el('span', {}, par.si.etiqueta),
    botonesOpcion(par.si.sinNo ? [['si', 'Sí'], ['na', 'N/A']] : [['si', 'Sí'], ['no', 'No'], ['na', 'N/A']], respuesta(par, valores), (v) => { responder(par, v, valores); guardar(); }, !puede));

  function unicas(cs) {
    const v = cs.find((c) => valores[c.id])?.id ?? '';
    return el('div', { class: 'fp-campo' }, botonesOpcion(cs.map((c) => [c.id, c.etiqueta]), v, (n) => { for (const c of cs) delete valores[c.id]; if (n) valores[n] = 'si'; guardar(); }, !puede));
  }

  function controles(cs) {
    const out = []; const hechas = new Set();
    const solas = cs.filter((c) => c.unica);
    for (const c of cs) {
      if (c.pregunta) { if (!hechas.has(c.pregunta)) { hechas.add(c.pregunta); out.push(pregunta(parDe(c.pregunta, cs))); } }
      else if (c.unica) { if (c === solas[0]) out.push(unicas(solas)); }
      else out.push(c.tipo === 'marca' ? casilla(c) : texto(c));
    }
    return out;
  }

  // Sección que solo se responde si ese trabajo se hace
  function condicional(nombre, cs) {
    const pares = [...new Set(cs.map((c) => c.pregunta).filter(Boolean))].map((id) => parDe(id, cs));
    const rs = pares.map((p) => respuesta(p, valores));
    const estado = rs.every((r) => r === 'na') ? 'no' : rs.some(Boolean) ? 'si' : '';
    const dentro = el('div', { class: 'fp-dentro', hidden: estado !== 'si' });
    if (estado === 'si') dentro.append(...controles(cs));
    const caja = botonesOpcion([['si', 'Se hace'], ['no', 'No se hace']], estado, (v) => {
      if (v === 'no') { for (const c of cs) delete valores[c.id]; pares.forEach((p) => responder(p, 'na', valores)); guardar(); }
      else if (pares.every((p) => respuesta(p, valores) === 'na')) { pares.forEach((p) => responder(p, '', valores)); guardar(); }
      dentro.hidden = v !== 'si'; dentro.replaceChildren(...(v === 'si' ? controles(cs) : []));
    }, !puede);
    return el('section', { class: 'ficha fp-seccion' }, el('div', { class: 'fp-pregunta fp-titulo' }, el('strong', {}, nombre), caja), dentro);
  }

  // Trabajadores: nombre (con buscador) y RUT; las filas vacías no se muestran
  function trabajadores(cs) {
    const filas = cs.filter((c) => /^trab_nombre_/.test(c.dato ?? '')).map((c) => ({ nombre: c, rut: cs.find((x) => x.dato === c.dato.replace('nombre', 'rut')) }));
    const otros = cs.filter((c) => !/^trab_/.test(c.dato ?? ''));
    const caja = el('div', { class: 'fp-gente' }); const idLista = 'fp-personas';
    const opciones = el('datalist', { id: idLista });
    const abiertas = new Set(filas.filter((f) => valores[f.nombre.id]));
    const pintar = () => {
      caja.replaceChildren(...filas.filter((f) => abiertas.has(f)).map((f) => {
        const n = el('input', { class: 'fp-texto', list: idLista, placeholder: 'Nombre', 'aria-label': 'Nombre', disabled: !puede, autocomplete: 'off' });
        const r = f.rut ? el('input', { class: 'fp-texto', placeholder: 'RUT', 'aria-label': 'RUT', disabled: !puede, autocomplete: 'off' }) : null;
        n.value = valores[f.nombre.id] ?? ''; if (r) r.value = valores[f.rut.id] ?? '';
        const tomar = () => {
          poner(f.nombre, n.value.trim());
          const p = (personas ?? []).find((x) => x.nombre === n.value.trim());
          if (p && r) { r.value = p.rut; poner(f.rut, p.rut); }
        };
        n.addEventListener('input', tomar); n.addEventListener('change', tomar);
        r?.addEventListener('input', () => poner(f.rut, r.value.trim()));
        const quitar = el('button', { type: 'button', class: 'boton-icono', 'aria-label': `Quitar ${n.value || 'trabajador'}`, disabled: !puede, onclick: () => { poner(f.nombre, ''); if (f.rut) poner(f.rut, ''); abiertas.delete(f); pintar(); } }, icono('cerrar', { tam: 18 }));
        return el('div', { class: 'fp-persona' }, el('div', { class: 'fp-persona-datos' }, n, r), quitar);
      }));
      const libre = filas.find((f) => !abiertas.has(f));
      if (puede && libre) caja.append(boton('Agregar trabajador', { icono: 'mas', onclick: () => { abiertas.add(libre); pintar(); [...caja.querySelectorAll('input')].filter((i) => !i.value && i.placeholder === 'Nombre').at(-1)?.focus(); } }));
      else if (puede) caja.append(el('p', { class: 'texto-suave texto-chico' }, `La hoja tiene ${filas.length} espacios.`));
    };
    pintar();
    (personas ? Promise.resolve(personas) : cargarPersonas()).then((ps) => { personas = ps; opciones.replaceChildren(...ps.map((p) => el('option', { value: p.nombre }, p.rut))); }).catch(() => {});
    return [el('section', { class: 'ficha fp-seccion' }, el('p', { class: 'texto-suave texto-chico' }, 'Puedes dejarlo en blanco y anotarlos en el papel. Las firmas van a mano.'), caja, opciones), otros.length ? el('section', { class: 'ficha fp-seccion' }, controles(otros)) : null].filter(Boolean);
  }

  function contenido(paso) {
    const cs = lista.filter((c) => c.paso === paso);
    if (cs.some((c) => /^trab_nombre_/.test(c.dato ?? ''))) return trabajadores(cs);
    const grupos = new Map();
    for (const c of cs) { const k = c.seccion ?? ''; if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(c); }
    return [...grupos.entries()].map(([k, g]) => g.some((c) => c.condicional) ? condicional(k, g)
      : el('section', { class: 'ficha fp-seccion' }, k ? el('h2', {}, k) : null, controles(g)));
  }

  function pintar(subir = false) {
    const paso = pasos[actual]; const ultimo = actual === pasos.length - 1;
    const ir = (i) => { actual = i; pintar(true); };
    const elegir = el('select', { class: 'campo', 'data-nativo': '', 'aria-label': 'Ir a un paso' }, pasos.map((p, i) => el('option', { value: i, selected: i === actual }, `${i + 1}. ${p}`)));
    elegir.addEventListener('change', () => ir(Number(elegir.value)));
    raiz.replaceChildren(...[
      el('div', { class: 'fp-cabeza' }, el('div', { class: 'fp-barra', 'aria-hidden': 'true' }, pasos.map((_, i) => el('i', { class: i <= actual ? 'fp-hecho' : '' }))),
        el('span', { class: 'texto-suave texto-chico' }, `Paso ${actual + 1} de ${pasos.length}`), elegir),
      puede && lista.some((c) => c.paso === paso && c.copia) ? boton('Copiar de una anterior', { icono: 'documento', onclick: () => copiar(() => pintar()) }) : null,
      ...contenido(paso),
      el('div', { class: 'fp-pie' },
        actual ? boton('Atrás', { onclick: () => ir(actual - 1) }) : null,
        ultimo ? null : boton('Siguiente', { tipo: 'primario', onclick: () => ir(actual + 1) }),
        ultimo ? boton('Generar PDF', { icono: 'documento', tipo: 'primario', onclick: (ev) => terminar(ev.currentTarget) }) : null)].filter(Boolean));
    if (subir) raiz.scrollIntoView({ block: 'start' });
  }
  pintar();
  raiz.repintar = () => pintar();
  return raiz;
}
