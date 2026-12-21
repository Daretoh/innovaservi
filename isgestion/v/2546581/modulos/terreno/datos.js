// Lo que cambia entre ver los formatos desde Prevención SST o desde Faenas → AST y permisos (módulo terreno).

// Enlace a los formatos: la pantalla de Prevención SST si la persona la tiene; si no, la de terreno
export const rutaFormatos = (ctx, params) => ctx.ruta(ctx.hayVista?.('sst.formatos') || !ctx.hayVista?.('terreno.formatos') ? 'sst.formatos' : 'terreno.formatos', params);

export const puedeRellenar = (ctx) => ctx.puede('sst', 'crear') || ctx.puede('ope', 'crear') || ctx.puede('terreno', 'crear');
// Carpeta (módulo) donde se guardan sus archivos, según el permiso que tenga
export const moduloArchivo = (ctx) => ['sst', 'ope'].find((m) => ctx.puede(m, 'crear')) ?? 'terreno';

// Clientes y trabajadores para quien no ve Clientes y proveedores ni Personas (por RLS no leería ningún nombre).
// null = la persona los lee directo de sus tablas.
const pedir = async (ctx, modulo, fn) => {
  if (ctx.puede(modulo, 'ver') || !ctx.puede('terreno', 'ver')) return null;
  const { data, error } = await ctx.api.rpc(fn, { p_empresa: ctx.empresa.id });
  if (error) throw error;
  return data ?? [];
};
export const clientesTerreno = (ctx) => pedir(ctx, 'terceros', 'terreno_clientes');
// Con la misma forma que persona_empresa: { id, persona_id, cargo, estado, personas: { … } }
export const vinculosTerreno = async (ctx) => (await pedir(ctx, 'personas', 'terreno_personas'))
  ?.map(({ vinculo_id, persona_id, cargo, estado, ...p }) => ({ id: vinculo_id, persona_id, cargo, estado, personas: { id: persona_id, ...p } })) ?? null;
