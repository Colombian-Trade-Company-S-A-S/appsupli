import { Fragment, useState, type ReactNode } from 'react';
import { XIcon } from 'lucide-react';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Skeleton,
  Spinner,
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
  ToggleGroup,
  ToggleGroupItem,
} from '@/shared/components/ui';
import { Encabezado, Kpi } from '@/shared/components/layout';
import { cn } from '@/shared/lib/utils';
import type { Comparacion, CortesAnalisis, FilaMeta, MedidaMeta } from '../api';
import { useAnalisis, useOpciones, useProductos } from '../hooks';
import { CampoSelect } from '../components/CampoSelect';
import { HojasBi } from '../components/HojasBi';
import { BadgeCumplimiento, BarraCumplimiento } from '../components/Cumplimiento';
import { SelectorMes, mesActual, nombreDelMes, type Mes } from '../components/SelectorMes';
import {
  BarrasComparacion,
  Diferencia,
  GraficaPorDia,
  MEDIDAS_ANALISIS,
  TablaComparacion,
  Variacion,
  enMedida,
  formatear,
  formatearCorto,
  type MedidaAnalisis,
} from '../components/Comparaciones';

/** Los números de la meta en la medida que se mira. */
const metaEn = (fila: MedidaMeta, medida: MedidaAnalisis) =>
  medida === 'dinero'
    ? {
        meta: fila.metaDinero,
        ventas: fila.ventasDinero,
        cumplimiento: fila.cumplimiento,
        deberia: fila.deberiaDinero,
        diferencia: fila.diferenciaDinero,
      }
    : {
        meta: fila.metaCantidad,
        ventas: fila.ventasCantidad,
        cumplimiento: fila.cumplimientoCantidad,
        deberia: fila.deberiaCantidad,
        diferencia: fila.diferenciaCantidad,
      };

/** `'2025-05-01'`, `'2025-05-31'` → «del 1 al 31 de mayo de 2025». */
const rangoEnTexto = (desde: string, hasta: string) => {
  const [anio, mes, dia1] = desde.split('-').map(Number);
  const dia2 = Number(hasta.slice(8, 10));
  const dias = dia1 === dia2 ? `el ${dia1}` : `del ${dia1} al ${dia2}`;
  return `${dias} de ${nombreDelMes({ anio, mes })}`;
};

/**
 * «Análisis de información», la hoja del Power BI de Tmk e Ecommerce.
 *
 * Un corte del mes —del día X al día Y— visto de tres maneras: contra la meta
 * (y lo que a esta altura se debería llevar), contra los mismos días del año
 * pasado y contra los mismos días del mes anterior. Los filtros de arriba
 * mandan en las tres.
 */
export default function AnalisisPage() {
  const [mes, setMes] = useState<Mes>(mesActual);
  const [dias, setDias] = useState<{ desde?: number; hasta?: number }>({});
  const [cortes, setCortes] = useState<CortesAnalisis>({});
  const [medida, setMedida] = useState<MedidaAnalisis>('dinero');

  const { data, isLoading, isFetching } = useAnalisis({
    anio: mes.anio,
    mes: mes.mes,
    ...cortes,
    ...(dias.desde ? { dia_desde: dias.desde } : {}),
    ...(dias.hasta ? { dia_hasta: dias.hasta } : {}),
  });
  const { data: opciones } = useOpciones();
  const { data: productos = [] } = useProductos();

  const periodo = data?.periodo;
  const opcionesDia = Array.from({ length: periodo?.diasDelMes ?? 31 }, (_, i) => ({
    value: String(i + 1),
    label: String(i + 1),
  }));
  const hayCortes = Object.values(cortes).some(Boolean) || !!dias.desde || !!dias.hasta;

  return (
    <div className="flex flex-col gap-6">
      <Encabezado
        titulo="Análisis de información"
        descripcion={
          periodo
            ? `Ventas ${rangoEnTexto(periodo.desde, periodo.hasta)} contra la meta, el año pasado y el mes anterior.`
            : 'Un corte del mes contra la meta, el año pasado y el mes anterior.'
        }
      />

      <HojasBi />

      <Card className="py-4">
        <CardContent className="flex flex-wrap items-end gap-3">
          <SelectorMes
            valor={mes}
            onChange={(nuevo) => {
              setMes(nuevo);
              // Cada mes abre con su corte de siempre: completo, o hasta el último día cargado.
              setDias({});
            }}
          />
          <CampoSelect
            id="analisis-desde"
            label="Del día"
            placeholder=""
            incluirTodas={false}
            className="w-24"
            value={String(dias.desde ?? periodo?.diaDesde ?? 1)}
            onChange={(v) => setDias({ ...dias, desde: Number(v) || undefined })}
            opciones={opcionesDia}
          />
          <CampoSelect
            id="analisis-hasta"
            label="Al día"
            placeholder=""
            incluirTodas={false}
            className="w-24"
            value={String(dias.hasta ?? periodo?.diaHasta ?? '')}
            onChange={(v) => setDias({ ...dias, hasta: Number(v) || undefined })}
            opciones={opcionesDia}
          />
          <CampoSelect
            id="analisis-pdv"
            label="Punto de venta"
            placeholder="Todos los puntos"
            value={cortes.id_punto_venta ?? ''}
            onChange={(v) => setCortes({ ...cortes, id_punto_venta: v })}
            opciones={(data?.puntosVenta ?? []).map((p) => ({
              value: p.idPuntoVenta,
              label: p.nombrePdv,
            }))}
          />
          <CampoSelect
            id="analisis-marca"
            label="Marca"
            placeholder="Todas las marcas"
            value={cortes.marca ?? ''}
            onChange={(v) => setCortes({ ...cortes, marca: v, id_producto: '' })}
            opciones={(opciones?.marcas ?? []).map((m) => ({ value: m, label: m }))}
          />
          <CampoSelect
            id="analisis-producto"
            label="Producto"
            placeholder="Todos los productos"
            value={cortes.id_producto ?? ''}
            onChange={(v) => setCortes({ ...cortes, id_producto: v })}
            opciones={productos
              .filter((p) => !cortes.marca || p.marca === cortes.marca)
              .map((p) => ({ value: p.idProducto, label: p.nombreProducto }))}
          />
          <Button
            variant="ghost"
            disabled={!hayCortes}
            onClick={() => {
              setCortes({});
              setDias({});
            }}
          >
            <XIcon data-icon="inline-start" />
            Limpiar
          </Button>
          <div className="ml-auto flex items-center gap-2">
            {isFetching && <Spinner className="text-muted-foreground" />}
            <ToggleGroup
              value={[medida]}
              onValueChange={(v) => setMedida((v[0] as MedidaAnalisis) ?? 'dinero')}
              variant="outline"
            >
              {MEDIDAS_ANALISIS.map((opcion) => (
                <ToggleGroupItem key={opcion.value} value={opcion.value}>
                  {opcion.label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
        </CardContent>
      </Card>

      <Seccion
        titulo="Contra la meta"
        descripcion={
          periodo
            ? `Lo que se debería llevar es la meta del mes por los ${periodo.habilesCorridos} de ${periodo.habilesDelMes} días hábiles del corte que ya pasaron.`
            : undefined
        }
      >
        <SeccionMeta
          totales={data?.contraMeta.totales}
          filas={data?.contraMeta.porPuntoVenta ?? []}
          medida={medida}
          cargando={isLoading}
          habiles={periodo ? `${periodo.habilesCorridos} de ${periodo.habilesDelMes}` : ''}
        />
      </Seccion>

      <Seccion
        titulo="Contra el año pasado"
        descripcion={
          periodo && data?.contraAnioPasado.periodo
            ? `${rangoEnTexto(periodo.desde, periodo.hasta)} contra ${rangoEnTexto(data.contraAnioPasado.periodo.desde, data.contraAnioPasado.periodo.hasta)}.`
            : undefined
        }
      >
        <SeccionComparacion
          datos={data?.contraAnioPasado}
          medida={medida}
          cargando={isLoading}
          etiquetaActual={periodo ? String(periodo.anio) : 'Este año'}
          etiquetaAnterior={periodo ? String(periodo.anio - 1) : 'Año pasado'}
          sinPeriodo="El año pasado no tiene esos días."
        />
      </Seccion>

      <Seccion
        titulo="Contra el mes anterior"
        descripcion={
          periodo && data?.contraMesAnterior.periodo
            ? `${rangoEnTexto(periodo.desde, periodo.hasta)} contra ${rangoEnTexto(data.contraMesAnterior.periodo.desde, data.contraMesAnterior.periodo.hasta)}.`
            : undefined
        }
      >
        <SeccionComparacion
          datos={data?.contraMesAnterior}
          medida={medida}
          cargando={isLoading}
          etiquetaActual="Este mes"
          etiquetaAnterior="Mes anterior"
          sinPeriodo="El mes anterior no tiene esos días: es más corto."
        />
      </Seccion>
    </div>
  );
}

/** Un bloque de la hoja, con su título: las franjas rojas del Power BI. */
function Seccion({
  titulo,
  descripcion,
  children,
}: {
  titulo: string;
  descripcion?: string;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-col gap-1 border-l-4 border-primary pl-3">
        <h2 className="text-lg font-semibold tracking-tight">{titulo}</h2>
        {descripcion && <p className="text-sm text-muted-foreground">{descripcion}</p>}
      </div>
      {children}
    </section>
  );
}

function SeccionMeta({
  totales,
  filas,
  medida,
  cargando,
  habiles,
}: {
  totales?: MedidaMeta;
  filas: (FilaMeta & { productos: FilaMeta[] })[];
  medida: MedidaAnalisis;
  cargando: boolean;
  habiles: string;
}) {
  const t = totales ? metaEn(totales, medida) : null;

  const celdas = (fila: MedidaMeta) => {
    const m = metaEn(fila, medida);
    return (
      <>
        <TableCell className="text-right tabular-nums">
          {m.meta ? formatear(m.meta, medida) : '—'}
        </TableCell>
        <TableCell className="text-right tabular-nums">{formatear(m.ventas, medida)}</TableCell>
        <TableCell className="text-right">
          {m.meta ? <BadgeCumplimiento porcentaje={m.cumplimiento} /> : '—'}
        </TableCell>
        <TableCell className="text-right tabular-nums">
          {m.meta ? formatear(m.deberia, medida) : '—'}
        </TableCell>
        <TableCell className="text-right">
          <Diferencia valor={m.diferencia} medida={medida} />
        </TableCell>
      </>
    );
  };

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Kpi
          label="Meta"
          cargando={cargando}
          value={t ? formatearCorto(t.meta, medida) : '—'}
          hint={t ? formatear(t.meta, medida) : undefined}
        />
        <Kpi
          label="Ventas"
          cargando={cargando}
          value={t ? formatearCorto(t.ventas, medida) : '—'}
          hint={t ? formatear(t.ventas, medida) : undefined}
        />
        <Kpi
          label="Cumplimiento"
          cargando={cargando}
          value={t ? `${t.cumplimiento}%` : '—'}
          hint="Ventas contra la meta del mes"
        >
          <BarraCumplimiento porcentaje={t?.cumplimiento ?? 0} />
        </Kpi>
        <Kpi
          label="Se debería llevar"
          cargando={cargando}
          value={t ? formatearCorto(t.deberia, medida) : '—'}
          hint={habiles ? `${habiles} días hábiles` : undefined}
        />
        <Kpi
          label="Diferencia"
          cargando={cargando}
          value={
            t ? (
              <span className={cn(t.diferencia < 0 ? 'text-destructive' : 'text-success')}>
                {t.diferencia > 0 ? '+' : ''}
                {formatearCorto(t.diferencia, medida)}
              </span>
            ) : (
              '—'
            )
          }
          hint="Ventas menos lo que se debería llevar"
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Por punto de venta y producto</CardTitle>
          <CardDescription>
            Cada punto de venta con sus productos: los que tienen meta y los que vendieron sin
            tenerla.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {cargando ? (
            <Skeleton className="h-48 w-full" />
          ) : !filas.length ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              Sin meta ni ventas en el corte.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Punto de venta / producto</TableHead>
                  <TableHead className="text-right">Meta</TableHead>
                  <TableHead className="text-right">Ventas</TableHead>
                  <TableHead className="text-right">Cumplimiento</TableHead>
                  <TableHead className="text-right">Se debería llevar</TableHead>
                  <TableHead className="text-right">Diferencia</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filas.map((fila) => (
                  <Fragment key={fila.key}>
                    <TableRow className="bg-muted/40 font-medium">
                      <TableCell>{fila.label}</TableCell>
                      {celdas(fila)}
                    </TableRow>
                    {fila.productos.map((producto) => (
                      <TableRow key={`${fila.key}-${producto.key}`}>
                        <TableCell className="max-w-72 truncate pl-6" title={producto.label}>
                          {producto.label}
                          {producto.marca && (
                            <span className="ml-1.5 text-xs text-muted-foreground">
                              {producto.marca}
                            </span>
                          )}
                        </TableCell>
                        {celdas(producto)}
                      </TableRow>
                    ))}
                  </Fragment>
                ))}
              </TableBody>
              {totales && (
                <TableFooter>
                  <TableRow>
                    <TableCell>Total</TableCell>
                    {celdas(totales)}
                  </TableRow>
                </TableFooter>
              )}
            </Table>
          )}
        </CardContent>
      </Card>
    </>
  );
}

function SeccionComparacion({
  datos,
  medida,
  cargando,
  etiquetaActual,
  etiquetaAnterior,
  sinPeriodo,
}: {
  datos?: Comparacion;
  medida: MedidaAnalisis;
  cargando: boolean;
  etiquetaActual: string;
  etiquetaAnterior: string;
  sinPeriodo: string;
}) {
  if (datos && !datos.periodo) {
    return (
      <Card>
        <CardContent className="py-8 text-center text-sm text-muted-foreground">
          {sinPeriodo}
        </CardContent>
      </Card>
    );
  }
  const t = datos ? enMedida(datos.totales, medida) : null;
  const etiquetas = { etiquetaActual, etiquetaAnterior };

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi
          label={etiquetaActual}
          cargando={cargando}
          value={t ? formatearCorto(t.actual, medida) : '—'}
          hint={t ? formatear(t.actual, medida) : undefined}
        />
        <Kpi
          label={etiquetaAnterior}
          cargando={cargando}
          value={t ? formatearCorto(t.anterior, medida) : '—'}
          hint={t ? formatear(t.anterior, medida) : undefined}
        />
        <Kpi
          label="Diferencia"
          cargando={cargando}
          value={t ? <Diferencia valor={t.diferencia} medida={medida} /> : '—'}
        />
        <Kpi
          label="Variación"
          cargando={cargando}
          value={t ? <Variacion valor={t.variacion} /> : '—'}
          hint={
            datos
              ? `${datos.totales.productosAbajo} productos vendieron menos · ${datos.totales.productosArriba} más`
              : undefined
          }
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Día por día</CardTitle>
          <CardDescription>
            Cada día del corte contra el mismo día de {etiquetaAnterior.toLowerCase()}.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {cargando || !datos ? (
            <Skeleton className="h-64 w-full" />
          ) : (
            <GraficaPorDia dias={datos.porDia} medida={medida} {...etiquetas} />
          )}
        </CardContent>
      </Card>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Por marca</CardTitle>
            <CardDescription>Qué marcas venden más o menos que antes.</CardDescription>
          </CardHeader>
          <CardContent>
            {cargando || !datos ? (
              <Skeleton className="h-48 w-full" />
            ) : (
              <BarrasComparacion filas={datos.porMarca} medida={medida} {...etiquetas} />
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Por producto</CardTitle>
            <CardDescription>Los diez que más venden, en un periodo o en el otro.</CardDescription>
          </CardHeader>
          <CardContent>
            {cargando || !datos ? (
              <Skeleton className="h-48 w-full" />
            ) : (
              <BarrasComparacion filas={datos.porProducto} medida={medida} {...etiquetas} />
            )}
          </CardContent>
        </Card>
      </div>

      <TablaComparacion
        titulo="Por punto de venta y producto"
        encabezado="Punto de venta / producto"
        filas={datos?.porPuntoVenta ?? []}
        totales={datos?.totales}
        medida={medida}
        cargando={cargando}
        {...etiquetas}
      />
      <TablaComparacion
        titulo="Por marca"
        encabezado="Marca"
        filas={datos?.porMarca ?? []}
        totales={datos?.totales}
        medida={medida}
        cargando={cargando}
        {...etiquetas}
      />
    </>
  );
}
