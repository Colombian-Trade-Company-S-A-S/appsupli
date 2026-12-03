import { Fragment, type ReactNode } from 'react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts';
import { ArrowDownIcon, ArrowUpIcon } from 'lucide-react';
import {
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
  TableRow,
  type ChartConfig,
} from '@/shared/components/ui';
import { formatoMoneda, formatoMonedaCorta, formatoNumero } from '@/shared/lib/formato';
import { cn } from '@/shared/lib/utils';
import type { Comparacion, FilaComparacion, MedidaComparacion } from '../api';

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
 * Cuánto cambió, en %: verde si subió, rojo si bajó. Sin nada antes no hay
 * contra qué medir, y una raya lo dice mejor que un «100%» inventado.
 */
export function Variacion({ valor, className }: { valor: number | null; className?: string }) {
  if (valor === null) return <span className="text-muted-foreground">—</span>;
  const Icono = valor > 0 ? ArrowUpIcon : ArrowDownIcon;
  return (
    <span
      className={cn(
        'inline-flex items-center justify-end gap-0.5 tabular-nums',
        valor > 0 && 'text-success',
        valor < 0 && 'text-destructive',
        className,
      )}
    >
      {valor !== 0 && <Icono className="size-3" aria-hidden />}
      {formatoNumero(Math.abs(valor))}%
    </span>
  );
}

/** Una diferencia con su signo y su color. */
export function Diferencia({ valor, medida }: { valor: number; medida: MedidaAnalisis }) {
  return (
    <span
      className={cn('tabular-nums', valor > 0 && 'text-success', valor < 0 && 'text-destructive')}
    >
      {valor > 0 ? '+' : ''}
      {formatear(valor, medida)}
    </span>
  );
}

/** El recuadro del tooltip de las gráficas: cada serie con su color y su valor. */
function TooltipMedida({
  active,
  payload,
  titulo,
  config,
  medida,
}: {
  active?: boolean;
  payload?: { dataKey?: string | number; value?: number; payload?: Record<string, unknown> }[];
  titulo: (dato: Record<string, unknown>) => string;
  config: ChartConfig;
  medida: MedidaAnalisis;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="grid min-w-40 gap-1.5 rounded-lg border bg-background px-2.5 py-1.5 text-xs shadow-xl">
      <p className="font-medium">{titulo(payload[0].payload ?? {})}</p>
      {payload.map((item) => {
        const clave = String(item.dataKey);
        return (
          <div key={clave} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <span
                className="size-2.5 rounded-[2px]"
                style={{ backgroundColor: `var(--color-${clave})` }}
              />
              {config[clave]?.label}
            </span>
            <span className="font-mono font-medium tabular-nums">
              {formatear(Number(item.value ?? 0), medida)}
            </span>
          </div>
        );
      })}
    </div>
  );
}

const configuracion = (actual: string, anterior: string) =>
  ({
    actual: { label: actual, color: 'var(--chart-1)' },
    anterior: { label: anterior, color: 'var(--chart-3)' },
  }) satisfies ChartConfig;

/** Día por día: el corte contra los mismos días del otro periodo. */
export function GraficaPorDia({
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
  const config = configuracion(etiquetaActual, etiquetaAnterior);
  const datos = dias.map((d) => ({
    dia: d.dia,
    actual: medida === 'dinero' ? d.actualDinero : d.actualCantidad,
    anterior: medida === 'dinero' ? d.anteriorDinero : d.anteriorCantidad,
  }));
  return (
    <ChartContainer config={config} className="aspect-auto h-64 w-full">
      <AreaChart data={datos} margin={{ left: 4, right: 12, top: 8, bottom: 4 }}>
        <defs>
          {(['actual', 'anterior'] as const).map((clave) => (
            <linearGradient key={clave} id={`degradado-${clave}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={`var(--color-${clave})`} stopOpacity={0.3} />
              <stop offset="100%" stopColor={`var(--color-${clave})`} stopOpacity={0.03} />
            </linearGradient>
          ))}
        </defs>
        <CartesianGrid vertical={false} stroke="var(--border)" />
        <XAxis dataKey="dia" tickLine={false} axisLine={false} tickMargin={8} minTickGap={12} />
        <YAxis
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          width={58}
          tickFormatter={(valor: number) => formatearCorto(valor, medida)}
        />
        <ChartTooltip
          cursor
          content={
            <TooltipMedida
              config={config}
              medida={medida}
              titulo={(dato) => `Día ${String(dato.dia)}`}
            />
          }
        />
        <ChartLegend content={<ChartLegendContent />} />
        <Area
          dataKey="anterior"
          type="monotone"
          stroke="var(--color-anterior)"
          strokeWidth={2}
          fill="url(#degradado-anterior)"
          dot={false}
        />
        <Area
          dataKey="actual"
          type="monotone"
          stroke="var(--color-actual)"
          strokeWidth={2}
          fill="url(#degradado-actual)"
          dot={false}
        />
      </AreaChart>
    </ChartContainer>
  );
}

/** Barras del corte contra el otro periodo, de mayor a menor: por marca o por producto. */
export function BarrasComparacion({
  filas,
  medida,
  etiquetaActual,
  etiquetaAnterior,
  maximo = 10,
}: {
  filas: FilaComparacion[];
  medida: MedidaAnalisis;
  etiquetaActual: string;
  etiquetaAnterior: string;
  maximo?: number;
}) {
  const config = configuracion(etiquetaActual, etiquetaAnterior);
  const datos = filas
    .map((fila) => ({ label: fila.label, ...enMedida(fila, medida) }))
    .filter((fila) => fila.actual || fila.anterior)
    .sort((a, b) => Math.max(b.actual, b.anterior) - Math.max(a.actual, a.anterior))
    .slice(0, maximo);
  if (!datos.length) {
    return (
      <p className="py-8 text-center text-sm text-muted-foreground">Sin ventas en el corte.</p>
    );
  }
  return (
    <ChartContainer
      config={config}
      className="aspect-auto w-full"
      style={{ height: datos.length * 44 + 48 }}
    >
      <BarChart data={datos} layout="vertical" margin={{ left: 4, right: 16, top: 4, bottom: 4 }}>
        <CartesianGrid horizontal={false} stroke="var(--border)" />
        <XAxis
          type="number"
          tickLine={false}
          axisLine={false}
          tickFormatter={(valor: number) => formatearCorto(valor, medida)}
        />
        <YAxis
          type="category"
          dataKey="label"
          tickLine={false}
          axisLine={false}
          width={150}
          tick={{ fontSize: 11 }}
          tickFormatter={(texto: string) => (texto.length > 24 ? `${texto.slice(0, 23)}…` : texto)}
        />
        <ChartTooltip
          cursor={{ fill: 'var(--muted)', opacity: 0.4 }}
          content={
            <TooltipMedida config={config} medida={medida} titulo={(dato) => String(dato.label)} />
          }
        />
        <ChartLegend content={<ChartLegendContent />} />
        <Bar dataKey="anterior" fill="var(--color-anterior)" radius={[0, 3, 3, 0]} barSize={12} />
        <Bar dataKey="actual" fill="var(--color-actual)" radius={[0, 3, 3, 0]} barSize={12} />
      </BarChart>
    </ChartContainer>
  );
}

/**
 * La tabla de una comparación: una fila por punto de venta con sus productos
 * debajo, o una fila por marca. Como en el Power BI, primero lo de antes y
 * después lo de ahora.
 */
export function TablaComparacion({
  titulo,
  descripcion,
  encabezado,
  filas,
  totales,
  medida,
  etiquetaActual,
  etiquetaAnterior,
  cargando,
  accion,
}: {
  titulo: string;
  descripcion?: string;
  encabezado: string;
  filas: (FilaComparacion & { productos?: FilaComparacion[] })[];
  totales?: MedidaComparacion;
  medida: MedidaAnalisis;
  etiquetaActual: string;
  etiquetaAnterior: string;
  cargando?: boolean;
  accion?: ReactNode;
}) {
  const celdas = (fila: MedidaComparacion) => {
    const { actual, anterior, diferencia, variacion } = enMedida(fila, medida);
    return (
      <>
        <TableCell className="text-right tabular-nums">{formatear(anterior, medida)}</TableCell>
        <TableCell className="text-right tabular-nums">{formatear(actual, medida)}</TableCell>
        <TableCell className="text-right">
          <Diferencia valor={diferencia} medida={medida} />
        </TableCell>
        <TableCell className="text-right">
          <Variacion valor={variacion} />
        </TableCell>
      </>
    );
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{titulo}</CardTitle>
        {descripcion && <CardDescription>{descripcion}</CardDescription>}
        {accion}
      </CardHeader>
      <CardContent>
        {cargando ? (
          <Skeleton className="h-40 w-full" />
        ) : !filas.length ? (
          <p className="py-8 text-center text-sm text-muted-foreground">Sin ventas en el corte.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{encabezado}</TableHead>
                <TableHead className="text-right">{etiquetaAnterior}</TableHead>
                <TableHead className="text-right">{etiquetaActual}</TableHead>
                <TableHead className="text-right">Diferencia</TableHead>
                <TableHead className="text-right">Variación</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filas.map((fila) => (
                <Fragment key={fila.key}>
                  <TableRow className={cn(fila.productos && 'bg-muted/40 font-medium')}>
                    <TableCell className="max-w-72 truncate" title={fila.label}>
                      {fila.label}
                    </TableCell>
                    {celdas(fila)}
                  </TableRow>
                  {fila.productos?.map((producto) => (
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
  );
}
