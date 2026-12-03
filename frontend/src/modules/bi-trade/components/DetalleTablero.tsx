import { CalendarXIcon } from 'lucide-react';
import { Skeleton } from '@/shared/components/ui';
import { formatoNumero } from '@/shared/lib/formato';
import type { FiltrosAvance } from '../api';
import { useFuente } from '../fuente';
import { useDetalleCanal } from '../hooks';
import {
  AReforzar,
  CaminoALaMeta,
  Dato,
  Inventario,
  PorMarca,
  PorProducto,
  Ventas,
} from './DetalleAvance';
import { aValorMes } from './SelectorMes';

/**
 * El detalle del final del tablero: lo mismo que se ve al abrir un punto de
 * venta, pero de todo lo que muestra el tablero.
 *
 * Sigue los filtros de arriba: sin filtros es el canal completo; con una
 * regional, esa regional; con un punto, ese punto; con una marca, esa marca.
 * Las cifras y la gráfica del mes ya están arriba en la página, así que aquí
 * va lo que no está: el camino a la meta, el corte por marca y por producto,
 * lo que hay que reforzar, el inventario y las ventas.
 */
export function DetalleTablero({
  consulta,
  alcance,
}: {
  consulta: FiltrosAvance;
  /** De qué se habla, en palabras: «todo Tmk Ecommerce Claro», «Zona Norte»… */
  alcance: string;
}) {
  const fuente = useFuente();
  const { data, isLoading } = useDetalleCanal(consulta);
  const mes = aValorMes({ anio: consulta.anio, mes: consulta.mes });
  const enlacePunto = fuente.detallePunto
    ? (idPunto: string) => `${fuente.base}/punto/${encodeURIComponent(idPunto)}?mes=${mes}`
    : undefined;

  return (
    <section className="flex flex-col gap-4" aria-labelledby="detalle-tablero">
      <div className="flex flex-col gap-1 border-t pt-6">
        <h2 id="detalle-tablero" className="font-heading text-lg font-semibold">
          Detalle de {alcance}
        </h2>
        <p className="text-sm text-muted-foreground">
          Lo mismo que el detalle de un punto de venta, con los filtros de arriba: marcas, productos
          a reforzar, cumplimiento por producto, inventario y ventas del mes.
        </p>
      </div>

      {isLoading || !data ? (
        <div className="flex flex-col gap-4">
          <Skeleton className="h-48 w-full" />
          <div className="grid gap-4 lg:grid-cols-2">
            <Skeleton className="h-64 w-full" />
            <Skeleton className="h-64 w-full" />
          </div>
          <Skeleton className="h-72 w-full" />
        </div>
      ) : (
        <>
          <CaminoALaMeta
            data={data}
            descripcion="Los días hábiles van de lunes a sábado, sin festivos, igual que la meta diaria de arriba."
            contexto={
              <Dato
                icono={CalendarXIcon}
                rotulo="Días sin ventas"
                valor={formatoNumero(data.ritmo.diasSinVenta)}
                detalle="Hábiles corridos sin ninguna venta cargada"
              />
            }
          />

          <div className="grid gap-4 lg:grid-cols-2">
            <PorMarca filas={data.porMarca} />
            <AReforzar data={data} />
          </div>

          <PorProducto data={data} />
          <Inventario data={data} />
          <Ventas data={data} enlacePunto={enlacePunto} total={data.ventasTotal} />
        </>
      )}
    </section>
  );
}
