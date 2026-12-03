import { useState } from 'react';
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from 'recharts';
import { XIcon } from 'lucide-react';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ChartContainer,
  ChartTooltip,
  Field,
  FieldLabel,
  Input,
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
  type ChartConfig,
} from '@/shared/components/ui';
import { Encabezado, Kpi } from '@/shared/components/layout';
import { cn } from '@/shared/lib/utils';
import type { CeldaVariacion, CortesAnalisis, FilaVariacion, Variaciones } from '../api';
import { useOpciones, useProductos, useVariaciones } from '../hooks';
import { CampoSelect } from '../components/CampoSelect';
import { HojasBi } from '../components/HojasBi';
import { desdeValorMes } from '../components/SelectorMes';
import {
  MEDIDAS_ANALISIS,
  Variacion,
  formatear,
  formatearCorto,
  type MedidaAnalisis,
} from '../components/Comparaciones';

const configuracion = {
  ventas: { label: 'Ventas', color: 'var(--chart-1)' },
} satisfies ChartConfig;

const abreviado = (nombre: string) => nombre.slice(0, 3);

const valorDe = (celda: CeldaVariacion, medida: MedidaAnalisis) =>
  medida === 'dinero' ? celda.dinero : celda.cantidad;

const variacionDe = (celda: CeldaVariacion, medida: MedidaAnalisis) =>
  medida === 'dinero' ? celda.variacionDinero : celda.variacionCantidad;

/**
 * «Variaciones», la hoja del Power BI de Tmk e Ecommerce.
 *
 * Lo vendido mes a mes y cuánto cambió contra el mes anterior, en total, por
 * punto de venta, por marca y por producto. El primer mes del rango también
 * tiene variación: se compara contra el mes de antes, aunque no se muestre.
 */
export default function VariacionesPage() {
  const [rango, setRango] = useState<{ desde?: string; hasta?: string }>({});
  const [cortes, setCortes] = useState<CortesAnalisis>({});
  const [medida, setMedida] = useState<MedidaAnalisis>('dinero');

  const { data, isLoading, isFetching } = useVariaciones({ ...rango, ...cortes });
  const { data: opciones } = useOpciones();
  const { data: productos = [] } = useProductos();
  const hayCortes = Object.values(cortes).some(Boolean) || !!rango.desde || !!rango.hasta;

  const total = data ? (medida === 'dinero' ? data.totales.dinero : data.totales.cantidad) : 0;
  const meses = data?.meses.length ?? 0;
  const ultima = data?.serie.at(-1);

  return (
    <div className="flex flex-col gap-6">
      <Encabezado
        titulo="Variaciones"
        descripcion="Lo vendido cada mes y cuánto cambió contra el mes anterior."
      />

      <HojasBi />

      <Card className="py-4">
        <CardContent className="flex flex-wrap items-end gap-3">
          <CampoMes
            id="variaciones-desde"
            label="Desde"
            valor={rango.desde ?? data?.periodo.desde ?? ''}
            onChange={(desde) => setRango({ ...rango, desde })}
          />
          <CampoMes
            id="variaciones-hasta"
            label="Hasta"
            valor={rango.hasta ?? data?.periodo.hasta ?? ''}
            onChange={(hasta) => setRango({ ...rango, hasta })}
          />
          <CampoSelect
            id="variaciones-pdv"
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
            id="variaciones-marca"
            label="Marca"
            placeholder="Todas las marcas"
            value={cortes.marca ?? ''}
            onChange={(v) => setCortes({ ...cortes, marca: v, id_producto: '' })}
            opciones={(opciones?.marcas ?? []).map((m) => ({ value: m, label: m }))}
          />
          <CampoSelect
            id="variaciones-producto"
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
              setRango({});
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

      <div className="grid gap-4 sm:grid-cols-3">
        <Kpi
          label={`Vendido en ${meses} ${meses === 1 ? 'mes' : 'meses'}`}
          cargando={isLoading}
          value={formatearCorto(total, medida)}
          hint={formatear(total, medida)}
        />
        <Kpi
          label="Promedio por mes"
          cargando={isLoading}
          value={formatearCorto(meses ? Math.round(total / meses) : 0, medida)}
        />
        <Kpi
          label={data ? `${data.meses.at(-1)?.nombre} contra el mes anterior` : 'Último mes'}
          cargando={isLoading}
          value={ultima ? <Variacion valor={variacionDe(ultima, medida)} /> : '—'}
          hint={ultima ? formatear(valorDe(ultima, medida), medida) : undefined}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Ventas por mes</CardTitle>
          <CardDescription>Pasa el cursor por un mes para ver cuánto cambió.</CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading || !data ? (
            <Skeleton className="h-64 w-full" />
          ) : (
            <GraficaMeses datos={data} medida={medida} />
          )}
        </CardContent>
      </Card>

      <MatrizVariaciones
        titulo="Por punto de venta"
        encabezado="Punto de venta"
        filas={data?.porPuntoVenta ?? []}
        datos={data}
        medida={medida}
        cargando={isLoading}
      />
      <MatrizVariaciones
        titulo="Por marca"
        encabezado="Marca"
        filas={data?.porMarca ?? []}
        datos={data}
        medida={medida}
        cargando={isLoading}
      />
      <MatrizVariaciones
        titulo="Por producto"
        encabezado="Producto"
        filas={data?.porProducto ?? []}
        datos={data}
        medida={medida}
        cargando={isLoading}
      />
    </div>
  );
}

/** Un mes, con el `<input type="month">` del navegador. */
function CampoMes({
  id,
  label,
  valor,
  onChange,
}: {
  id: string;
  label: string;
  valor: string;
  onChange: (valor: string) => void;
}) {
  return (
    <Field className="w-40">
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        type="month"
        value={valor}
        onChange={(e) => {
          // Un mes a medio escribir no debe recargar la hoja.
          if (desdeValorMes(e.target.value)) onChange(e.target.value);
        }}
      />
    </Field>
  );
}

function GraficaMeses({ datos, medida }: { datos: Variaciones; medida: MedidaAnalisis }) {
  const puntos = datos.meses.map((mes, i) => ({
    etiqueta: `${abreviado(mes.nombre)} ${String(mes.anio).slice(2)}`,
    nombre: `${mes.nombre} de ${mes.anio}`,
    ventas: valorDe(datos.serie[i], medida),
    variacion: variacionDe(datos.serie[i], medida),
  }));
  return (
    <ChartContainer config={configuracion} className="aspect-auto h-64 w-full">
      <AreaChart data={puntos} margin={{ left: 4, right: 12, top: 8, bottom: 4 }}>
        <defs>
          <linearGradient id="degradado-meses" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-ventas)" stopOpacity={0.3} />
            <stop offset="100%" stopColor="var(--color-ventas)" stopOpacity={0.03} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} stroke="var(--border)" />
        <XAxis dataKey="etiqueta" tickLine={false} axisLine={false} tickMargin={8} />
        <YAxis
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          width={58}
          tickFormatter={(valor: number) => formatearCorto(valor, medida)}
        />
        <ChartTooltip
          cursor
          content={({ active, payload }) => {
            const punto = payload?.[0]?.payload as (typeof puntos)[number] | undefined;
            if (!active || !punto) return null;
            return (
              <div className="grid min-w-40 gap-1 rounded-lg border bg-background px-2.5 py-1.5 text-xs shadow-xl">
                <p className="font-medium first-letter:uppercase">{punto.nombre}</p>
                <p className="font-mono tabular-nums">{formatear(punto.ventas, medida)}</p>
                <p className="flex items-center gap-1 text-muted-foreground">
                  Contra el mes anterior: <Variacion valor={punto.variacion} />
                </p>
              </div>
            );
          }}
        />
        <Area
          dataKey="ventas"
          type="monotone"
          stroke="var(--color-ventas)"
          strokeWidth={2}
          fill="url(#degradado-meses)"
          dot={{ r: 3, fill: 'var(--color-ventas)' }}
        />
      </AreaChart>
    </ChartContainer>
  );
}

/** La celda de la variación, pintada como en el Power BI: verde si subió, roja si bajó. */
function CeldaVar({ valor }: { valor: number | null }) {
  return (
    <TableCell
      className={cn(
        'border-l text-right text-xs',
        valor !== null && valor > 0 && 'bg-success/10',
        valor !== null && valor < 0 && 'bg-destructive/10',
      )}
    >
      <Variacion valor={valor} />
    </TableCell>
  );
}

/**
 * La matriz del Power BI: una fila por punto de venta, marca o producto y,
 * por cada mes, lo vendido y cuánto cambió contra el mes anterior. Los meses
 * van agrupados por año, y la primera columna se queda fija al desplazarse.
 */
function MatrizVariaciones({
  titulo,
  encabezado,
  filas,
  datos,
  medida,
  cargando,
}: {
  titulo: string;
  encabezado: string;
  filas: FilaVariacion[];
  datos?: Variaciones;
  medida: MedidaAnalisis;
  cargando: boolean;
}) {
  const anios = Object.entries(
    (datos?.meses ?? []).reduce<Record<number, number>>((cuenta, mes) => {
      cuenta[mes.anio] = (cuenta[mes.anio] ?? 0) + 1;
      return cuenta;
    }, {}),
  );
  const fija = 'sticky left-0 z-10 bg-card';

  return (
    <Card>
      <CardHeader>
        <CardTitle>{titulo}</CardTitle>
        <CardDescription>
          Ventas de cada mes y su variación contra el mes anterior. Desplázate a la derecha para ver
          más meses.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {cargando || !datos ? (
          <Skeleton className="h-48 w-full" />
        ) : !filas.length ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            Sin ventas en esos meses.
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className={fija} />
                {anios.map(([anio, cuantos]) => (
                  <TableHead key={anio} colSpan={cuantos * 2} className="border-l text-center">
                    {anio}
                  </TableHead>
                ))}
                <TableHead className="border-l" />
              </TableRow>
              <TableRow>
                <TableHead className={fija} />
                {datos.meses.map((mes) => (
                  <TableHead
                    key={mes.valor}
                    colSpan={2}
                    className="border-l text-center capitalize"
                  >
                    {mes.nombre}
                  </TableHead>
                ))}
                <TableHead className="border-l text-right">Total</TableHead>
              </TableRow>
              <TableRow>
                <TableHead className={cn(fija, 'min-w-48')}>{encabezado}</TableHead>
                {datos.meses.map((mes) => [
                  <TableHead key={`${mes.valor}-v`} className="border-l text-right">
                    Ventas
                  </TableHead>,
                  <TableHead key={`${mes.valor}-p`} className="text-right">
                    Var
                  </TableHead>,
                ])}
                <TableHead className="border-l" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {filas.map((fila) => (
                <TableRow key={fila.key}>
                  <TableCell className={cn(fija, 'max-w-64 truncate')} title={fila.label}>
                    {fila.label}
                    {fila.marca && (
                      <span className="ml-1.5 text-xs text-muted-foreground">{fila.marca}</span>
                    )}
                  </TableCell>
                  {fila.meses.map((celda, i) => [
                    <TableCell
                      key={`${datos.meses[i].valor}-v`}
                      className="border-l text-right tabular-nums"
                    >
                      {valorDe(celda, medida) ? formatear(valorDe(celda, medida), medida) : ''}
                    </TableCell>,
                    <CeldaVar
                      key={`${datos.meses[i].valor}-p`}
                      valor={variacionDe(celda, medida)}
                    />,
                  ])}
                  <TableCell className="border-l text-right font-medium tabular-nums">
                    {formatear(medida === 'dinero' ? fila.totalDinero : fila.totalCantidad, medida)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell className={fija}>Total</TableCell>
                {datos.serie.map((celda, i) => [
                  <TableCell
                    key={`${datos.meses[i].valor}-v`}
                    className="border-l text-right tabular-nums"
                  >
                    {formatear(valorDe(celda, medida), medida)}
                  </TableCell>,
                  <CeldaVar key={`${datos.meses[i].valor}-p`} valor={variacionDe(celda, medida)} />,
                ])}
                <TableCell className="border-l text-right tabular-nums">
                  {formatear(
                    medida === 'dinero' ? datos.totales.dinero : datos.totales.cantidad,
                    medida,
                  )}
                </TableCell>
              </TableRow>
            </TableFooter>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
