export default {
  id: 'costos',
  nombre: 'Costos y gastos',
  version: '1.3.0',
  icono: 'dinero',
  categoria: 'Finanzas',
  depende: ['nucleo', 'terceros'],
  rubros: ['todos'],
  acciones: ['ver', 'crear', 'editar', 'eliminar', 'aprobar', 'exportar'],
  // Teléfono: "Escanear" en el abanico del "+": cámara → se sube a la Bandeja y se carga al tiro (lector corto)
  movil: {
    // unir (2026-11-17): también junto a un "+" de una sola acción, como "Agendar vehículo" del taller (Administrativa de
    // Performance: taller.crear y costos.crear). Quien no puede crear en Costos no la ve.
    extra: [{ label: 'Escanear', icono: 'camara', requiere: ['costos', 'crear'], ruta: 'costos.bandeja', unir: true, abrir: (ctx) => import('./vistas/bandeja.js?v=53b87a42').then((m) => m.escanearABandeja(ctx)) }],
  },
  // Orden de Finanzas (2026-11-24, pedido de Enzo), separado como el SII:
  // - Compras y gastos (este módulo): todo entra por la Bandeja → queda en Gastos → se sigue a los proveedores que
  //   importan → Recurrentes y Estadísticas. Flujo de caja y Balance pasaron al Grupo (Caja del grupo): aquí quedan
  //   como pantallas ocultas, que abre esa vista para anotar saldos y deudas.
  // - Ventas y cobros (apartado `finventas`): Facturas (de Cotizaciones, orden 1; arriba trae las ventas del SII por registrar)
  //   y Otros ingresos.
  // - Estadísticas (apartado `finest`): Gastos (este módulo), Ventas y Comparación (Resultados, quien lo ve).
  // - Cierre y SII (apartado `finsii`): Cierre de mes guiado y Cuadre SII (compras y ventas del mes contra el SII).
  etiqueta: 'Compras y gastos',
  // Quien tiene costos.crear sin 'ver' (Costos 028, ej.: Ignacio, Capataz de Innova) escanea y carga sus boletas y ve solo
  // lo suyo: la Bandeja (sus documentos), el lector y la ficha de sus gastos
  cargaSinVer: ['costos.bandeja', 'costos.lector', 'costos.registro'],
  apartados: { finventas: { label: 'Ventas y cobros', icono: 'documento' }, finest: { label: 'Estadísticas', icono: 'grafico' }, finsii: { label: 'Cierre y SII', icono: 'candado' } },
  menu: [
    { id: 'costos.bandeja', label: 'Bandeja de compras', pestana: 'Bandeja', icono: 'lista', vista: () => import('./vistas/bandeja.js?v=53b87a42'),
      contador: async (api, empresaId) => (await api.from('fin_bandeja').select('id', { count: 'exact', head: true }).eq('empresa_id', empresaId).eq('estado', 'pendiente')).count },
    { id: 'costos.registros', label: 'Gastos', pestana: 'Gastos', vista: () => import('./vistas/registros.js?v=53b87a42') },
    { id: 'costos.registro', label: 'Registro', oculto: true, padre: 'costos.registros', compartida: true, vista: () => import('./vistas/registro.js?v=53b87a42') },
    { id: 'costos.pagos', label: 'Proveedores y cuentas', pestana: 'Proveedores', icono: 'users', vista: () => import('./vistas/pagos.js?v=53b87a42') },
    { id: 'costos.cuenta', label: 'Cuenta del proveedor', oculto: true, padre: 'costos.pagos', vista: () => import('./vistas/cuenta.js?v=53b87a42') },
    // Vale de entrega de material del taller a un contratista con cuenta (Costos 016)
    { id: 'costos.vale', label: 'Vale de material', oculto: true, padre: 'costos.pagos', vista: () => import('./vistas/vale.js?v=53b87a42') },
    { id: 'costos.proveedores', ajustes: true, oculto: true, padre: 'costos.pagos', label: 'Todos los proveedores', vista: () => import('./vistas/proveedores.js?v=53b87a42') },
    { id: 'costos.recurrentes', ajustes: true, label: 'Recurrentes', pestana: 'Recurrentes', vista: () => import('./vistas/recurrentes.js?v=53b87a42') },
    { id: 'costos.config', ajustes: true, label: 'Categorías y centros', pestana: 'Categorías', vista: () => import('./vistas/config.js?v=53b87a42') },
    // Las ventas del SII por registrar ya salen arriba en Facturas: esta ruta (antes pestaña Ventas de la Bandeja) lleva allá
    { id: 'costos.ventas', oculto: true, padre: 'costos.ingresos', compartida: true, label: 'Ventas por registrar', vista: () => import('./vistas/bandeja.js?v=53b87a42').then((m) => ({ default: m.vistaVentas })) },
    { id: 'costos.ingresos', apartado: 'finventas', orden: 3, label: 'Otros ingresos', pestana: 'Otros ingresos', icono: 'dinero', vista: () => import('./vistas/ingresos.js?v=53b87a42') },
    // Estadísticas: opción propia de Finanzas (apartado finest) con Gastos, y Ventas y Comparación de Resultados
    { id: 'costos.estadisticas', movil: false, apartado: 'finest', orden: 1, label: 'Estadísticas de gastos', pestana: 'Gastos', icono: 'grafico', vista: () => import('./vistas/estadisticas.js?v=53b87a42') },
    // Costo por faena (2026-12-14): mano de obra (como Remuneraciones → Mano de obra) + compras y gastos ligados a la faena
    { id: 'costos.faenas', movil: false, apartado: 'finest', orden: 4, label: 'Costo por faena', pestana: 'Por faena', icono: 'grafico', vista: () => import('./vistas/faenas.js?v=53b87a42') },
    { id: 'costos.faena', label: 'Costo de una faena', oculto: true, padre: 'costos.faenas', vista: () => import('./vistas/faena.js?v=53b87a42') },
    // Cierre de mes guiado (2026-12-14): bandeja, SII, recurrentes, pagos y respaldo en verde o rojo; cerrar (fin_cierres) y Excel para la contadora
    { id: 'costos.cierre', movil: false, apartado: 'finsii', orden: 1, label: 'Cierre de mes', pestana: 'Cierre de mes', icono: 'candado', vista: () => import('./vistas/cierre.js?v=53b87a42') },
    // Cuadre con el SII (OpenFactura, Núcleo 021): RCV y diferencias documento a documento; costos.aprobar
    { id: 'costos.sii', movil: false, apartado: 'finsii', orden: 2, label: 'Cuadre SII', pestana: 'Cuadre SII', icono: 'escudo', vista: () => import('./vistas/sii.js?v=53b87a42') },
    // Cartola del banco y conciliación (2026-12-14, Costos 022)
    { id: 'costos.banco', movil: false, apartado: 'finsii', orden: 3, label: 'Banco', pestana: 'Banco', icono: 'dinero', requiere: 'aprobar', vista: () => import('./vistas/banco.js?v=53b87a42') },
    { id: 'costos.flujo', label: 'Flujo de caja', oculto: true, padre: 'costos.registros', icono: 'grafico', vista: () => import('./vistas/flujo.js?v=53b87a42') },
    { id: 'costos.balance', label: 'Balance de gestión', oculto: true, padre: 'costos.registros', icono: 'columnas', vista: () => import('./vistas/balance.js?v=53b87a42') },
    { id: 'costos.subir', label: 'Subir documentos', oculto: true, padre: 'costos.bandeja', vista: () => import('./vistas/subir.js?v=53b87a42') },
    { id: 'costos.lector', label: 'Leer boleta o factura', oculto: true, padre: 'costos.bandeja', compartida: true, vista: () => import('./vistas/lector.js?v=53b87a42') },
  ],
  config: {
    // Centros de costo (2026-11-05): apagado, el gasto se ordena por categoría (y faena en Innova). Para clientes que
    // separan sus gastos por área o proyecto. Apagarlo no borra los centros ya puestos: solo dejan de pedirse y verse.
    centros: { tipo: 'bool', etiqueta: 'Usar centros de costo (separar los gastos por área o proyecto)', default: false },
    // ¿A qué va? (2026-11-12, pedido de Enzo para Performance): al cargar un documento hay que decir si es de un vehículo,
    // de un tercero (a su cuenta, ej. D&P), de una faena o gasto general de la empresa.
    exigir_destino: { tipo: 'bool', etiqueta: 'Al cargar un gasto, exigir a qué va (vehículo, tercero, faena o gasto general)', default: false },
  },
  migraciones: ['db/001_costos.sql', 'db/002_lector.sql', 'db/003_estados.sql', 'db/004_pagos.sql', 'db/005_carga.sql', 'db/006_tesoreria.sql', 'db/007_a_cuenta.sql', 'db/008_bandeja.sql', 'db/009_categorias_nuevas.sql', 'db/010_imposiciones.sql', 'db/011_declarado.sql', 'db/012_declarado_factura.sql', 'db/013_servicios_terceros.sql', 'db/014_duplicados.sql', 'db/015_espera_factura.sql', 'db/016_equipamiento.sql', 'db/016_vales.sql', 'db/017_recurrentes.sql', 'db/018_recurrente_por_categoria.sql', 'db/019_recurrente_varios_pagos.sql', 'db/020_folio_nulo.sql', 'db/021_cierre_mes.sql', 'db/022_banco.sql', 'db/023_cierre_cuentas.sql', 'db/024_otro_folio.sql', 'db/026_cuenta_pagada.sql', 'db/027_rendiciones.sql', 'db/028_carga_sin_ver.sql', 'db/029_rinden_yo.sql', 'db/030_socios_no_rinden.sql'],
};
