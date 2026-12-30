// Charla propia (2026-12-30, pedido de Enzo): se escribe a mano o se le cuenta a la IA de qué se quiere hablar, y con otra
// frase se cambia. También parte de una charla ya hecha ("Cambiarle algo"). El texto es simple para el teléfono: una línea
// terminada en ":" es un título y una que parte con "-" es un punto. Lo escrito queda en el teléfono hasta registrarla.
import { el } from '../../core/ui/dom.js?v=6346950a';
import { boton } from '../../core/ui/tabla.js?v=6346950a';
import { avisar } from '../../core/ui/aviso.js?v=6346950a';
import { datosDeFaena } from '../sst/formatos.js?v=6346950a';

const clave = (ctx) => `isg.charla.propia.${ctx.empresa.id}.${ctx.usuario.id}`;
const leerBorrador = (ctx) => { try { return JSON.parse(localStorage.getItem(clave(ctx))) ?? null; } catch { return null; } };
const guardarBorrador = (ctx, d) => { try { localStorage.setItem(clave(ctx), JSON.stringify(d)); } catch { /* sin espacio: sigue en pantalla */ } };
export const borrarBorrador = (ctx) => { try { localStorage.removeItem(clave(ctx)); } catch { /* da igual */ } };
export const hayBorrador = (ctx) => leerBorrador(ctx);

// Texto simple → secciones (las mismas de Documentos preventivos, para que el PDF salga igual)
export function aSecciones(texto) {
  const partes = [];
  const actual = () => partes.at(-1) ?? partes[partes.push({ titulo: 'Contenido', bloques: [] }) - 1];
  for (const linea of String(texto ?? '').split(/\r?\n/)) {
    const t = linea.trim();
    if (!t) continue;
    const punto = t.match(/^[-•*]\s*(.+)$/);
    if (punto) {
      const u = actual().bloques.at(-1);
      if (u?.tipo === 'lista') u.items.push(punto[1]); else actual().bloques.push({ tipo: 'lista', items: [punto[1]] });
    } else if (/:$/.test(t) && t.length <= 60) partes.push({ titulo: t.slice(0, -1).trim(), bloques: [] });
    else actual().bloques.push({ tipo: 'parrafo', texto: t });
  }
  // Un título sin nada debajo no se pierde: queda como texto
  return partes.map((p) => (p.bloques.length ? p : { ...p, bloques: [{ tipo: 'parrafo', texto: '—' }] }));
}
// …y de vuelta, para partir de una charla ya hecha
export const aTexto = (secciones) => (secciones ?? []).map((s) => [`${String(s.titulo ?? '').replace(/^\s*\d+(\.\d+)*[.)]?\s*/, '').replace(/:$/, '') || 'Contenido'}:`,
  ...(s.bloques ?? []).flatMap((b) => (b.items?.length ? b.items.map((x) => `- ${x}`) : b.filas?.length ? b.filas.map((f) => `- ${f.join(' · ')}`) : b.tipo === 'firmas' ? [] : [b.texto ?? ''])).filter(Boolean)].join('\n')).join('\n\n');

export const charlaPropia = ({ tema, texto }) => ({ v: 'propia', propia: true, tema, texto, Q: { t: tema, codigo: '', version: '1', fecha: '', sub: 'Charla del día', secciones: aSecciones(texto) } });

async function pedirCharla(ctx, cuerpo) {
  const { data, error } = await ctx.api.functions.invoke('charla-ia', { body: { empresa_id: ctx.empresa.id, ...cuerpo } });
  if (!error) return data;
  let j = null; try { j = await error.context?.json?.(); } catch { /* sin cuerpo */ }
  throw new Error(j?.error || 'No hubo respuesta de la IA. Revisa la señal o escríbela a mano.');
}

// base: { tema, texto } para partir de otra · abrirVentana: la de charlas.js · seguir(charla): leerla y registrarla
export function escribirCharla(ctx, { faena, base = null, abrirVentana, seguir }) {
  const d = base ?? leerBorrador(ctx) ?? { tema: '', texto: '' };
  const pedidos = [];
  let anterior = null, datosFaena = null, ocupado = false;
  const pedido = el('textarea', { class: 'campo', rows: 3, maxlength: 1500, id: 'chp-pedido' });
  const etqPedido = el('label', { for: 'chp-pedido' });
  const btn = boton('Escribirla', { icono: 'brillo', tipo: 'primario', onclick: () => pedir() });
  const respuesta = el('p', { class: 'texto-chico chp-respuesta', role: 'status', hidden: true });
  const deshacer = boton('Volver a la de antes', { icono: 'deshacer', onclick: () => { [tema.value, texto.value] = anterior; anterior = null; cambio(); respuesta.hidden = true; } });
  const tema = el('input', { class: 'campo', id: 'chp-tema', maxlength: 120, value: d.tema, placeholder: 'Ej: Escaleras mojadas' });
  const texto = el('textarea', { class: 'campo chp-texto', id: 'chp-texto', rows: 12, maxlength: 8000, placeholder: 'Qué puede pasar:\nEscribe aquí…\n\nQué vamos a hacer:\n- Primer cuidado\n- Segundo cuidado' });
  texto.value = d.texto;
  const pintar = () => {
    const hay = !!texto.value.trim();
    etqPedido.textContent = hay ? '¿Qué le cambio?' : '¿De qué quieres hablar?';
    pedido.placeholder = hay ? 'Ej: más corta, y agrega lo del arnés' : 'Cuéntalo como te salga. Ej: ayer casi se cae uno por la escalera mojada, quiero recordar los tres apoyos';
    btn.lastChild.textContent = ocupado ? 'Escribiendo…' : hay ? 'Cambiarla' : 'Escribirla';
    btn.disabled = ocupado; tema.readOnly = texto.readOnly = ocupado; deshacer.hidden = !anterior || ocupado;
  };
  const cambio = () => { guardarBorrador(ctx, { tema: tema.value, texto: texto.value }); pintar(); };
  tema.addEventListener('input', cambio); texto.addEventListener('input', cambio);
  async function pedir() {
    const p = pedido.value.trim();
    if (ocupado) return;
    if (p.length < 4) { pedido.focus(); return avisar('Cuenta de qué quieres hablar.', 'error'); }
    ocupado = true; pintar();
    respuesta.hidden = false; respuesta.classList.remove('chp-error'); respuesta.textContent = 'La IA está escribiendo. Demora unos segundos.';
    try {
      if (faena?.faenaId && !datosFaena) datosFaena = await datosDeFaena(ctx, faena.faenaId, faena.fecha).catch(() => null);
      const antes = [tema.value, texto.value];
      const r = await pedirCharla(ctx, { pedido: p, pedidos, actual: texto.value.trim() ? { tema: tema.value, texto: texto.value } : null,
        faena: datosFaena ? { trabajo: datosFaena.descripcion, cliente: datosFaena.cliente, lugar: datosFaena.lugar } : null });
      tema.value = r.tema; texto.value = r.texto; pedidos.push(p); pedido.value = '';
      if (antes[1].trim()) anterior = antes;
      respuesta.textContent = r.respuesta || 'Lista. Léela antes de darla.';
    } catch (e) { respuesta.classList.add('chp-error'); respuesta.textContent = e.message; }
    ocupado = false; cambio();
  }
  const listo = () => {
    if (ocupado) return;
    if (!tema.value.trim()) { tema.focus(); return avisar('Ponle un tema a la charla.', 'error'); }
    if (texto.value.trim().length < 20) { texto.focus(); return avisar('Escribe la charla o pídesela a la IA.', 'error'); }
    cerrar(); seguir(charlaPropia({ tema: tema.value.trim(), texto: texto.value.trim() }));
  };
  const limpiar = boton('Borrar', { icono: 'basura', onclick: () => { anterior = [tema.value, texto.value]; tema.value = texto.value = ''; cambio(); borrarBorrador(ctx); } });
  const cerrar = abrirVentana('Charla propia', [
    el('div', { class: 'chp-ia' }, etqPedido, pedido, el('div', { class: 'chp-botones' }, btn, deshacer), respuesta),
    el('p', { class: 'texto-suave texto-chico' }, 'O escríbela tú mismo. Un título termina en dos puntos y cada cuidado parte con un guion.'),
    el('div', { class: 'form-fila' }, el('label', { for: 'chp-tema' }, 'Tema'), tema),
    el('div', { class: 'form-fila' }, el('label', { for: 'chp-texto' }, 'La charla'), texto),
  ], [limpiar, boton('Leerla', { icono: 'check', tipo: 'primario', onclick: listo })]);
  // Si parte de otra charla y había una a medias, esa no se pierde: vuelve con el botón
  const previo = base ? leerBorrador(ctx) : null;
  if (previo?.texto?.trim() && previo.texto !== base.texto) anterior = [previo.tema, previo.texto];
  if (base) cambio(); else pintar();
}
