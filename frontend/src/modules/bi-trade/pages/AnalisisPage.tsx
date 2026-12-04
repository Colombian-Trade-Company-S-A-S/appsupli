import { Fragment, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ChevronRightIcon, XIcon } from 'lucide-react';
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
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  ToggleGroup,
  ToggleGroupItem,
} from '@/shared/components/ui';
import { Encabezado } from '@/shared/components/layout';
import { cn } from '@/shared/lib/utils';
import type {
  AnalisisInformacion,
  Comparacion,
  CortesAnalisis,
  FilaMeta,
  MedidaMeta,
} from '../api';
import { useAnalisis, useOpciones, useProductos } from '../hooks';
import { CampoSelect } from '../components/CampoSelect';
import { HojasBi } from '../components/HojasBi';
import { BarraCumplimiento } from '../components/Cumplimiento';
import { SelectorMes, mesActual, nombreDelMes, type Mes } from '../components/SelectorMes';
import {
  DesgloseComparacion,
  LineasPorDia,
  Diferencia,
  FranjaCifras,
  MEDIDAS_ANALISIS,
  MedidorRitmo,
  Variacion,
  enMedida,
  formatear,
  formatearCorto,
  type MedidaAnalisis,
} from '../components/Comparaciones';

/** Las tres miradas de la hoja; la elegida queda en la URL (`?vista=`). */
type Vista = 'meta' | 'anio' | 'mes';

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

/** `'2025-05-01'`, `'2025-05-31'` → «1 al 31 de mayo de 2025». */
const rangoEnTexto = (desde: string, hasta: string) => {
  const [anio, mes, dia1] = desde.split('-').map(Number);
  const dia2 = Number(hasta.slice(8, 10));
  const dias = dia1 === dia2 ? `${dia1}` : `${dia1} al ${dia2}`;
  return `${dias} de ${nombreDelMes({ anio, mes })}`;
};

/**
 * «Análisis de información», la hoja del Power BI de Tmk e Ecommerce.
 *
 * Un corte del mes —del día X al día Y— visto de tres maneras, cada una en su
 * pestaña: contra la meta (y lo que a esta altura se debería llevar), contra
 * los mismos días del año pasado y contra los mismos días del mes anterior.
 * Los filtros de arriba mandan en las tres, y cada pestaña dice su cifra
 * principal para saber a dónde mirar sin abrirlas.
 */
export default function AnalisisPage() {
  const [parametros, setParametros] = useSearchParams();
  const vista = (
    ['meta', 'anio', 'mes'].includes(parametros.get('vista') ?? '')
      ? parametros.get('vista')
      : 'meta'
  ) as Vista;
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
  const recargando = isFetching && !isLoading;

  const etiquetas = {
    anio: {
      etiquetaActual: periodo ? String(periodo.anio) : 'Este año',
      etiquetaAnterior: periodo ? String(periodo.anio - 1) : 'Año pasado',
    },
    mes: {
      etiquetaActual: periodo ? nombreCorto(periodo.mes) : 'Este mes',
      etiquetaAnterior: periodo
        ? nombreCorto(periodo.mes === 1 ? 12 : periodo.mes - 1)
        : 'Mes anterior',
    },
  };

  return (
    <div className="flex flex-col gap-6">
      <Encabezado
        titulo="Análisis de información"
        descripcion={
          periodo
            ? `Ventas del ${rangoEnTexto(periodo.desde, periodo.hasta)} contra la meta, el año pasado y el mes anterior.`
            : 'Un corte del mes contra la meta, el año pasado y el mes anterior.'
        }
      />

      <HojasBi />

      {/* Los filtros, arriba de todo lo que acotan: el periodo y la medida en
          la primera fila, los cortes en la segunda. */}
      <Card className="py-4">
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
            <SelectorMes
              valor={mes}
              onChange={(nuevo) => {
                setMes(nuevo);
                // Cada mes abre con su corte de siempre: completo, o hasta el último día cargado.
                setDias({});
              }}
            />
            <div className="flex items-end gap-1.5">
              <CampoSelect
                id="analisis-desde"
                label="Del día"
                placeholder=""
                incluirTodas={false}
                className="w-20"
                value={String(dias.desde ?? periodo?.diaDesde ?? 1)}
                onChange={(v) => setDias({ ...dias, desde: Number(v) || undefined })}
                opciones={opcionesDia}
              />
              <span className="pb-2 text-sm text-muted-foreground">al</span>
              <CampoSelect
                id="analisis-hasta"
                label="Al día"
                placeholder=""
                incluirTodas={false}
                className="w-20"
                value={String(dias.hasta ?? periodo?.diaHasta ?? '')}
                onChange={(v) => setDias({ ...dias, hasta: Number(v) || undefined })}
                opciones={opcionesDia}
              />
            </div>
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
          </div>
          <div className="flex flex-wrap items-end gap-x-4 gap-y-3 border-t pt-4">
            <CampoSelect
              id="analisis-pdv"
              label="Punto de venta"
              placeholder="Todos"
              className="w-40"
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
              placeholder="Todas"
              className="w-40"
              value={cortes.marca ?? ''}
              onChange={(v) => setCortes({ ...cortes, marca: v, id_producto: '' })}
              opciones={(opciones?.marcas ?? []).map((m) => ({ value: m, label: m }))}
            />
            <CampoSelect
              id="analisis-producto"
              label="Producto"
              placeholder="Todos"
              className="min-w-48 flex-1"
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
          </div>
        </CardContent>
      </Card>

      <Tabs
        value={vista}
        onValueChange={(v) =>
          setParametros(
            (actuales) => {
              actuales.set('vista', String(v));
              return actuales;
            },
            { replace: true },
          )
        }
        className="gap-4"
      >
        <TabsList className="h-auto w-full sm:w-fit">
          <TabsTrigger value="meta" className="gap-2 px-3 py-1.5">
            Contra la meta
            {data && (
              <span className="text-xs text-muted-foreground tabular-nums">
                {metaEn(data.contraMeta.totales, medida).cumplimiento}%
              </span>
            )}
          </TabsTrigger>
          <TabsTrigger value="anio" className="gap-2 px-3 py-1.5">
            Contra el año pasado
            {data && (
              <Variacion
                valor={enMedida(data.contraAnioPasado.totales, medida).variacion}
                className="text-xs"
              />
            )}
          </TabsTrigger>
          <TabsTrigger value="mes" className="gap-2 px-3 py-1.5">
            Contra el mes anterior
            {data && (
              <Variacion
                valor={enMedida(data.contraMesAnterior.totales, medida).variacion}
                className="text-xs"
              />
            )}
          </TabsTrigger>
        </TabsList>

        <div className={cn('transition-opacity', recargando && 'opacity-60')}>
          <TabsContent value="meta" className="flex flex-col gap-4">
            <VistaMeta datos={data} medida={medida} cargando={isLoading} />
          </TabsContent>
          <TabsContent value="anio" className="flex flex-col gap-4">
            <VistaComparacion
              datos={data?.contraAnioPasado}
              periodo={periodo}
              medida={medida}
              cargando={isLoading}
              sinPeriodo="El año pasado no tiene esos días."
              {...etiquetas.anio}
            />
          </TabsContent>
          <TabsContent value="mes" className="flex flex-col gap-4">
            <VistaComparacion
              datos={data?.contraMesAnterior}
              periodo={periodo}
              medida={medida}
              cargando={isLoading}
              sinPeriodo="El mes anterior no tiene esos días: es más corto."
              {...etiquetas.mes}
            />
          </TabsContent>
        </div>
      </Tabs>
    </div>
  );
}

const MESES_CORTOS = [
  'Ene',
  'Feb',
  'Mar',
  'Abr',
  'May',
  'Jun',
  'Jul',
  'Ago',
  'Sep',
  'Oct',
  'Nov',
  'Dic',
];
const nombreCorto = (mes: number) => MESES_CORTOS[mes - 1];

/** Una línea que dice qué se está comparando con qué. */
function Contexto({ children }: { children: ReactNode }) {
  return <p className="text-sm text-muted-foreground">{children}</p>;
}

// ── Contra la meta ─────────────────────────────────────────────────────────

function VistaMeta({
  datos,
  medida,
  cargando,
}: {
  datos?: AnalisisInformacion;
  medida: MedidaAnalisis;
  cargando: boolean;
}) {
  const periodo = datos?.periodo;
  const t = datos ? metaEn(datos.contraMeta.totales, medida) : null;
  const esperado = periodo?.habilesDelMes
    ? Math.round((periodo.habilesCorridos * 1000) / periodo.habilesDelMes) / 10
    : 0;

  return (
    <>
      {periodo && (
        <Contexto>
          Del {rangoEnTexto(periodo.desde, periodo.hasta)}. Lo que se debería llevar es la meta del
          mes por los {periodo.habilesCorridos} de {periodo.habilesDelMes} días hábiles del corte
          que ya pasaron.
        </Contexto>
      )}
      <FranjaCifras
        cargando={cargando}
        cifras={[
          {
            label: 'Meta del mes',
            value: t ? formatearCorto(t.meta, medida) : '—',
            hint: t ? formatear(t.meta, medida) : undefined,
          },
          {
            label: 'Ventas',
            value: t ? formatearCorto(t.ventas, medida) : '—',
            hint: t ? formatear(t.ventas, medida) : undefined,
          },
          {
            label: 'Cumplimiento',
            value: t ? `${t.cumplimiento}%` : '—',
            children: t ? <MedidorRitmo porcentaje={t.cumplimiento} esperado={esperado} /> : null,
            hint: `La rayita: debería ir en ${esperado}%`,
          },
          {
            label: 'Se debería llevar',
            value: t ? formatearCorto(t.deberia, medida) : '—',
            hint: t ? formatear(t.deberia, medida) : undefined,
          },
          {
            label: 'Diferencia',
            value: t ? <Diferencia valor={t.diferencia} medida={medida} corto /> : '—',
            hint: t
              ? t.diferencia < 0
                ? 'Falta para ir al día'
                : 'Adelante de lo esperado'
              : undefined,
          },
        ]}
      />
      <TablaMeta
        filas={datos?.contraMeta.porPuntoVenta ?? []}
        totales={datos?.contraMeta.totales}
        medida={medida}
        cargando={cargando}
      />
    </>
  );
}

function TablaMeta({
  filas,
  totales,
  medida,
  cargando,
}: {
  filas: (FilaMeta & { productos: FilaMeta[] })[];
  totales?: MedidaMeta;
  medida: MedidaAnalisis;
  cargando: boolean;
}) {
  // Abiertos de entrada: Tmk tiene dos puntos y lo que importa son sus productos.
  const [cerrados, setCerrados] = useState<Set<string>>(new Set());
  const alternar = (clave: string) =>
    setCerrados((previos) => {
      const siguientes = new Set(previos);
      if (siguientes.has(clave)) siguientes.delete(clave);
      else siguientes.add(clave);
      return siguientes;
    });

  const celdas = (fila: MedidaMeta) => {
    const m = metaEn(fila, medida);
    return (
      <>
        <TableCell className="text-right text-muted-foreground tabular-nums">
          {m.meta ? formatear(m.meta, medida) : '—'}
        </TableCell>
        <TableCell className="text-right font-medium tabular-nums">
          {formatear(m.ventas, medida)}
        </TableCell>
        <TableCell className="w-40">
          {m.meta ? (
            <div className="flex items-center gap-2">
              <BarraCumplimiento porcentaje={m.cumplimiento} className="h-1.5" />
              <span className="w-12 shrink-0 text-right text-xs tabular-nums">
                {m.cumplimiento}%
              </span>
            </div>
          ) : (
            <span className="block text-right text-xs text-muted-foreground">Sin meta</span>
          )}
        </TableCell>
        <TableCell className="hidden text-right text-muted-foreground tabular-nums lg:table-cell">
          {m.meta ? formatear(m.deberia, medida) : '—'}
        </TableCell>
        <TableCell className="text-right tabular-nums">
          <Diferencia valor={m.diferencia} medida={medida} />
        </TableCell>
      </>
    );
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Por punto de venta y producto</CardTitle>
        <CardDescription>
          Los productos con meta y los que vendieron sin tenerla. Haz clic en un punto de venta para
          cerrarlo o abrirlo.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {cargando ? (
          <Skeleton className="h-56 w-full" />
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
                <TableHead className="hidden text-right lg:table-cell">Se debería llevar</TableHead>
                <TableHead className="text-right">Diferencia</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filas.map((fila) => {
                const abierto = !cerrados.has(fila.key);
                return (
                  <Fragment key={fila.key}>
                    <TableRow
                      className="cursor-pointer font-medium"
                      onClick={() => alternar(fila.key)}
                    >
                      <TableCell>
                        <span className="flex items-center gap-1.5">
                          <ChevronRightIcon
                            className={cn(
                              'size-4 shrink-0 text-muted-foreground transition-transform',
                              abierto && 'rotate-90',
                            )}
                            aria-hidden
                          />
                          {fila.label}
                          <span className="text-xs font-normal text-muted-foreground">
                            {fila.productos.length} productos
                          </span>
                        </span>
                      </TableCell>
                      {celdas(fila)}
                    </TableRow>
                    {abierto &&
                      fila.productos.map((producto) => (
                        <TableRow key={`${fila.key}-${producto.key}`} className="bg-muted/30">
                          <TableCell className="max-w-72 pl-9">
                            <span className="flex min-w-0 items-center gap-1.5">
                              <span className="truncate" title={producto.label}>
                                {producto.label}
                              </span>
                              {producto.marca && (
                                <span className="shrink-0 text-xs text-muted-foreground">
                                  {producto.marca}
                                </span>
                              )}
                            </span>
                          </TableCell>
                          {celdas(producto)}
                        </TableRow>
                      ))}
                  </Fragment>
                );
              })}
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
  );
}

// ── Contra el año pasado / el mes anterior ─────────────────────────────────

function VistaComparacion({
  datos,
  periodo,
  medida,
  cargando,
  etiquetaActual,
  etiquetaAnterior,
  sinPeriodo,
}: {
  datos?: Comparacion;
  periodo?: AnalisisInformacion['periodo'];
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
      {periodo && datos?.periodo && (
        <Contexto>
          Del {rangoEnTexto(periodo.desde, periodo.hasta)} contra el{' '}
          {rangoEnTexto(datos.periodo.desde, datos.periodo.hasta)}: los mismos días.
        </Contexto>
      )}
      <FranjaCifras
        cargando={cargando}
        cifras={[
          {
            label: etiquetaActual,
            value: t ? formatearCorto(t.actual, medida) : '—',
            hint: t ? formatear(t.actual, medida) : undefined,
          },
          {
            label: etiquetaAnterior,
            value: t ? formatearCorto(t.anterior, medida) : '—',
            hint: t ? formatear(t.anterior, medida) : undefined,
          },
          {
            label: 'Diferencia',
            value: t ? <Diferencia valor={t.diferencia} medida={medida} corto /> : '—',
            hint: t ? formatear(t.diferencia, medida) : undefined,
          },
          {
            label: 'Variación',
            value: t ? <Variacion valor={t.variacion} /> : '—',
            hint:
              t?.variacion === null ? `Sin ventas en ${etiquetaAnterior.toLowerCase()}` : undefined,
          },
          {
            label: 'Productos',
            value: datos ? (
              <span className="flex items-baseline gap-3">
                <span className="text-success">↑ {datos.totales.productosArriba}</span>
                <span className="text-destructive">↓ {datos.totales.productosAbajo}</span>
              </span>
            ) : (
              '—'
            ),
            hint: 'Vendieron más · vendieron menos',
          },
        ]}
      />

      <Card>
        <CardHeader>
          <CardTitle>Día por día</CardTitle>
          <CardDescription>
            Cada día del corte contra el mismo día de {etiquetaAnterior.toLowerCase()}.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {cargando || !datos ? (
            <Skeleton className="h-72 w-full" />
          ) : (
            <LineasPorDia dias={datos.porDia} medida={medida} {...etiquetas} />
          )}
        </CardContent>
      </Card>

      <DesgloseComparacion datos={datos} medida={medida} cargando={cargando} {...etiquetas} />
    </>
  );
}
