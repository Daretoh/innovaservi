// Certificados de láminas (Taller 024): los hechos, para corregirlos o volver a imprimirlos.
import { el } from '../../../core/ui/dom.js?v=9615797d';
import { listado, boton } from '../../../core/ui/tabla.js?v=9615797d';
import { fechaLarga } from '../../../core/ui/formato.js?v=9615797d';

export default async function vista(ctx) {
  const { data, error } = await ctx.api.from('tal_certificados').select('id, patente, fecha, datos, tal_ordenes(numero)')
    .eq('empresa_id', ctx.empresa.id).eq('es_base', false).is('deleted_at', null).order('created_at', { ascending: false }).limit(1000);
  if (error) throw error;
  const abrir = (x) => { location.hash = ctx.ruta('taller.certificado', x ? { id: x.id } : {}); };
  return listado({
    titulo: 'Certificados de láminas',
    filas: data,
    vacio: 'Aún no hay certificados.',
    alFila: abrir,
    acciones: ctx.puede('taller', 'editar') ? [boton('Nuevo certificado', { icono: 'mas', tipo: 'primario', onclick: () => abrir() })] : [],
    columnas: [
      { titulo: 'Patente', valor: (x) => el('strong', {}, x.patente || 'En blanco') },
      { titulo: 'Vehículo', valor: (x) => [x.datos.marca, x.datos.modelo].filter(Boolean).join(' ') },
      { titulo: 'Instalación', valor: (x) => (x.fecha ? fechaLarga(x.fecha) : 'Sin fecha') },
      { titulo: 'Instalador', valor: (x) => x.datos.instalador ?? '' },
      { titulo: 'Orden', valor: (x) => (x.tal_ordenes ? `N° ${x.tal_ordenes.numero}` : '') },
    ],
  });
}
