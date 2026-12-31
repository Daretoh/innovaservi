export default {
  id: 'ope',
  nombre: 'Faenas y planificación',
  version: '1.0.0',
  icono: 'calendario',
  categoria: 'Operaciones',
  depende: ['nucleo', 'personas', 'terceros', 'asistencia'],
  rubros: ['servicios'],
  acciones: ['ver', 'crear', 'editar', 'eliminar', 'exportar'],
  // El Calendario va como opción propia del menú (como en InnovaGestión), antes de Faenas y planificación
  // Teléfono (core/movil.js): el "+" de la barra abre sus opciones: Tarea, Asistencia y Faena (en ese orden)
  movil: {
    // Bitácora y Calendario (2026-12-30, Enzo): Reportes salió de la barra, sus fotos son un paso de cada faena en la
    // Bitácora; queda de reserva para quien no tiene Bitácora
    accesos: [{ id: 'marcaje.mias', label: 'Bitácora', icono: 'lapiz' },
      { id: 'ope.calendario', label: 'Calendario', icono: 'calendario' }, { id: 'reportes.lista', label: 'Reportes', icono: 'camara' }],
    accion: { label: 'Agregar', icono: 'mas', opciones: [
      { label: 'Tarea', icono: 'check', requiere: ['tareas', 'crear'], ruta: 'tareas.lista', abrir: (ctx) => import('./movil.js?v=7d2b38ad').then((m) => m.nuevaTareaMovil(ctx)) },
      { label: 'Asistencia', icono: 'reloj', requiere: ['asistencia', 'crear'], ruta: 'asistencia.horas', abrir: (ctx) => import('./movil.js?v=7d2b38ad').then((m) => m.registrarHoras(ctx)) },
      { label: 'Faena', icono: 'calendario', requiere: ['ope', 'crear'], ruta: 'ope.calendario', abrir: (ctx) => import('./movil.js?v=7d2b38ad').then((m) => m.nuevaFaena(ctx)) },
    ] },
  },
  apartados: { calendario: { label: 'Calendario', icono: 'calendario' } },
  menu: [
    { id: 'ope.calendario', label: 'Calendario', apartado: 'calendario', vista: () => import('./vistas/calendario.js?v=7d2b38ad') },
    { id: 'ope.planificacion', label: 'Planificación semanal', pestana: 'Planificación', vista: () => import('./vistas/planificacion.js?v=7d2b38ad') },
    { id: 'ope.plan', label: 'Planificar faena', oculto: true, padre: 'ope.planificacion', vista: () => import('./vistas/plan.js?v=7d2b38ad') },
    { id: 'ope.matrices', movil: false, label: 'Matriz de trabajos', pestana: 'Matriz', vista: () => import('./vistas/matrices.js?v=7d2b38ad') },
    { id: 'ope.clientes', ajustes: true, label: 'Clientes y sitios', vista: () => import('./vistas/clientes.js?v=7d2b38ad') },
    { id: 'ope.roles', ajustes: true, label: 'Roles operativos', pestana: 'Roles', vista: () => import('./vistas/roles.js?v=7d2b38ad') },
  ],
  config: {
    // Alerta de inasistencia (Faenas 011): minutos después del inicio de la faena para avisar al supervisor, al capataz y
    // a quien edita Faenas que un planificado no marcó entrada ni tiene horas. 0 = apagada.
    alerta_inasistencia: { tipo: 'number', etiqueta: 'Avisar si un planificado no marca entrada (minutos después del inicio; 0 = no avisar)', default: 0 },
  },
  migraciones: ['db/001_ope.sql', 'db/002_matriz_preparacion.sql', 'db/003_planificacion.sql', 'db/004_dias_obs.sql', 'db/005_serie_editable.sql', 'db/006_carpeta_terreno.sql', 'db/007_documentos_terreno.sql', 'db/008_capataz.sql', 'db/009_matriz_guardar.sql', 'db/010_ast_predeterminado.sql', 'db/011_inasistencia_geocerca.sql', 'db/012_mover_dia.sql', 'db/013_geo_search_path.sql', 'db/014_juntar.sql', 'db/015_link_vence.sql', 'db/017_seguridad_plan.sql'],
};
