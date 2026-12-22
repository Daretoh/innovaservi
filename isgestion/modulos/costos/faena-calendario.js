// Elegir la faena de un gasto en un calendario (2026-12-21, pedido de Enzo: "más calendario, no lista"): el mes de la
// boleta en una grilla lunes a domingo; cada día muestra sus trabajos como barras en el color de su cliente
// (ope_clientes.color, el mismo del calendario de Faenas). Al tocar un día se ven sus trabajos abajo y se toca uno para
// elegirlo. Devuelve el id de la faena, '' (sin faena) o null si se cerró sin elegir.
import { el } from '../../core/ui/dom.js?v=5557880f';
import { icono } from '../../core/ui/iconos.js?v=5557880f';
import { boton } from '../../core/ui/tabla.js?v=5557880f';
import { lunesDe, sumarDias, nombreDia, hoyISO } from '../../core/ui/formato.js?v=5557880f';

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const enDia = (f, d) => f.fecha_inicio <= d && f.fecha_fin >= d && (!f.dias?.length || f.dias.includes(d));
const cliente = (f) => f.terceros?.nombre_fantasia || f.terceros?.razon_social || '';

export function elegirFaena({ faenas, colores, fecha, actual = '' }) {
  return new Promise((resolver) => {
    const hoy = hoyISO();
    let mes = fecha.slice(0, 7);   // 'aaaa-mm'
    let elegido = fecha;           // día abierto abajo
    const colorDe = (f) => colores.get(f.tercero_id) || 'var(--texto-suave)';
    const titulo = el('strong', { class: 'fcal-titulo' });
    const grilla = el('div', { class: 'fcal-grilla' });
    const delDia = el('div', { class: 'fcal-detalle' });
    const leyenda = el('div', { class: 'fcal-leyenda' });
    const terminar = (v) => { dialogo.close(); dialogo.remove(); resolver(v); };

    const pintarDetalle = () => {
      const lista = faenas.filter((f) => enDia(f, elegido));
      delDia.replaceChildren(
        el('div', { class: 'fcal-detalle-cab' }, `${nombreDia(elegido)} ${Number(elegido.slice(8))} de ${MESES[Number(elegido.slice(5, 7)) - 1]}`,
          elegido === fecha ? el('span', { class: 'chip' }, 'Fecha de la boleta') : null),
        lista.length ? el('div', { class: 'fcal-lista' }, lista.map((f) => el('button', {
          type: 'button', class: `fcal-faena${f.id === actual ? ' fcal-elegida' : ''}`, style: `--fcal:${colorDe(f)}`, onclick: () => terminar(f.id),
        }, el('span', { class: 'fcal-cliente' }, cliente(f) || 'Sin cliente'), el('span', {}, f.titulo))))
          : el('p', { class: 'texto-suave texto-chico' }, 'Ese día no hay trabajos.'));
    };

    const pintar = () => {
      const [a, m] = mes.split('-').map(Number);
      titulo.textContent = `${MESES[m - 1][0].toUpperCase()}${MESES[m - 1].slice(1)} ${a}`;
      const primero = `${mes}-01`;
      const inicio = lunesDe(primero);
      const celdas = [];
      for (let d = inicio; celdas.length < 42; d = sumarDias(d, 1)) {
        if (celdas.length >= 35 && d.slice(0, 7) !== mes) break;   // 5 semanas si alcanza
        celdas.push(d);
      }
      const delMes = new Map();   // clientes del mes para la leyenda
      grilla.replaceChildren(
        ...['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((x) => el('span', { class: 'fcal-sem' }, x)),
        ...celdas.map((d) => {
          const lista = faenas.filter((f) => enDia(f, d));
          if (d.slice(0, 7) === mes) for (const f of lista) delMes.set(cliente(f) || 'Sin cliente', colorDe(f));
          const clases = ['fcal-celda', d.slice(0, 7) !== mes ? 'fcal-fuera' : '', d === fecha ? 'fcal-boleta' : '', d === elegido ? 'fcal-abierto' : '',
            d === hoy ? 'fcal-hoy' : '', lista.some((f) => f.id === actual) ? 'fcal-tiene' : ''].filter(Boolean).join(' ');
          return el('button', { type: 'button', class: clases, 'aria-label': `${d}: ${lista.length} trabajos`, onclick: () => { elegido = d; pintar(); } },
            el('span', { class: 'fcal-num' }, String(Number(d.slice(8)))),
            el('span', { class: 'fcal-barras' }, lista.slice(0, 4).map((f) => el('i', { style: `background:${colorDe(f)}`, title: `${cliente(f)} · ${f.titulo}` })),
              lista.length > 4 ? el('b', {}, `+${lista.length - 4}`) : null));
        }));
      leyenda.replaceChildren(...[...delMes].map(([n, c]) => el('span', {}, el('i', { style: `background:${c}` }), n)));
      pintarDetalle();
    };
    const moverMes = (n) => {
      const [a, m] = mes.split('-').map(Number);
      const d = new Date(a, m - 1 + n, 1);
      mes = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      elegido = fecha.slice(0, 7) === mes ? fecha : `${mes}-01`;
      pintar();
    };

    const dialogo = el('dialog', { class: 'modal fcal-modal', 'aria-label': 'Elegir faena' },
      el('header', { class: 'modal-cabecera' }, el('h2', {}, 'Elegir faena'),
        el('button', { type: 'button', class: 'boton-icono', 'aria-label': 'Cerrar', onclick: () => terminar(null) }, icono('cerrar', { tam: 18 }))),
      el('div', { class: 'modal-cuerpo' },
        el('div', { class: 'fcal-nav' },
          el('button', { type: 'button', class: 'boton-icono', 'aria-label': 'Mes anterior', onclick: () => moverMes(-1) }, icono('volver', { tam: 18 })),
          titulo,
          el('button', { type: 'button', class: 'boton-icono', 'aria-label': 'Mes siguiente', onclick: () => moverMes(1) }, icono('derecha', { tam: 18 }))),
        grilla, leyenda, delDia),
      el('div', { class: 'modal-pie' }, boton('Sin faena (gasto general)', { onclick: () => terminar('') })));
    dialogo.addEventListener('cancel', (ev) => { ev.preventDefault(); terminar(null); });
    pintar();
    document.body.append(dialogo);
    dialogo.showModal();
  });
}
