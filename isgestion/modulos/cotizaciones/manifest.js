export default {
  id: 'cotizaciones',
  nombre: 'Cotizaciones',
  version: '1.6.0',
  icono: 'documento',
  categoria: 'Comercial',
  depende: ['nucleo', 'terceros'],
  rubros: ['todos'],
  acciones: ['ver', 'crear', 'editar', 'eliminar', 'exportar'],
  menu: [
    // Seguimiento (antes "Embudo", 2026-12-21, pedido de Enzo): primera pestaña; etapas con el monto en juego y el próximo paso de cada enviada
    { id: 'cotizaciones.embudo', label: 'Seguimiento de cotizaciones', pestana: 'Seguimiento', icono: 'grafico', vista: () => import('./vistas/embudo.js?v=a032dd16') },
    // Listado: buscar cualquier cotización (N°, cliente, patente) con su historial, costos y avance en el taller
    { id: 'cotizaciones.lista', label: 'Cotizaciones', pestana: 'Listado', vista: () => import('./vistas/lista.js?v=a032dd16') },
    { id: 'cotizaciones.editor', label: 'Cotización', oculto: true, padre: 'cotizaciones.lista', vista: () => import('./vistas/editor.js?v=a032dd16') },
    // Solicitudes de cotización que llegan del chat de la web (Cotizaciones 015): burbuja con las nuevas en el menú
    { id: 'cotizaciones.solicitudes', label: 'Solicitudes de cotización', pestana: 'Solicitudes', icono: 'chat', vista: () => import('./vistas/solicitudes.js?v=a032dd16'),
      contador: (api, empresaId) => import('./solicitudes.js?v=a032dd16').then((m) => m.contarNuevas(api, empresaId)) },
    { id: 'cotizaciones.solicitud', label: 'Solicitud', oculto: true, padre: 'cotizaciones.solicitudes', vista: () => import('./vistas/solicitud.js?v=a032dd16') },
    // Facturas va en Finanzas → Ventas y cobros (apartado finventas de Costos, 2026-11-24); sin Costos queda sola en Comercial
    { id: 'cotizaciones.oc', apartado: 'finventas', orden: 1, label: 'Facturas', icono: 'dinero', vista: () => import('./vistas/facturas.js?v=a032dd16') },
    // Bandeja (primera pestaña de Ventas y cobros): boletas de la TUU sin ligar a nada (Cotizaciones 013): se ligan a un abono o al cobro de una orden o de una cotización
    { id: 'cotizaciones.boletas', apartado: 'finventas', orden: 0, label: 'Bandeja', icono: 'documento', vista: () => import('./vistas/boletas.js?v=a032dd16') },
    { id: 'cotizaciones.precios', movil: false, label: 'Listas de precios', vista: () => import('./vistas/precios.js?v=a032dd16') },
    { id: 'cotizaciones.config', ajustes: true, label: 'Diseño de la cotización', pestana: 'Diseño', vista: () => import('./vistas/config.js?v=a032dd16') },
  ],
  config: {},
  migraciones: ['db/001_cotizaciones.sql', 'db/002_mover_lineas.sql', 'db/003_editado.sql', 'db/004_agrupar.sql', 'db/005_seguimiento.sql', 'db/006_agrupar_cotizacion.sql', 'db/007_facturas.sql', 'db/008_factura_orden.sql', 'db/009_madre.sql', 'db/010_dte.sql', 'db/011_orden_al_dia.sql', 'db/012_factura_orden_cobrada.sql', 'db/013_abonos.sql', 'db/014_quitar_lineas.sql', 'db/015_solicitudes.sql', 'db/016_contactos.sql', 'db/017_visitas_web.sql', 'db/018_seguimiento_en_linea.sql'],
};
