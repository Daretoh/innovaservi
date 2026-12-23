export default {
  id: 'taller',
  nombre: 'Taller',
  version: '1.0.0',
  icono: 'auto',
  categoria: 'Operaciones',
  depende: ['nucleo', 'personas', 'terceros'],
  rubros: ['automotriz'],
  acciones: ['ver', 'crear', 'editar', 'eliminar', 'aprobar', 'exportar'],
  // Teléfono (core/movil.js): Taller y Agenda en la barra de abajo; el "+" del centro agenda un vehículo (recepción)
  movil: {
    accesos: [{ id: 'taller.tablero', label: 'Taller', icono: 'auto' }, { id: 'taller.agenda', label: 'Agenda', icono: 'calendario' }],
    accion: { label: 'Agendar vehículo', icono: 'mas', requiere: 'crear', abrir: (ctx) => import('./recepcion.js?v=9615797d').then((m) => m.recepcion(ctx)) },
  },
  menu: [
    { id: 'taller.tablero', label: 'Tablero del taller', pestana: 'Tablero', vista: () => import('./vistas/tablero.js?v=9615797d') },
    { id: 'taller.orden', label: 'Orden de trabajo', oculto: true, padre: 'taller.tablero', vista: () => import('./vistas/orden.js?v=9615797d') },
    { id: 'taller.calendario', label: 'Calendario', vista: () => import('./vistas/calendario.js?v=9615797d') },
    { id: 'taller.agenda', label: 'Agenda', vista: () => import('./vistas/agenda.js?v=9615797d'),
      contador: async (api, empresaId) => (await api.from('mkt_reservas').select('id', { count: 'exact', head: true }).eq('empresa_id', empresaId).eq('estado', 'pendiente')).count },
    { id: 'taller.cobros', label: 'Cobros', requiere: 'editar', vista: () => import('./vistas/cobros.js?v=9615797d') },
    { id: 'taller.clientes', label: 'Clientes', pestana: 'Clientes', vista: () => import('./vistas/clientes.js?v=9615797d') },
    { id: 'taller.vehiculos', label: 'Vehículos de clientes', pestana: 'Vehículos', vista: () => import('./vistas/vehiculos.js?v=9615797d') },
    { id: 'taller.vehiculo', label: 'Vehículo', oculto: true, padre: 'taller.vehiculos', vista: () => import('./vistas/vehiculo.js?v=9615797d') },
    // Certificado de instalación de láminas de control solar (Taller 024)
    { id: 'taller.certificados', label: 'Certificados de láminas', pestana: 'Certificados', icono: 'documento', vista: () => import('./vistas/certificados.js?v=9615797d') },
    { id: 'taller.certificado', label: 'Certificado de láminas', oculto: true, padre: 'taller.certificados', vista: () => import('./vistas/certificado.js?v=9615797d') },
    // Tarjeta de cliente que abre el QR (Marketing 016; la base exige taller o Marketing ver)
    { id: 'taller.tarjeta', label: 'Tarjeta de cliente', oculto: true, padre: 'taller.clientes', vista: () => import('./vistas/tarjeta.js?v=9615797d') },
    { id: 'taller.servicios', label: 'Servicios y precios', pestana: 'Servicios y precios', apartado: 'catalogo', icono: 'llave', vista: () => import('./vistas/servicios.js?v=9615797d') },
    { id: 'taller.servicio', label: 'Servicio', oculto: true, padre: 'taller.servicios', vista: () => import('./vistas/servicio.js?v=9615797d') },
  ],
  config: {
    // VB del jefe de taller (flujo comercial y taller): el operador llega hasta Terminado; Entregado solo con VB y PIN
    vb_entrega: { tipo: 'bool', etiqueta: 'Entregar solo con VB del jefe de taller (permiso aprobar y PIN)', default: false },
  },
  migraciones: ['db/001_taller.sql', 'db/002_vb.sql', 'db/003_clientes.sql', 'db/004_prioridad_manual.sql', 'db/005_por_cotizar.sql', 'db/006_catalogo_aprobar.sql', 'db/007_roles_tablet.sql', 'db/008_operador_agenda.sql', 'db/009_unir_eliminar.sql', 'db/010_unir_vehiculos.sql', 'db/011_boleta_cobro.sql', 'db/012_abonos.sql', 'db/014_pasos_quimicos.sql', 'db/015_vb_cobrada.sql', 'db/016_vb_sin_pin.sql', 'db/017_alta_limpia.sql', 'db/018_unir_vehiculos.sql', 'db/019_planificacion.sql', 'db/020_enlace_cliente.sql', 'db/021_abono_factura_pdf.sql', 'db/022_servicio_con_costos.sql', 'db/023_productos_orden.sql', 'db/024_certificado_laminas.sql'],
};
