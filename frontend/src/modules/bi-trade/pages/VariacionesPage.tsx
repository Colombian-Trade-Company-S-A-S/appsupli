import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, XAxis, YAxis } from 'recharts';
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
import { Encabezado } from '@/shared/components/layout';
import { cn } from '@/shared/lib/utils';
import type { CeldaVariacion, CortesAnalisis, FilaVariacion, Variaciones } from '../api';
import { useOpciones, useProductos, useVariaciones } from '../hooks';
import { CampoSelect } from '../components/CampoSelect';
import { HojasBi } from '../components/HojasBi';
import { aValorMes, desdeValorMes, mesActual, type Mes } from '../components/SelectorMes';
import { ACCION_TARJETA } from '../components/estilos';
import {
  CORTES,
  FranjaCifras,
  LineaSerie,
  MEDIDAS_ANALISIS,
  Recuadro,
  Variacion,
  formatear,
  formatearCorto,
  formatearEje,
  type Corte,
  type MedidaAnalisis,
} from '../components/Comparaciones';

const configuracion = {
  ventas: { label: 'Ventas', color: 'var(--chart-1)' },
} satisfies ChartConfig;

const valorDe = (celda: CeldaVariacion, medida: MedidaAnalisis) =>
  medida === 'dinero' ? celda.dinero : celda.cantidad;

const variacionDe = (celda: CeldaVariacion, medida: MedidaAnalisis) =>
  medida === 'dinero' ? celda.variacionDinero : celda.variacionCantidad;

/** Corre un mes n posiciones. */
const correr = ({ anio, mes }: Mes, pasos: number): Mes => {
  const indice = anio * 12 + (mes - 1) + pasos;
  return { anio: Math.floor(indice / 12), mes: (indice % 12) + 1 };
};

/** Los rangos de siempre, para no escribir fechas. */
const RANGOS = [
  { value: '6', label: '6 meses' },
  { value: '12', label: '12 meses' },
  { value: 'anio', label: 'Este año' },
  { value: 'pasado', label: 'Año pasado' },
] as const;

const rangoDe = (clave: string): { desde: string; hasta: string } => {
  const hoy = mesActual();
  if (clave === 'anio') return { desde: `${hoy.anio}-01`, hasta: aValorMes(hoy) };
  if (clave === 'pasado') return { desde: `${hoy.anio - 1}-01`, hasta: `${hoy.anio - 1}-12` };
  return { desde: aValorMes(correr(hoy, -(Number(clave) - 1))), hasta: aValorMes(hoy) };
};

/**
 * «Variaciones», la hoja del Power BI de Tmk e Ecommerce.
 *
 * Lo vendido mes a mes y cuánto cambió contra el mes anterior: arriba las
 * cifras del rango, después la gráfica por mes y abajo la matriz, abierta por
 * punto de venta, marca o producto. El primer mes del rango también tiene
 * variación: se compara contra el mes de antes, aunque no se muestre.
 */
export default function VariacionesPage() {
  const [rango, setRango] = useState<{ desde: string; hasta: string }>(() => rangoDe('12'));
  const [cortes, setCortes] = useState<CortesAnalisis>({});
  const [medida, setMedida] = useState<MedidaAnalisis>('dinero');

  const { data, isLoading, isFetching } = useVariaciones({ ...rango, ...cortes });
  const { data: opciones } = useOpciones();
  const { data: productos = [] } = useProductos();

  const rangoElegido =
    RANGOS.find((r) => {
      const valores = rangoDe(r.value);
      return valores.desde === rango.desde && valores.hasta === rango.hasta;
    })?.value ?? '';
  const hayCortes = Object.values(cortes).some(Boolean) || rangoElegido !== '12';
  const recargando = isFetching && !isLoading;

  const total = data ? (medida === 'dinero' ? data.totales.dinero : data.totales.cantidad) : 0;
  const meses = data?.meses.length ?? 0;
  const mejor = data
    ? data.serie.reduce(
        (mejorHasta, celda, i) =>
          valorDe(celda, medida) > valorDe(data.serie[mejorHasta], medida) ? i : mejorHasta,
        0,
      )
    : -1;
  // El mes en curso todavía no cierra: compararlo contra un mes completo diría
  // que se cayó. La cifra de «último mes» es la del último que ya cerró.
  const enCurso = aValorMes(mesActual());
  const indiceCerrado = data
    ? data.meses
        .map((m) => m.valor)
        .lastIndexOf(data.meses.filter((m) => m.valor !== enCurso).at(-1)?.valor ?? '')
    : -1;
  const ultima = indiceCerrado >= 0 ? data?.serie[indiceCerrado] : undefined;
  const nombreMes = (i: number) => (data ? `${data.meses[i].nombre} de ${data.meses[i].anio}` : '');

  return (
    <div className="flex flex-col gap-6">
      <Encabezado
        titulo="Variaciones"
        descripcion="Lo vendido cada mes y cuánto cambió contra el mes anterior."
      />

      <HojasBi />

      {/* Los filtros, arriba de todo lo que acotan: el rango y la medida en la
          primera fila, los cortes en la segunda. */}
      <Card className="py-4">
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
            <Field className="w-auto">
              <FieldLabel>Rango</FieldLabel>
              <ToggleGroup
                value={rangoElegido ? [rangoElegido] : []}
                onValueChange={(v) => v[0] && setRango(rangoDe(String(v[0])))}
                variant="outline"
              >
                {RANGOS.map((opcion) => (
                  <ToggleGroupItem key={opcion.value} value={opcion.value}>
                    {opcion.label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </Field>
            <CampoMes
              id="variaciones-desde"
              label="Desde"
              valor={rango.desde}
              onChange={(desde) => setRango({ ...rango, desde })}
            />
            <CampoMes
              id="variaciones-hasta"
              label="Hasta"
              valor={rango.hasta}
              onChange={(hasta) => setRango({ ...rango, hasta })}
            />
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
              id="variaciones-pdv"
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
              id="variaciones-marca"
              label="Marca"
              placeholder="Todas"
              className="w-40"
              value={cortes.marca ?? ''}
              onChange={(v) => setCortes({ ...cortes, marca: v, id_producto: '' })}
              opciones={(opciones?.marcas ?? []).map((m) => ({ value: m, label: m }))}
            />
            <CampoSelect
              id="variaciones-producto"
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
                setRango(rangoDe('12'));
              }}
            >
              <XIcon data-icon="inline-start" />
              Limpiar
            </Button>
          </div>
        </CardContent>
      </Card>

      <div className={cn('flex flex-col gap-4 transition-opacity', recargando && 'opacity-60')}>
        <FranjaCifras
          cargando={isLoading}
          cifras={[
            {
              label: `Vendido en ${meses} ${meses === 1 ? 'mes' : 'meses'}`,
              value: formatearCorto(total, medida),
              hint: formatear(total, medida),
            },
            {
              label: 'Promedio por mes',
              value: formatearCorto(meses ? Math.round(total / meses) : 0, medida),
              hint: meses ? formatear(Math.round(total / meses), medida) : undefined,
            },
            {
              label: 'Mejor mes',
              value:
                data && mejor >= 0
                  ? formatearCorto(valorDe(data.serie[mejor], medida), medida)
                  : '—',
              hint:
                mejor >= 0 ? (
                  <span className="first-letter:uppercase">{nombreMes(mejor)}</span>
                ) : undefined,
            },
            {
              label: 'Último mes cerrado',
              value: ultima ? <Variacion valor={variacionDe(ultima, medida)} /> : '—',
              hint: ultima ? `${nombreMes(indiceCerrado)} contra el anterior` : undefined,
            },
          ]}
        />

        <Card>
          <CardHeader>
            <CardTitle>Ventas por mes</CardTitle>
            <CardDescription>
              Debajo de cada mes, cuánto cambió contra el mes anterior. El mes en curso va más
              claro: todavía no cierra.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {isLoading || !data ? (
              <Skeleton className="h-72 w-full" />
            ) : (
              <ColumnasMeses datos={data} medida={medida} enCurso={enCurso} />
            )}
          </CardContent>
        </Card>

        <MatrizVariaciones datos={data} medida={medida} cargando={isLoading} enCurso={enCurso} />
      </div>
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

/** Hasta cuántos meses cabe la variación debajo de cada uno sin amontonarse. */
const MESES_CON_VARIACION = 24;

/**
 * La marca de cada mes en el eje: el mes y, debajo, su variación contra el
 * anterior —verde con ↑, roja con ↓—. Así la variación se lee de un vistazo,
 * alineada con su columna, sin tapar las barras. El mes en curso dice «en
 * curso» en lugar de una caída que todavía no es.
 */
function MarcaMes({
  x,
  y,
  payload,
  puntos,
}: {
  x?: number;
  y?: number;
  payload?: { index: number };
  puntos: { etiqueta: string; variacion: number | null; enCurso: boolean }[];
}) {
  const punto = payload ? puntos[payload.index] : undefined;
  if (!punto || x === undefined || y === undefined) return null;
  const conVariacion = puntos.length <= MESES_CON_VARIACION;
  const { variacion } = punto;
  const color =
    variacion === null || variacion === 0
      ? 'var(--muted-foreground)'
      : variacion > 0
        ? 'var(--success)'
        : 'var(--destructive)';
  return (
    <g transform={`translate(${x},${y})`}>
      <text dy={12} textAnchor="middle" fontSize={12} fill="var(--muted-foreground)">
        {punto.etiqueta}
      </text>
      {conVariacion && (
        <text
          dy={29}
          textAnchor="middle"
          fontSize={11}
          fontWeight={600}
          fill={punto.enCurso ? 'var(--muted-foreground)' : color}
        >
          {punto.enCurso
            ? 'en curso'
            : variacion === null
              ? '—'
              : `${variacion > 0 ? '↑ +' : variacion < 0 ? '↓ −' : ''}${Math.abs(variacion)}%`}
        </text>
      )}
    </g>
  );
}

/** Una columna por mes, en el color del canal: una sola serie, sin leyenda. */
function ColumnasMeses({
  datos,
  medida,
  enCurso,
}: {
  datos: Variaciones;
  medida: MedidaAnalisis;
  enCurso: string;
}) {
  const puntos = datos.meses.map((mes, i) => ({
    etiqueta: `${mes.nombre.slice(0, 3)} ${String(mes.anio).slice(2)}`,
    nombre: `${mes.nombre} de ${mes.anio}`,
    ventas: valorDe(datos.serie[i], medida),
    variacion: variacionDe(datos.serie[i], medida),
    enCurso: mes.valor === enCurso,
  }));
  const conVariacion = puntos.length <= MESES_CON_VARIACION;
  return (
    <ChartContainer config={configuracion} className="aspect-auto h-72 w-full">
      <BarChart data={puntos} margin={{ left: 4, right: 8, top: 8, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--border)" />
        <XAxis
          dataKey="etiqueta"
          tickLine={false}
          axisLine={false}
          interval={conVariacion ? 0 : 'preserveStartEnd'}
          height={conVariacion ? 44 : 28}
          tick={<MarcaMes puntos={puntos} />}
        />
        <YAxis
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          width={56}
          tickFormatter={(valor: number) => formatearEje(valor, medida)}
        />
        <ChartTooltip
          cursor={{ fill: 'var(--muted)', opacity: 0.5 }}
          content={({ active, payload }) => {
            const punto = payload?.[0]?.payload as (typeof puntos)[number] | undefined;
            if (!active || !punto) return null;
            return (
              <Recuadro titulo={punto.enCurso ? `${punto.nombre} (en curso)` : punto.nombre}>
                <LineaSerie color="var(--chart-1)" nombre="Ventas">
                  {formatear(punto.ventas, medida)}
                </LineaSerie>
                <div className="flex justify-between gap-4">
                  <span className="text-muted-foreground">Contra el mes anterior</span>
                  <Variacion valor={punto.variacion} />
                </div>
              </Recuadro>
            );
          }}
        />
        <Bar dataKey="ventas" radius={[4, 4, 0, 0]} maxBarSize={28}>
          {puntos.map((punto) => (
            <Cell
              key={punto.etiqueta}
              fill="var(--color-ventas)"
              fillOpacity={punto.enCurso ? 0.35 : 1}
            />
          ))}
        </Bar>
      </BarChart>
    </ChartContainer>
  );
}

/** Una celda de la matriz: lo vendido y, debajo, cuánto cambió contra el mes anterior. */
function Celda({
  celda,
  medida,
  enCurso = false,
}: {
  celda: CeldaVariacion;
  medida: MedidaAnalisis;
  /** El mes en curso: su variación sería contra un mes completo, así que no se muestra. */
  enCurso?: boolean;
}) {
  const valor = valorDe(celda, medida);
  const variacion = variacionDe(celda, medida);
  if (!valor && variacion === null) {
    return <span className="text-muted-foreground/50">—</span>;
  }
  return (
    <span className="flex flex-col items-end gap-0.5" title={formatear(valor, medida)}>
      <span className="tabular-nums">{formatearCorto(valor, medida)}</span>
      {enCurso ? (
        <span className="text-[11px] text-muted-foreground">en curso</span>
      ) : (
        <Variacion valor={variacion} className="text-[11px]" />
      )}
    </span>
  );
}

/**
 * La matriz del Power BI, más ordenada: una fila por punto de venta, marca o
 * producto y una columna por mes, con la venta arriba y su variación debajo en
 * la misma celda. Los meses van agrupados por año; la primera columna y el
 * total se quedan a la vista al desplazarse.
 */
function MatrizVariaciones({
  datos,
  medida,
  cargando,
  enCurso,
}: {
  datos?: Variaciones;
  medida: MedidaAnalisis;
  cargando: boolean;
  enCurso: string;
}) {
  const [corte, setCorte] = useState<Corte>('punto');
  const filas: FilaVariacion[] =
    corte === 'punto'
      ? (datos?.porPuntoVenta ?? [])
      : corte === 'marca'
        ? (datos?.porMarca ?? [])
        : (datos?.porProducto ?? []);
  const anios = Object.entries(
    (datos?.meses ?? []).reduce<Record<number, number>>((cuenta, mes) => {
      cuenta[mes.anio] = (cuenta[mes.anio] ?? 0) + 1;
      return cuenta;
    }, {}),
  );
  const fija = 'sticky left-0 z-10 bg-card';
  // El total se queda a la derecha al desplazarse, con una sombra que dice que hay más debajo.
  const alFinal = 'sticky right-0 z-10 border-l bg-card shadow-[-8px_0_8px_-8px_rgb(0_0_0/0.18)]';
  const mesCelda = (i: number) =>
    cn('px-2 text-right', (i === 0 || datos?.meses[i].mes === 1) && 'border-l');
  const totalDe = (fila: { totalDinero: number; totalCantidad: number }) =>
    medida === 'dinero' ? fila.totalDinero : fila.totalCantidad;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Mes a mes</CardTitle>
        <CardDescription>
          Cada celda: lo vendido y, debajo, su variación contra el mes anterior. Pasa el cursor para
          ver la cifra exacta. El * marca el mes en curso.
        </CardDescription>
        <div className={ACCION_TARJETA}>
          <ToggleGroup
            value={[corte]}
            onValueChange={(v) => setCorte((v[0] as Corte) ?? 'punto')}
            variant="outline"
            size="sm"
          >
            {CORTES.map((opcion) => (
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
            Sin ventas en esos meses.
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className={fija} />
                {anios.map(([anio, cuantos]) => (
                  <TableHead
                    key={anio}
                    colSpan={cuantos}
                    className="border-l text-center font-semibold text-foreground"
                  >
                    {anio}
                  </TableHead>
                ))}
                <TableHead className={alFinal} />
              </TableRow>
              <TableRow>
                <TableHead className={cn(fija, 'min-w-36')}>
                  {CORTES.find((c) => c.value === corte)?.label}
                </TableHead>
                {datos.meses.map((mes, i) => (
                  <TableHead key={mes.valor} className={cn(mesCelda(i), 'capitalize')}>
                    {mes.nombre.slice(0, 3)}
                    {mes.valor === enCurso && <span className="text-primary">*</span>}
                  </TableHead>
                ))}
                <TableHead className={cn(alFinal, 'text-right')}>Total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filas.map((fila) => (
                <TableRow key={fila.key}>
                  <TableCell className={cn(fija, 'max-w-48')}>
                    <span className="block truncate font-medium" title={fila.label}>
                      {fila.label}
                    </span>
                    {fila.marca && (
                      <span className="block text-xs text-muted-foreground">{fila.marca}</span>
                    )}
                  </TableCell>
                  {fila.meses.map((celda, i) => (
                    <TableCell key={datos.meses[i].valor} className={mesCelda(i)}>
                      <Celda
                        celda={celda}
                        medida={medida}
                        enCurso={datos.meses[i].valor === enCurso}
                      />
                    </TableCell>
                  ))}
                  <TableCell
                    className={cn(alFinal, 'text-right font-medium tabular-nums')}
                    title={formatear(totalDe(fila), medida)}
                  >
                    {formatearCorto(totalDe(fila), medida)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell className={cn(fija, 'bg-muted')}>Total</TableCell>
                {datos.serie.map((celda, i) => (
                  <TableCell key={datos.meses[i].valor} className={mesCelda(i)}>
                    <Celda
                      celda={celda}
                      medida={medida}
                      enCurso={datos.meses[i].valor === enCurso}
                    />
                  </TableCell>
                ))}
                <TableCell
                  className={cn(alFinal, 'bg-muted text-right tabular-nums')}
                  title={formatear(
                    medida === 'dinero' ? datos.totales.dinero : datos.totales.cantidad,
                    medida,
                  )}
                >
                  {formatearCorto(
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
