// Buscar sin perder lo que se escribe (2026-12-21, reclamo de Cristopher a Enzo): varias pantallas filtran volviendo a
// armar la vista (ctx.refrescar) y el buscador nuevo quedaba sin foco: al escribir una letra se buscaba y se salía del
// campo. core/app.js anota el campo donde se escribía antes de reemplazar la misma vista y lo devuelve en la nueva,
// con lo escrito y el cursor en el mismo lugar. Si mientras cargaba se siguió escribiendo, se pasa ese texto y se avisa
// con 'input' para que la pantalla vuelva a filtrar con lo último.

const ESCRIBIBLES = new Set(['search', 'text', 'email', 'tel', 'url', 'number', '']);

export function campoEscribiendo(contenedor) {
  const a = document.activeElement;
  if (!a || !contenedor?.contains(a)) return null;
  const esTexto = a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && ESCRIBIBLES.has(a.getAttribute('type') ?? ''));
  if (!esTexto || a.closest('.modal, dialog, [role="dialog"]')) return null;
  const mismos = (sel) => [...contenedor.querySelectorAll(sel)];
  const huella = selectorDe(a);
  return {
    huella, indice: huella ? mismos(huella).indexOf(a) : -1, valor: a.value,
    inicio: safe(() => a.selectionStart), fin: safe(() => a.selectionEnd),
  };
}

export function devolverFoco(contenedor, campo) {
  if (!campo?.huella) return;
  const candidatos = [...contenedor.querySelectorAll(campo.huella)];
  const nuevo = candidatos[campo.indice] ?? (candidatos.length === 1 ? candidatos[0] : null);
  if (!nuevo || nuevo.disabled) return;
  const distinto = nuevo.value !== campo.valor;
  if (distinto) nuevo.value = campo.valor;
  nuevo.focus({ preventScroll: true });
  if (campo.inicio != null) safe(() => nuevo.setSelectionRange(campo.inicio, campo.fin ?? campo.inicio));
  if (distinto) nuevo.dispatchEvent(new Event('input', { bubbles: true }));
}

// Selector estable del campo: id, name, aria-label o placeholder (los buscadores casi siempre tienen alguno)
function selectorDe(a) {
  const tag = a.tagName.toLowerCase();
  if (a.id) return `#${CSS.escape(a.id)}`;
  for (const at of ['name', 'aria-label', 'placeholder', 'data-hz']) {
    const v = a.getAttribute(at);
    if (v) return `${tag}[${at}="${CSS.escape(v)}"]`;
  }
  const clase = [...a.classList].map((c) => `.${CSS.escape(c)}`).join('');
  return clase ? `${tag}${clase}` : null;
}

function safe(f) { try { return f(); } catch { return null; } }
