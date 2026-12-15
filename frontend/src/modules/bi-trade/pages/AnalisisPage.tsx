import { Fragment, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ChevronRightIcon } from 'lucide-react';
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
  TableHeader,
  TableHeadOrden,
  TableRow,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  ToggleGroup,
  ToggleGroupItem,
} from '@/shared/components/ui';
import { Encabezado } from '@/shared/components/layout';
import { ordenarFilas, useOrden } from '@/shared/hooks';
import { cn } from '@/shared/lib/utils';
import type {
  AnalisisInformacion,
  Comparacion,
  CortesAnalisis,
  FilaMeta,
  MedidaMeta,
} from '../api';
import { useAnalisis } from '../hooks';
import { useFuente } from '../fuente';
import { CampoSelect } from '../components/CampoSelect';
import { HojasBi } from '../components/HojasBi';
import { BarraCumplimiento } from '../components/Cumplimiento';
import { FiltrosDeCorte, usaRegional } from '../components/FiltrosDeCorte';
import { SelectorMes, mesActual, nombreDelMes, type Mes } from '../components/SelectorMes';
import { ACCION_TARJETA } from '../components/estilos';
import {
  CORTES,
  DesgloseComparacion,
  Diferencia,
  FILAS_VISIBLES,
  FranjaCifras,
  LineasPorDia,
  MEDIDAS_ANALISIS,
  MedidorRitmo,
  NombreFila,
  Variacion,
  cortesDe,
  enMedida,
  filasDelCorte,
  formatear,
  formatearCorto,
  pieDelCorte,
  type Corte,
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

/**
 * «Análisis de información», la hoja de los Power BI de Claro y de Tmk e
 * Ecommerce, en los cuatro canales.
 *
 * Un corte del mes —del día X al día Y— visto de tres maneras, cada una en su
 * pestaña: contra la meta (y lo que a esta altura se debería llevar), contra
 * los mismos días del año pasado y contra los mismos días del mes anterior.
 * Los filtros de arriba mandan en las tres, y cada pestaña dice su cifra
 * principal para saber a dónde mirar sin abrirlas.
 */
export default function AnalisisPage() {
  const fuente = useFuente();
  const conRegional = usaRegional(fuente.canal);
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

  const periodo = data?.periodo;
  const opcionesDia = Array.from({ length: periodo?.diasDelMes ?? 31 }, (_, i) => ({
    value: String(i + 1),
    label: String(i + 1),
  }));
  const hayCortes = Object.values(cortes).some(Boolean) || !!dias.desde || !!dias.hasta;
  const recargando = isFetching && !isLoading;
  const totalesMeta = data ? metaEn(data.contraMeta.totales, medida) : null;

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
          <FiltrosDeCorte
            prefijo="analisis"
            valor={cortes}
            onChange={setCortes}
            puntos={data?.puntosVenta ?? []}
            puedeLimpiar={hayCortes}
            onLimpiar={() => {
              setCortes({});
              setDias({});
            }}
          />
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
            {totalesMeta && (
              <span className="text-xs text-muted-foreground tabular-nums">
                {totalesMeta.meta ? `${totalesMeta.cumplimiento}%` : '—'}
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
            <VistaMeta
              datos={data}
              medida={medida}
              cargando={isLoading}
              conRegional={conRegional}
            />
          </TabsContent>
          <TabsContent value="anio" className="flex flex-col gap-4">
            <VistaComparacion
              datos={data?.contraAnioPasado}
              periodo={periodo}
              medida={medida}
              cargando={isLoading}
              conRegional={conRegional}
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
              conRegional={conRegional}
              sinPeriodo="El mes anterior no tiene esos días: es más corto."
              {...etiquetas.mes}
            />
          </TabsContent>
        </div>
      </Tabs>
    </div>
  );
}

/** Una línea que dice qué se está comparando con qué. */
function Contexto({ children }: { children: ReactNode }) {
  return <p className="text-sm text-muted-foreground">{children}</p>;
}

// ── Contra la meta ─────────────────────────────────────────────────────────

function VistaMeta({
  datos,
  medida,
  cargando,
  conRegional,
}: {
  datos?: AnalisisInformacion;
  medida: MedidaAnalisis;
  cargando: boolean;
  conRegional: boolean;
}) {
  const periodo = datos?.periodo;
  const metaPorPunto = !!datos?.metaPorPunto;
  const t = datos ? metaEn(datos.contraMeta.totales, medida) : null;
  // Sin meta no hay cumplimiento ni ritmo que mostrar: se dice, no se pone un 0%.
  const sinMeta = !!t && !t.meta;
  const esperado = periodo?.habilesDelMes
    ? Math.round((periodo.habilesCorridos * 1000) / periodo.habilesDelMes) / 10
    : 0;
  const porQueSinMeta =
    metaPorPunto && medida === 'cantidad'
      ? 'La meta de las tiendas es en pesos'
      : 'No hay meta cargada en el mes';

  return (
    <>
      {periodo && (
        <Contexto>
          Del {rangoEnTexto(periodo.desde, periodo.hasta)}. Lo que se debería llevar es la meta del
          mes por los {periodo.habilesCorridos} de {periodo.habilesDelMes} días hábiles del corte
          que ya pasaron.
          {metaPorPunto &&
            ' La meta es de cada tienda, en pesos: los productos muestran solo lo vendido.'}
        </Contexto>
      )}
      <FranjaCifras
        cargando={cargando}
        cifras={[
          {
            label: 'Meta del mes',
            value: t && !sinMeta ? formatearCorto(t.meta, medida) : '—',
            hint: t ? (sinMeta ? porQueSinMeta : formatear(t.meta, medida)) : undefined,
          },
          {
            label: 'Ventas',
            value: t ? formatearCorto(t.ventas, medida) : '—',
            hint: t ? formatear(t.ventas, medida) : undefined,
          },
          {
            label: 'Cumplimiento',
            value: t && !sinMeta ? `${t.cumplimiento}%` : '—',
            children:
              t && !sinMeta ? (
                <MedidorRitmo porcentaje={t.cumplimiento} esperado={esperado} />
              ) : null,
            hint: sinMeta ? undefined : `La rayita: debería ir en ${esperado}%`,
          },
          {
            label: 'Se debería llevar',
            value: t && !sinMeta ? formatearCorto(t.deberia, medida) : '—',
            hint: t && !sinMeta ? formatear(t.deberia, medida) : undefined,
          },
          {
            label: 'Diferencia',
            value: t && !sinMeta ? <Diferencia valor={t.diferencia} medida={medida} corto /> : '—',
            hint:
              t && !sinMeta
                ? t.diferencia < 0
                  ? 'Falta para ir al día'
                  : 'Adelante de lo esperado'
                : undefined,
          },
        ]}
      />
      <DesgloseMeta
        datos={datos}
        medida={medida}
        cargando={cargando}
        cortes={cortesDe(conRegional, metaPorPunto)}
        metaPorPunto={metaPorPunto}
      />
    </>
  );
}

/**
 * Contra la meta, abierto por regional, por punto de venta (con sus
 * productos), por marca o por producto. En Homecenter la meta es de la
 * tienda: se abre por regional o por punto, y sus productos solo traen lo
 * vendido.
 */
function DesgloseMeta({
  datos,
  medida,
  cargando,
  cortes,
  metaPorPunto,
}: {
  datos?: AnalisisInformacion;
  medida: MedidaAnalisis;
  cargando: boolean;
  cortes: Corte[];
  metaPorPunto: boolean;
}) {
  const [corte, setCorte] = useState<Corte>('punto');
  // Qué puntos cambiaron de como abren: con pocos puntos abren todos (Tmk),
  // con muchos abren cerrados (Claro), para no ver cientos de filas de golpe.
  const [alternados, setAlternados] = useState<Set<string>>(new Set());
  const [todos, setTodos] = useState(false);

  const filas: (FilaMeta & { productos?: FilaMeta[] })[] = filasDelCorte(datos?.contraMeta, corte);
  // Al tocar una columna se ordenan las filas y, dentro de cada una, sus productos.
  // Sin meta, el cumplimiento y lo que se debería llevar quedan vacíos: van al final.
  const columnas = {
    nombre: (fila: MedidaMeta & { label: string }) => fila.label,
    meta: (fila: MedidaMeta) => metaEn(fila, medida).meta || null,
    ventas: (fila: MedidaMeta) => metaEn(fila, medida).ventas,
    cumplimiento: (fila: MedidaMeta) => {
      const m = metaEn(fila, medida);
      return m.meta ? m.cumplimiento : null;
    },
    deberia: (fila: MedidaMeta) => {
      const m = metaEn(fila, medida);
      return m.meta ? m.deberia : null;
    },
    diferencia: (fila: MedidaMeta) => metaEn(fila, medida).diferencia,
  };
  const { ordenadas, orden, cabecera } = useOrden(filas, columnas);
  const ordenarHijos = (hijos: FilaMeta[]) =>
    orden ? ordenarFilas(hijos, columnas[orden.clave], orden.direccion) : hijos;
  const visibles = todos ? ordenadas : ordenadas.slice(0, FILAS_VISIBLES);
  const abrenAbiertos = filas.length <= 3;
  const alternar = (clave: string) =>
    setAlternados((previos) => {
      const siguientes = new Set(previos);
      if (siguientes.has(clave)) siguientes.delete(clave);
      else siguientes.add(clave);
      return siguientes;
    });

  /** `soloVentas`: un producto de Homecenter, que no tiene meta propia. */
  const celdas = (fila: MedidaMeta, soloVentas = false) => {
    const m = metaEn(fila, medida);
    const raya = <span className="text-muted-foreground">—</span>;
    return (
      <>
        <TableCell className="text-right text-muted-foreground tabular-nums">
          {m.meta ? formatear(m.meta, medida) : raya}
        </TableCell>
        <TableCell className="text-right font-medium tabular-nums">
          {formatear(m.ventas, medida)}
        </TableCell>
        <TableCell className="w-40">
          {soloVentas ? (
            <span className="block text-right">{raya}</span>
          ) : m.meta ? (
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
          {m.meta ? formatear(m.deberia, medida) : raya}
        </TableCell>
        <TableCell className="text-right tabular-nums">
          {soloVentas ? raya : <Diferencia valor={m.diferencia} medida={medida} />}
        </TableCell>
      </>
    );
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Desglose</CardTitle>
        <CardDescription>
          {metaPorPunto
            ? 'Cada tienda contra su meta. Haz clic en una para ver lo que vendió cada producto.'
            : 'Lo que tiene meta y lo que vendió sin tenerla.'}
        </CardDescription>
        <div className={ACCION_TARJETA}>
          <ToggleGroup
            value={[corte]}
            onValueChange={(v) => {
              setCorte((v[0] as Corte) ?? 'punto');
              setTodos(false);
            }}
            variant="outline"
            size="sm"
          >
            {CORTES.filter((opcion) => cortes.includes(opcion.value)).map((opcion) => (
              <ToggleGroupItem key={opcion.value} value={opcion.value}>
                {opcion.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
      </CardHeader>
      <CardContent>
        {cargando || !datos ? (
          <Skeleton className="h-56 w-full" />
        ) : !filas.length ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            Sin meta ni ventas en el corte.
          </p>
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHeadOrden {...cabecera('nombre')}>
                    {CORTES.find((c) => c.value === corte)?.label}
                  </TableHeadOrden>
                  <TableHeadOrden {...cabecera('meta')} className="text-right">
                    Meta
                  </TableHeadOrden>
                  <TableHeadOrden {...cabecera('ventas')} className="text-right">
                    Ventas
                  </TableHeadOrden>
                  <TableHeadOrden {...cabecera('cumplimiento')} className="text-right">
                    Cumplimiento
                  </TableHeadOrden>
                  <TableHeadOrden
                    {...cabecera('deberia')}
                    className="hidden text-right lg:table-cell"
                  >
                    Se debería llevar
                  </TableHeadOrden>
                  <TableHeadOrden {...cabecera('diferencia')} className="text-right">
                    Diferencia
                  </TableHeadOrden>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibles.map((fila) => {
                  const conHijos = !!fila.productos?.length;
                  const abierto = conHijos && abrenAbiertos !== alternados.has(fila.key);
                  return (
                    <Fragment key={fila.key}>
                      <TableRow
                        className={cn(conHijos && 'cursor-pointer font-medium')}
                        onClick={conHijos ? () => alternar(fila.key) : undefined}
                      >
                        <TableCell className="max-w-72">
                          <span className="flex min-w-0 items-center gap-1.5">
                            {conHijos && (
                              <ChevronRightIcon
                                className={cn(
                                  'size-4 shrink-0 text-muted-foreground transition-transform',
                                  abierto && 'rotate-90',
                                )}
                                aria-hidden
                              />
                            )}
                            <NombreFila
                              label={fila.label}
                              detalle={
                                corte === 'producto'
                                  ? fila.marca
                                  : corte === 'punto' && cortes.includes('regional')
                                    ? fila.regional
                                    : null
                              }
                            />
                          </span>
                        </TableCell>
                        {celdas(fila)}
                      </TableRow>
                      {abierto &&
                        ordenarHijos(fila.productos ?? []).map((producto) => (
                          <TableRow key={`${fila.key}-${producto.key}`} className="bg-muted/30">
                            <TableCell className="max-w-72 pl-9">
                              <NombreFila label={producto.label} detalle={producto.marca} />
                            </TableCell>
                            {celdas(producto, metaPorPunto)}
                          </TableRow>
                        ))}
                    </Fragment>
                  );
                })}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell>Total</TableCell>
                  {celdas(datos.contraMeta.totales)}
                </TableRow>
              </TableFooter>
            </Table>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>{pieDelCorte(corte, filas.length)}</span>
              {filas.length > FILAS_VISIBLES && (
                <Button variant="ghost" size="sm" onClick={() => setTodos(!todos)}>
                  {todos ? 'Ver menos' : `Ver los ${filas.length}`}
                </Button>
              )}
            </div>
          </>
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
  conRegional,
  etiquetaActual,
  etiquetaAnterior,
  sinPeriodo,
}: {
  datos?: Comparacion;
  periodo?: AnalisisInformacion['periodo'];
  medida: MedidaAnalisis;
  cargando: boolean;
  conRegional: boolean;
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

      <DesgloseComparacion
        datos={datos}
        medida={medida}
        cargando={cargando}
        cortes={cortesDe(conRegional)}
        {...etiquetas}
      />
    </>
  );
}
