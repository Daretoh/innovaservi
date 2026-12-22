export default {
  id: 'catalogo',
  nombre: 'Catálogo de equipamiento',
  version: '1.10.0',
  icono: 'etiqueta',
  apartados: { catalogo: { label: 'Catálogo', icono: 'etiqueta' } },
  categoria: 'Comercial',
  depende: ['nucleo'],
  rubros: ['automotriz'],
  acciones: ['ver', 'crear', 'editar', 'eliminar', 'aprobar', 'exportar'],   // aprobar: ver y cambiar costos y márgenes
  menu: [
    { id: 'catalogo.productos', label: 'Catálogo de equipamiento', pestana: 'Productos', icono: 'etiqueta', vista: () => import('./vistas/productos.js?v=49f505ca') },
    { id: 'catalogo.producto', label: 'Producto', oculto: true, padre: 'catalogo.productos', vista: () => import('./vistas/producto.js?v=49f505ca') },
    { id: 'catalogo.packs', label: 'Packs', pestana: 'Packs', icono: 'caja', vista: () => import('./vistas/packs.js?v=49f505ca') },
    { id: 'catalogo.plumillas', label: 'Plumillas por vehículo', pestana: 'Plumillas', icono: 'auto', vista: () => import('./vistas/plumillas.js?v=49f505ca') },
    { id: 'catalogo.guia', label: 'Guía para vender', pestana: 'Guía para vender', icono: 'documento', vista: () => import('./vistas/guia.js?v=49f505ca') },
    { id: 'catalogo.precios', movil: false, label: 'Precios y proveedores', pestana: 'Precios y proveedores', icono: 'dinero', requiere: 'aprobar', vista: () => import('./vistas/precios.js?v=49f505ca') },
    { id: 'catalogo.revision', movil: false, label: 'Revisión de cotizaciones', pestana: 'Revisión de cotizaciones', icono: 'grafico', requiere: 'aprobar', vista: () => import('./vistas/revision.js?v=49f505ca') },
    { id: 'catalogo.ajustes', label: 'Categorías y marcas', pestana: 'Categorías y marcas', icono: 'ajustes', ajustes: true, vista: () => import('./vistas/ajustes.js?v=49f505ca') },
  ],
  config: {
    frase: { tipo: 'text', etiqueta: 'Frase bajo el título del PDF', default: 'Protección, diseño y funcionalidad para tu camioneta' },
    aviso: { tipo: 'text', etiqueta: 'Aviso al pie de cada página del PDF', default: 'Consulta por compatibilidad con tu camioneta' },
    whatsapp: { tipo: 'text', etiqueta: 'WhatsApp para el PDF (si no, el teléfono de la empresa)', default: '' },
    instagram: { tipo: 'text', etiqueta: 'Instagram para el PDF', default: '' },
    cierre: { tipo: 'text', etiqueta: 'Texto de la última página del PDF', default: 'Gracias por confiar en nosotros.' },
  },
  migraciones: ['db/001_catalogo.sql', 'db/002_versiones_galeria.sql', 'db/003_sku_producto.sql', 'db/004_web.sql', 'db/005_precios_proveedores.sql', 'db/006_tipos.sql', 'db/007_variante.sql', 'db/008_packs.sql', 'db/009_vigente_al_mover.sql', 'db/010_en_stock.sql', 'db/011_stock_inventario.sql', 'db/012_precio_inventario.sql', 'db/013_plumillas.sql'],
};
