export default {
  id: 'sst',
  nombre: 'Prevención SST',
  version: '1.0.0',
  icono: 'escudo',
  categoria: 'Operaciones',
  depende: ['nucleo', 'personas', 'terceros'],
  rubros: ['todos'],
  acciones: ['ver', 'crear', 'editar', 'eliminar', 'exportar'],
  // Orden de Enzo (2026-11-26: Documentos preventivos primero, antes 2026-11-24): Preventivos, Entregas, En terreno (lo que lleva cada faena), Salidas médicas y al final la
  // estadística. Accidentes e Informe mensual se ocultan por empresa donde no se usan (en Innova, Salidas médicas los cubre).
  // Teléfono: Salida médica en el "+" (2026-12-30, Enzo). Solo con permiso de crear en SST: son datos de salud
  movil: { extra: [{ label: 'Salida médica', icono: 'alerta', requiere: ['sst', 'crear'], ruta: 'sst.salidas', abrir: async (ctx) => {
    const [{ formularioSalida, estilosSalidas }, { cargarPersonas }] = await Promise.all([import('./salida.js?v=7f2b42c5'), import('./datos.js?v=7f2b42c5')]);
    estilosSalidas(); await formularioSalida(ctx, null, await cargarPersonas(ctx, { todas: true }));
  } }] },
  menu: [
    { id: 'sst.documentos', label: 'Documentos preventivos', pestana: 'Documentos preventivos', vista: () => import('./vistas/documentos.js?v=7f2b42c5') },
    { id: 'sst.cargos', label: 'Documentos por cargo', oculto: true, padre: 'sst.documentos', icono: 'users', vista: () => import('./vistas/cargos.js?v=7f2b42c5') },
    { id: 'sst.editar', label: 'Editar documento', oculto: true, padre: 'sst.documentos', icono: 'editar', vista: () => import('./vistas/editar.js?v=7f2b42c5') },
    { id: 'sst.entregas', label: 'Registros de entrega', pestana: 'Entregas', vista: () => import('./vistas/entregas.js?v=7f2b42c5') },
    { id: 'sst.entrega', label: 'Registro de entrega', oculto: true, padre: 'sst.entregas', vista: () => import('./vistas/entrega.js?v=7f2b42c5') },
    { id: 'sst.lote', label: 'Entrega', oculto: true, padre: 'sst.entregas', vista: () => import('./vistas/lote.js?v=7f2b42c5') },
    // Una sola pantalla para la cuadrilla (2026-12-29): charlas, AST y permisos, formatos y la carga de cada faena. Misma ruta de
    // siempre (sst.formatos?id= rellena un formato); sst.terreno queda para los enlaces guardados
    { id: 'sst.formatos', label: 'Documentos de terreno', pestana: 'Documentos de terreno', icono: 'camion', vista: () => import('./vistas/formatos.js?v=7f2b42c5') },
    { id: 'sst.terreno', label: 'Documentos de terreno', oculto: true, padre: 'sst.formatos', icono: 'camion', vista: () => import('./vistas/terreno.js?v=7f2b42c5') },
    { id: 'sst.salidas', label: 'Salidas médicas', vista: () => import('./vistas/salidas.js?v=7f2b42c5') },
    { id: 'sst.salida', label: 'Salida médica', oculto: true, padre: 'sst.salidas', icono: 'carpeta', vista: () => import('./vistas/salida.js?v=7f2b42c5') },
    { id: 'sst.accidentes', label: 'Accidentes e incidentes', pestana: 'Accidentes', vista: () => import('./vistas/accidentes.js?v=7f2b42c5') },
    { id: 'sst.accidente', label: 'Accidente', oculto: true, padre: 'sst.accidentes', vista: () => import('./vistas/accidente.js?v=7f2b42c5') },
    { id: 'sst.informes', label: 'Informe mensual de accidentes', pestana: 'Informe mensual', vista: () => import('./vistas/informes.js?v=7f2b42c5') },
    // Datos del representante y la prevencionista con sus firmas: los mismos de los documentos (gen_config)
    { id: 'sst.config', ajustes: true, label: 'Datos y firmas', icono: 'ajustes', vista: () => import('../documentos/vistas/config.js?v=7f2b42c5') },
    { id: 'sst.mandantes', ajustes: true, label: 'Mandantes del informe mensual', oculto: true, padre: 'sst.informes', vista: () => import('./vistas/config.js?v=7f2b42c5') },
    { id: 'sst.estadistica', movil: false, label: 'Estadística de accidentabilidad', pestana: 'Estadística', icono: 'grafico', vista: () => import('./vistas/estadistica.js?v=7f2b42c5') },
  ],
  config: {
    // Núcleo 035: la IA revisa la última versión en PDF de cada documento preventivo (gasta crédito de IA; tope en la Consola)
    revision_ia: { tipo: 'bool', etiqueta: 'Revisión de documentos con IA', default: false },
  },
  migraciones: ['db/001_sst.sql', 'db/002_documentos.sql', 'db/003_estadistica.sql', 'db/004_revisiones_ia.sql', 'db/005_documentos_entrega.sql', 'db/006_lote_acreditacion.sql', 'db/007_documento_editable.sql', 'db/008_categorias.sql', 'db/009_formatos_cliente.sql', 'db/010_documentos_por_cargo.sql', 'db/011_horario_capacitacion.sql', 'db/012_codigo_correlativo.sql', 'db/013_referencias_ia.sql', 'db/014_varias_faenas.sql', 'db/015_evaluacion_respondida.sql', 'db/016_cerrar_y_eliminar.sql', 'db/017_carpeta_salidas.sql', 'db/018_estadistica_salidas.sql', 'db/019_charlas.sql'],
};
