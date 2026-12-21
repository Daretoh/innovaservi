// Elegir la faena de un gasto en un calendario (2026-12-21, pedido de Enzo): la semana de la boleta con los trabajos de
// cada día en el color de su cliente (ope_clientes.color, el mismo del calendario de Faenas). Se mueve por semanas y
// se toca un trabajo para elegirlo. Devuelve el id de la faena, '' (sin faena) o null si se cerró sin elegir.
import { el } from '../../core/ui/dom.js?v=41678fd';
import { icono } from '../../core/ui/iconos.js?v=41678fd';
import { boton } from '../../core/ui/tabla.js?v=41678fd';
import { lunesDe, sumarDias, numSemana, nombreDia } from '../../core/ui/formato.js?v=41678fd';

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const diaCorto = (d) => `${Number(d.slice(8))} ${MESES[Number(d.slice(5, 7)) - 1]}`;
const enDia = (f, d) => f.fecha_inicio <= d && f.fecha_fin >= d && (!f.dias?.length || f.dias.includes(d));
const cliente = (f) => f.terceros?.nombre_fantasia || f.terceros?.razon_social || '';

export function elegirFaena({ faenas, colores, fecha, actual = '' }) {
  return new Promise((resolver) => {
    let lunes = lunesDe(fecha);
    const cuerpo = el('div', { class: 'fcal' });
    const titulo = el('strong', {});
    const terminar = (v) => { dialogo.close(); dialogo.remove(); resolver(v); };
    const pintar = () => {
      const dias = Array.from({ length: 7 }, (_, i) => sumarDias(lunes, i));
      titulo.textContent = `Semana ${numSemana(lunes)} · ${diaCorto(dias[0])} al ${diaCorto(dias[6])}`;
      cuerpo.replaceChildren(...dias.map((d) => {
        const lista = faenas.filter((f) => enDia(f, d));
        return el('div', { class: `fcal-dia${d === fecha ? ' fcal-boleta' : ''}${lista.length ? '' : ' fcal-vacio'}` },
          el('div', { class: 'fcal-cab' }, el('span', {}, nombreDia(d)), el('b', {}, diaCorto(d)), d === fecha ? el('span', { class: 'chip' }, 'Boleta') : null),
          lista.length ? el('div', { class: 'fcal-lista' }, lista.map((f) => el('button', {
            type: 'button', class: `fcal-faena${f.id === actual ? ' fcal-elegida' : ''}`,
            style: `--fcal:${colores.get(f.tercero_id) || 'var(--texto-suave)'}`, onclick: () => terminar(f.id),
          }, el('span', { class: 'fcal-cliente' }, cliente(f) || 'Sin cliente'), el('span', {}, f.titulo)))) : el('span', { class: 'texto-suave texto-chico' }, 'Sin trabajos'));
      }));
    };
    const dialogo = el('dialog', { class: 'modal fcal-modal', 'aria-label': 'Elegir faena' },
      el('header', { class: 'modal-cabecera' }, el('h2', {}, 'Elegir faena'),
        el('button', { type: 'button', class: 'boton-icono', 'aria-label': 'Cerrar', onclick: () => terminar(null) }, icono('cerrar', { tam: 18 }))),
      el('div', { class: 'modal-cuerpo' },
        el('div', { class: 'fcal-nav' },
          el('button', { type: 'button', class: 'boton-icono', 'aria-label': 'Semana anterior', onclick: () => { lunes = sumarDias(lunes, -7); pintar(); } }, icono('volver', { tam: 18 })),
          titulo,
          el('button', { type: 'button', class: 'boton-icono', 'aria-label': 'Semana siguiente', onclick: () => { lunes = sumarDias(lunes, 7); pintar(); } }, icono('derecha', { tam: 18 }))),
        cuerpo),
      el('div', { class: 'modal-pie' }, boton('Sin faena (gasto general)', { onclick: () => terminar('') })));
    dialogo.addEventListener('cancel', (ev) => { ev.preventDefault(); terminar(null); });
    pintar();
    document.body.append(dialogo);
    dialogo.showModal();
    dialogo.querySelector('.fcal-boleta')?.scrollIntoView({ block: 'nearest' });
  });
}
