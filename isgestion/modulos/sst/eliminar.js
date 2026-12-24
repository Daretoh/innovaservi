// Cerrar una entrega con quienes firmaron y eliminar registros (SST 016). Lo que ya tiene firmas se elimina solo
// escribiendo ELIMINAR, después de ver qué se borra y de quién son las firmas.
import { abrirFormulario } from '../../core/ui/modal.js?v=8ba11047';
import { avisar } from '../../core/ui/aviso.js?v=8ba11047';

const unir = (l) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} y ${l.at(-1)}`);
const lista = (l, max = 6) => (l.length > max ? `${l.slice(0, max).join(', ')} y ${l.length - max} más` : unir(l));

// ids: registros; que: qué se elimina (texto); firmaron: nombres de quienes ya firmaron; extra: aviso adicional
export function eliminarEntregas(ctx, { ids, que, firmaron = [], extra = '', alTerminar }) {
  const con = firmaron.length > 0;
  abrirFormulario({
    titulo: con ? 'Eliminar algo ya firmado' : 'Eliminar entrega',
    mensaje: [`Vas a eliminar: ${que}.`, extra,
      con ? `Se borra${firmaron.length === 1 ? ' la firma' : `n las ${firmaron.length} firmas`} de ${lista(firmaron)}. También sale de su ficha y de la acreditación.`
        : 'No tiene firmas. El enlace que se envió deja de servir.'].filter(Boolean).join(' '),
    campos: con ? [{ id: 'confirma', etiqueta: 'Para confirmar, escribe ELIMINAR', requerido: true }] : [],
    textoGuardar: con ? 'Eliminar con sus firmas' : 'Eliminar',
    alGuardar: async (v) => {
      if (con && String(v.confirma ?? '').trim().toUpperCase() !== 'ELIMINAR') throw new Error('Escribe ELIMINAR para confirmar.');
      const { error } = await ctx.api.rpc('sst_eliminar_entregas', { p_ids: ids, p_firmadas: con });
      if (error) throw new Error(error.message);
      avisar('Eliminado.');
      alTerminar();
    },
  });
}

// Saca de un registro a quien ya no hace falta que firme (nunca a quien ya firmó)
export async function quitarParticipantes(ctx, entregaId, personas) {
  const { error } = await ctx.api.rpc('sst_quitar_participantes', { p_entrega: entregaId, p_personas: personas });
  if (error) throw new Error(error.message);
}
export { lista as listaNombres };
