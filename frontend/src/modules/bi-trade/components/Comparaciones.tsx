import { Fragment, useState, type ReactNode } from 'react';
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from 'recharts';
import { ArrowDownIcon, ArrowUpIcon, ChevronRightIcon } from 'lucide-react';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableHeadOrden,
  TableRow,
  ToggleGroup,
  ToggleGroupItem,
  type ChartConfig,
} from '@/shared/components/ui';
import { ordenarFilas, useOrden } from '@/shared/hooks';
import { formatoMoneda, formatoMonedaCorta, formatoNumero } from '@/shared/lib/formato';
import { cn } from '@/shared/lib/utils';
import type { Comparacion, CortesDe, FilaComparacion, MedidaComparacion } from '../api';
import { ACCION_TARJETA } from './estilos';

// ── Medidas y formatos ─────────────────────────────────────────────────────

/** Las dos hojas del Power BI miran pesos o unidades; no hay puntos en Tmk. */
export type MedidaAnalisis = 'dinero' | 'cantidad';

export const MEDIDAS_ANALISIS: { value: MedidaAnalisis; label: string }[] = [
  { value: 'dinero', label: 'Dinero' },
  { value: 'cantidad', label: 'Unidades' },
];

export const formatear = (valor: number, medida: MedidaAnalisis) =>
  medida === 'dinero' ? formatoMoneda(valor) : formatoNumero(valor);

export const formatearCorto = (valor: number, medida: MedidaAnalisis) =>
  medida === 'dinero' ? formatoMonedaCorta(valor) : formatoNumero(valor);

/** Espacio que no se parte: la gráfica corta las marcas del eje en los espacios normales. */
const NBSP = ' ';

/** Las marcas del eje: cortas y sin ceros de más («$28 M», «$1.5 M»), para que no se partan. */
export const formatearEje = (valor: number, medida: MedidaAnalisis) => {
  if (medida !== 'dinero') return formatoNumero(valor);
  const abs = Math.abs(valor);
  if (abs >= 1_000_000_000) return `$${Number((valor / 1_000_000_000).toFixed(1))}${NBSP}MM`;
  if (abs >= 1_000_000) return `$${Number((valor / 1_000_000).toFixed(1))}${NBSP}M`;
  if (abs >= 1_000) return `$${Math.round(valor / 1_000)}${NBSP}K`;
  return `$${valor}`;
};

/** Los cuatro números de una comparación en la medida que se mira. */
export const enMedida = (fila: MedidaComparacion, medida: MedidaAnalisis) =>
  medida === 'dinero'
    ? {
        actual: fila.actualDinero,
        anterior: fila.anteriorDinero,
        diferencia: fila.diferenciaDinero,
        variacion: fila.variacionDinero,
      }
    : {
        actual: fila.actualCantidad,
        anterior: fila.anteriorCantidad,
        diferencia: fila.diferenciaCantidad,
        variacion: fila.variacionCantidad,
      };

/**
 * Cuánto cambió, en %: verde con flecha arriba si subió, rojo con flecha abajo
 * si bajó —nunca solo el color—. Sin nada antes no hay contra qué medir, y una
 * raya lo dice mejor que un «100%» inventado.
 */
export function Variacion({ valor, className }: { valor: number | null; className?: string }) {
  if (valor === null) return <span className="text-muted-foreground">—</span>;
  const Icono = valor > 0 ? ArrowUpIcon : ArrowDownIcon;
  return (
    <span
      className={cn(
        'inline-flex items-center justify-end gap-0.5 font-medium',
        valor > 0 && 'text-success',
        valor < 0 && 'text-destructive',
        className,
      )}
    >
      {valor !== 0 && <Icono className="size-3.5 shrink-0" aria-hidden />}
      {valor > 0 ? '+' : valor < 0 ? '−' : ''}
      {/* Con punto, como el resto de porcentajes del tablero. */}
      {Math.abs(valor)}%
    </span>
  );
}

/** Una diferencia con su signo y su color. */
export function Diferencia({
  valor,
  medida,
  corto = false,
}: {
  valor: number;
  medida: MedidaAnalisis;
  corto?: boolean;
}) {
  const texto = (corto ? formatearCorto : formatear)(Math.abs(valor), medida);
  return (
    <span className={cn(valor > 0 && 'text-success', valor < 0 && 'text-destructive')}>
      {valor > 0 ? '+' : valor < 0 ? '−' : ''}
      {texto}
    </span>
  );
}

// ── La franja de cifras ────────────────────────────────────────────────────

export interface Cifra {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  /** Un medidor o adorno debajo del valor. */
  children?: ReactNode;
}

/**
 * Las cifras de arriba de una vista, en una sola franja separada por líneas,
 * como la banda de tarjetas del Power BI pero sin cinco recuadros sueltos.
 */
export function FranjaCifras({ cifras, cargando }: { cifras: Cifra[]; cargando?: boolean }) {
  return (
    <Card className="py-0">
      <CardContent
        className={cn(
          'grid grid-cols-2 gap-px overflow-hidden rounded-xl bg-border p-0',
          cifras.length >= 5
            ? 'lg:grid-cols-5'
            : cifras.length === 4
              ? 'lg:grid-cols-4'
              : 'sm:grid-cols-3',
        )}
      >
        {cifras.map((cifra, i) => (
          <div
            key={cifra.label}
            className={cn(
              'flex min-w-0 flex-col gap-1 bg-card px-5 py-4',
              // Con un número impar de cifras, la última ocupa la fila entera en celular.
              i === cifras.length - 1 && cifras.length % 2 === 1 && 'col-span-2 lg:col-span-1',
            )}
          >
            <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              {cifra.label}
            </span>
            {cargando ? (
              <Skeleton className="h-8 w-24" />
            ) : (
              <span className="truncate text-2xl font-semibold tracking-tight">{cifra.value}</span>
            )}
            {cifra.children}
            {cifra.hint && !cargando && (
              <span className="truncate text-xs text-muted-foreground">{cifra.hint}</span>
            )}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

/**
 * El avance contra la meta con la marca de dónde debería ir: la barra llega a
 * lo vendido y la rayita vertical marca lo que se debería llevar a la fecha.
 */
export function MedidorRitmo({ porcentaje, esperado }: { porcentaje: number; esperado: number }) {
  const relleno = Math.max(0, Math.min(100, porcentaje));
  const marca = Math.max(0, Math.min(100, esperado));
  const alDia = porcentaje >= esperado;
  return (
    <div
      className="relative mt-1 h-2 w-full rounded-full bg-muted"
      role="img"
      aria-label={`${porcentaje}% de la meta; debería ir en ${esperado}%`}
    >
      <div
        className={cn('h-full rounded-full', alDia ? 'bg-success' : 'bg-[var(--chart-1)]')}
        style={{ width: `${relleno}%` }}
      />
      <div
        className="absolute -top-1 h-4 w-0.5 rounded-full bg-foreground"
        style={{ left: `calc(${marca}% - 1px)` }}
      />
    </div>
  );
}

// ── Día por día ────────────────────────────────────────────────────────────

const configuracion = (actual: string, anterior: string) =>
  ({
    actual: { label: actual, color: 'var(--chart-1)' },
    anterior: { label: anterior, color: 'var(--chart-anterior)' },
  }) satisfies ChartConfig;

/**
 * Cada día del corte contra el mismo día del otro periodo, en dos líneas: lo
 * de ahora en el color del canal y lo de antes en gris. Al pasar el cursor una
 * guía vertical marca el día y el recuadro trae los dos valores y la
 * diferencia. Con un solo día no hay línea que trazar: las cifras de arriba ya
 * son ese día.
 */
export function LineasPorDia({
  dias,
  medida,
  etiquetaActual,
  etiquetaAnterior,
}: {
  dias: Comparacion['porDia'];
  medida: MedidaAnalisis;
  etiquetaActual: string;
  etiquetaAnterior: string;
}) {
  if (dias.length < 2) {
    return (
      <p className="py-6 text-center text-sm text-muted-foreground">
        El corte es de un solo día: las cifras de arriba son ese día. Amplía el corte para ver la
        comparación día por día.
      </p>
    );
  }
  const config = configuracion(etiquetaActual, etiquetaAnterior);
  const datos = dias.map((d) => ({
    dia: d.dia,
    actual: medida === 'dinero' ? d.actualDinero : d.actualCantidad,
    anterior: medida === 'dinero' ? d.anteriorDinero : d.anteriorCantidad,
  }));
  // Con pocos días cada punto se marca; con muchos, la línea sola se lee mejor.
  const puntos = datos.length <= 12;
  const punto = (color: string) =>
    puntos ? { r: 4, fill: color, stroke: 'var(--card)', strokeWidth: 2 } : false;
  return (
    <ChartContainer config={config} className="aspect-auto h-72 w-full">
      <LineChart data={datos} margin={{ left: 4, right: 12, top: 12, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--border)" />
        <XAxis dataKey="dia" tickLine={false} axisLine={false} tickMargin={8} minTickGap={4} />
        <YAxis
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          width={56}
          tickFormatter={(valor: number) => formatearEje(valor, medida)}
        />
        <ChartTooltip
          cursor={{ stroke: 'var(--muted-foreground)', strokeWidth: 1 }}
          content={({ active, payload }) => {
            const dia = payload?.[0]?.payload as (typeof datos)[number] | undefined;
            if (!active || !dia) return null;
            return (
              <Recuadro titulo={`Día ${dia.dia}`}>
                <LineaSerie color="var(--chart-1)" nombre={etiquetaActual}>
                  {formatear(dia.actual, medida)}
                </LineaSerie>
                <LineaSerie color="var(--chart-anterior)" nombre={etiquetaAnterior}>
                  {formatear(dia.anterior, medida)}
                </LineaSerie>
                <div className="mt-1 flex justify-between gap-4 border-t pt-1">
                  <span className="text-muted-foreground">Diferencia</span>
                  <Diferencia valor={dia.actual - dia.anterior} medida={medida} />
                </div>
              </Recuadro>
            );
          }}
        />
        <ChartLegend content={<ChartLegendContent />} />
        {/* Lo de antes primero, para que lo de ahora quede encima donde se cruzan. */}
        <Line
          dataKey="anterior"
          type="monotone"
          stroke="var(--color-anterior)"
          strokeWidth={2}
          strokeLinecap="round"
          dot={punto('var(--color-anterior)')}
          activeDot={{ r: 5, stroke: 'var(--card)', strokeWidth: 2 }}
        />
        <Line
          dataKey="actual"
          type="monotone"
          stroke="var(--color-actual)"
          strokeWidth={2}
          strokeLinecap="round"
          dot={punto('var(--color-actual)')}
          activeDot={{ r: 5, stroke: 'var(--card)', strokeWidth: 2 }}
        />
      </LineChart>
    </ChartContainer>
  );
}

/** El recuadro de un tooltip: el valor manda, el nombre de la serie lo acompaña. */
export function Recuadro({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <div className="grid min-w-44 gap-1 rounded-lg border bg-background px-3 py-2 text-xs shadow-xl">
      <p className="font-medium first-letter:uppercase">{titulo}</p>
      {children}
    </div>
  );
}

/** Una serie en el tooltip, con una rayita de su color: nunca el texto en color. */
export function LineaSerie({
  color,
  nombre,
  children,
}: {
  color: string;
  nombre: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="flex items-center gap-1.5 text-muted-foreground">
        <span className="h-0.5 w-3 rounded-full" style={{ backgroundColor: color }} />
        {nombre}
      </span>
      <span className="font-mono font-medium tabular-nums">{children}</span>
    </div>
  );
}

// ── El desglose ────────────────────────────────────────────────────────────

/** Por dónde se abre una comparación. */
export type Corte = 'regional' | 'punto' | 'marca' | 'producto';

export const CORTES: { value: Corte; label: string }[] = [
  { value: 'regional', label: 'Regional' },
  { value: 'punto', label: 'Punto de venta' },
  { value: 'marca', label: 'Marca' },
  { value: 'producto', label: 'Producto' },
];

/**
 * Los cortes que tiene un canal: Tmk no corta por regional (sus dos puntos
 * son la misma, «Nacional»), y la meta de Homecenter es de la tienda, así que
 * contra la meta no se abre por marca ni por producto.
 */
export const cortesDe = (conRegional: boolean, soloTiendas = false): Corte[] =>
  CORTES.map((c) => c.value).filter(
    (c) => (conRegional || c !== 'regional') && (!soloTiendas || c === 'regional' || c === 'punto'),
  );

/** Las filas de un corte; las de punto de venta traen sus productos adentro. */
export const filasDelCorte = <F,>(
  datos: CortesDe<F> | undefined,
  corte: Corte,
): (F & { productos?: F[] })[] => {
  if (!datos) return [];
  if (corte === 'punto') return datos.porPuntoVenta;
  // Las demás no traen productos adentro: el campo, sencillamente, no está.
  const filas =
    corte === 'regional'
      ? datos.porRegional
      : corte === 'marca'
        ? datos.porMarca
        : datos.porProducto;
  return filas as (F & { productos?: F[] })[];
};

/** Cuántas filas se ven antes de «Ver todos». */
export const FILAS_VISIBLES = 12;

const NOMBRES_DEL_CORTE: Record<Corte, [string, string]> = {
  regional: ['regional', 'regionales'],
  punto: ['punto de venta', 'puntos de venta'],
  marca: ['marca', 'marcas'],
  producto: ['producto', 'productos'],
};

/**
 * La nota debajo de un desglose: cuántas filas hay y, si los puntos se abren
 * en sus productos, que se abren.
 */
export const pieDelCorte = (corte: Corte, cuantas: number, seAbren = corte === 'punto') => {
  const [una, varias] = NOMBRES_DEL_CORTE[corte];
  const conteo = `${cuantas} ${cuantas === 1 ? una : varias}, de mayor a menor venta.`;
  return seAbren ? `${conteo} Haz clic en un punto para ver sus productos.` : conteo;
};

/** Lo que va al lado del nombre de una fila: la marca de un producto o la regional de un punto. */
export function NombreFila({
  label,
  detalle,
  negrita = false,
}: {
  label: string;
  detalle?: string | null;
  negrita?: boolean;
}) {
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <span className={cn('truncate', negrita && 'font-medium')} title={label}>
        {label}
      </span>
      {detalle && (
        <span className="shrink-0 text-xs font-normal text-muted-foreground">{detalle}</span>
      )}
    </span>
  );
}

/**
 * Lo de antes y lo de ahora de cada fila, en dos barras finas a la misma
 * escala de toda la tabla: se ve de un vistazo quién creció y quién no.
 */
function BarrasFila({
  actual,
  anterior,
  maximo,
}: {
  actual: number;
  anterior: number;
  maximo: number;
}) {
  const ancho = (valor: number) => `${maximo ? Math.max(0, (valor / maximo) * 100) : 0}%`;
  return (
    <div className="flex w-full min-w-24 flex-col gap-0.5" aria-hidden>
      <div
        className="h-1.5 rounded-full bg-[var(--chart-anterior)]"
        style={{ width: ancho(anterior) }}
      />
      <div className="h-1.5 rounded-full bg-[var(--chart-1)]" style={{ width: ancho(actual) }} />
    </div>
  );
}

/**
 * La comparación abierta por punto de venta (con sus productos), por marca o
 * por producto. Reemplaza las gráficas de barras y las tablas sueltas del
 * Power BI por una sola tabla con barras: los números y la forma, juntos.
 */
export function DesgloseComparacion({
  datos,
  medida,
  etiquetaActual,
  etiquetaAnterior,
  cargando,
  cortes = cortesDe(false),
}: {
  datos?: Comparacion;
  medida: MedidaAnalisis;
  etiquetaActual: string;
  etiquetaAnterior: string;
  cargando: boolean;
  /** Los cortes que ofrece el canal (ver `cortesDe`). */
  cortes?: Corte[];
}) {
  const [corte, setCorte] = useState<Corte>('punto');
  const [abiertos, setAbiertos] = useState<Set<string>>(new Set());
  const [todos, setTodos] = useState(false);

  const filas: (FilaComparacion & { productos?: FilaComparacion[] })[] = filasDelCorte(
    datos,
    corte,
  );
  // Al tocar una columna se ordenan las filas y, dentro de cada una, sus productos.
  const columnas = {
    nombre: (fila: MedidaComparacion & { label: string }) => fila.label,
    anterior: (fila: MedidaComparacion) => enMedida(fila, medida).anterior,
    actual: (fila: MedidaComparacion) => enMedida(fila, medida).actual,
    diferencia: (fila: MedidaComparacion) => enMedida(fila, medida).diferencia,
    variacion: (fila: MedidaComparacion) => enMedida(fila, medida).variacion,
  };
  const { ordenadas, orden, cabecera } = useOrden(filas, columnas);
  const ordenarHijos = (hijos: FilaComparacion[]) =>
    orden ? ordenarFilas(hijos, columnas[orden.clave], orden.direccion) : hijos;
  const visibles = todos ? ordenadas : ordenadas.slice(0, FILAS_VISIBLES);
  // La escala de las barras: la cifra más alta de lo que se ve, incluidos los productos abiertos.
  const maximo = Math.max(
    0,
    ...filas.flatMap((fila) => {
      const { actual, anterior } = enMedida(fila, medida);
      return [actual, anterior];
    }),
  );
  const maximoHijos = Math.max(
    0,
    ...filas.flatMap((fila) =>
      (fila.productos ?? []).flatMap((p) => {
        const { actual, anterior } = enMedida(p, medida);
        return [actual, anterior];
      }),
    ),
  );

  const alternar = (clave: string) =>
    setAbiertos((previos) => {
      const siguientes = new Set(previos);
      if (siguientes.has(clave)) siguientes.delete(clave);
      else siguientes.add(clave);
      return siguientes;
    });

  const celdas = (fila: MedidaComparacion, escala: number) => {
    const { actual, anterior, diferencia, variacion } = enMedida(fila, medida);
    return (
      <>
        <TableCell className="hidden w-40 md:table-cell">
          <BarrasFila actual={actual} anterior={anterior} maximo={escala} />
        </TableCell>
        <TableCell className="text-right text-muted-foreground tabular-nums">
          {formatear(anterior, medida)}
        </TableCell>
        <TableCell className="text-right font-medium tabular-nums">
          {formatear(actual, medida)}
        </TableCell>
        <TableCell className="text-right tabular-nums">
          <Diferencia valor={diferencia} medida={medida} />
        </TableCell>
        <TableCell className="text-right tabular-nums">
          <Variacion valor={variacion} />
        </TableCell>
      </>
    );
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Desglose</CardTitle>
        <CardDescription>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-1.5 w-3 rounded-full bg-[var(--chart-anterior)]" />
            {etiquetaAnterior}
          </span>
          <span className="mx-2 text-border">|</span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-1.5 w-3 rounded-full bg-[var(--chart-1)]" />
            {etiquetaActual}
          </span>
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
          <p className="py-8 text-center text-sm text-muted-foreground">Sin ventas en el corte.</p>
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHeadOrden {...cabecera('nombre')}>
                    {CORTES.find((c) => c.value === corte)?.label}
                  </TableHeadOrden>
                  <TableHead className="hidden md:table-cell">
                    <span className="sr-only">Comparación</span>
                  </TableHead>
                  <TableHeadOrden {...cabecera('anterior')} className="text-right">
                    {etiquetaAnterior}
                  </TableHeadOrden>
                  <TableHeadOrden {...cabecera('actual')} className="text-right">
                    {etiquetaActual}
                  </TableHeadOrden>
                  <TableHeadOrden {...cabecera('diferencia')} className="text-right">
                    Diferencia
                  </TableHeadOrden>
                  <TableHeadOrden {...cabecera('variacion')} className="text-right">
                    Variación
                  </TableHeadOrden>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibles.map((fila) => {
                  const abierto = abiertos.has(fila.key);
                  const conHijos = !!fila.productos?.length;
                  return (
                    <Fragment key={fila.key}>
                      <TableRow
                        className={cn(conHijos && 'cursor-pointer font-medium')}
                        onClick={conHijos ? () => alternar(fila.key) : undefined}
                      >
                        <TableCell className="max-w-64">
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
                        {celdas(fila, maximo)}
                      </TableRow>
                      {abierto &&
                        ordenarHijos(fila.productos ?? []).map((producto) => (
                          <TableRow key={`${fila.key}-${producto.key}`} className="bg-muted/30">
                            <TableCell className="max-w-64 pl-9">
                              <NombreFila label={producto.label} detalle={producto.marca} />
                            </TableCell>
                            {celdas(producto, maximoHijos)}
                          </TableRow>
                        ))}
                    </Fragment>
                  );
                })}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell>Total</TableCell>
                  {celdas(datos.totales, 0)}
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
