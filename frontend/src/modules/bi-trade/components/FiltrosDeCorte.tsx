import { XIcon } from 'lucide-react';
import { Button } from '@/shared/components/ui';
import type { CortesAnalisis, PuntoDelAnalisis } from '../api';
import { useFuente } from '../fuente';
import { useOpciones, useProductos } from '../hooks';
import { CampoSelect } from './CampoSelect';

/**
 * Tmk no filtra ni corta por regional: sus dos puntos son la misma
 * («Nacional»). Los demás canales tienen varias zonas y sus puntos traen
 * materiales.
 */
export const usaRegional = (canal: string) => canal !== 'tmk';

/**
 * La segunda fila de filtros de «Análisis de información» y «Variaciones»:
 * regional y materiales (menos en Tmk), punto de venta, marca y producto.
 *
 * Elegir una regional deja en el filtro de puntos solo los suyos, y elegir
 * una marca deja solo sus productos: así no se arma un filtro que no puede
 * traer nada.
 */
export function FiltrosDeCorte({
  valor,
  onChange,
  puntos,
  puedeLimpiar,
  onLimpiar,
  prefijo,
}: {
  valor: CortesAnalisis;
  onChange: (valor: CortesAnalisis) => void;
  puntos: PuntoDelAnalisis[];
  puedeLimpiar: boolean;
  onLimpiar: () => void;
  /** Para que los `id` no se repitan entre hojas. */
  prefijo: string;
}) {
  const { canal } = useFuente();
  const { data: opciones } = useOpciones();
  const { data: productos = [] } = useProductos();
  const conRegional = usaRegional(canal);

  return (
    <div className="flex flex-wrap items-end gap-x-4 gap-y-3 border-t pt-4">
      {conRegional && (
        <CampoSelect
          id={`${prefijo}-regional`}
          label="Regional"
          placeholder="Todas"
          className="w-40"
          value={valor.regional ?? ''}
          onChange={(v) => onChange({ ...valor, regional: v, id_punto_venta: '' })}
          opciones={opciones?.regionales ?? []}
        />
      )}
      {conRegional && !!opciones?.materiales.length && (
        <CampoSelect
          id={`${prefijo}-materiales`}
          label="Materiales"
          placeholder="Todos"
          className="w-48"
          value={valor.materiales ?? ''}
          onChange={(v) => onChange({ ...valor, materiales: v })}
          opciones={opciones.materiales}
        />
      )}
      <CampoSelect
        id={`${prefijo}-pdv`}
        label="Punto de venta"
        placeholder="Todos"
        className="w-48"
        value={valor.id_punto_venta ?? ''}
        onChange={(v) => onChange({ ...valor, id_punto_venta: v })}
        opciones={puntos
          .filter((p) => !valor.regional || p.regional === valor.regional)
          .map((p) => ({ value: p.idPuntoVenta, label: p.nombrePdv }))}
      />
      <CampoSelect
        id={`${prefijo}-marca`}
        label="Marca"
        placeholder="Todas"
        className="w-40"
        value={valor.marca ?? ''}
        onChange={(v) => onChange({ ...valor, marca: v, id_producto: '' })}
        opciones={(opciones?.marcas ?? []).map((m) => ({ value: m, label: m }))}
      />
      <CampoSelect
        id={`${prefijo}-producto`}
        label="Producto"
        placeholder="Todos"
        className="min-w-48 flex-1"
        value={valor.id_producto ?? ''}
        onChange={(v) => onChange({ ...valor, id_producto: v })}
        opciones={productos
          .filter((p) => !valor.marca || p.marca === valor.marca)
          .map((p) => ({ value: p.idProducto, label: p.nombreProducto }))}
      />
      <Button variant="ghost" disabled={!puedeLimpiar} onClick={onLimpiar}>
        <XIcon data-icon="inline-start" />
        Limpiar
      </Button>
    </div>
  );
}
