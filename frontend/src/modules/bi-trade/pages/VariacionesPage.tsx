import { useLayoutEffect, useRef, useState } from 'react';
import { ChevronsLeftIcon } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, XAxis, YAxis } from 'recharts';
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
  Skeleton,
  Spinner,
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
  InputMes,
} from '@/shared/components/ui';
import { Encabezado } from '@/shared/components/layout';
import { useAncho, useOrden, type ValorOrden } from '@/shared/hooks';
import { cn } from '@/shared/lib/utils';
import type { CeldaVariacion, CortesAnalisis, FilaVariacion, Variaciones } from '../api';
import { useVariaciones } from '../hooks';
import { useFuente } from '../fuente';
import { FiltrosDeCorte, usaRegional } from '../components/FiltrosDeCorte';
import { HojasBi } from '../components/HojasBi';
import { aValorMes, desdeValorMes, mesActual, type Mes } from '../components/SelectorMes';
import { ACCION_TARJETA } from '../components/estilos';
import {
  CORTES,
  FILAS_VISIBLES,
  FranjaCifras,
  LineaSerie,
  MEDIDAS_ANALISIS,
  NombreFila,
  Recuadro,
  Variacion,
  cortesDe,
  formatear,
  formatearCorto,
  formatearEje,
  pieDelCorte,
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
 * «Variaciones», la hoja de los Power BI de Claro y de Tmk e Ecommerce, en los
 * cuatro canales.
 *
 * Lo vendido mes a mes y cuánto cambió contra el mes anterior: arriba las
 * cifras del rango, después la gráfica por mes y abajo la matriz, abierta por
 * regional (menos en Tmk), punto de venta, marca o producto. El primer mes del
 * rango también tiene variación: se compara contra el mes de antes, aunque no
 * se muestre.
 */
export default function VariacionesPage() {
  const [rango, setRango] = useState<{ desde: string; hasta: string }>(() => rangoDe('12'));
  const [cortes, setCortes] = useState<CortesAnalisis>({});
  const [medida, setMedida] = useState<MedidaAnalisis>('dinero');

  const fuente = useFuente();
  const { data, isLoading, isFetching } = useVariaciones({ ...rango, ...cortes });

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
          <FiltrosDeCorte
            prefijo="variaciones"
            valor={cortes}
            onChange={setCortes}
            puntos={data?.puntosVenta ?? []}
            puedeLimpiar={hayCortes}
            onLimpiar={() => {
              setCortes({});
              setRango(rangoDe('12'));
            }}
          />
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

        <MatrizVariaciones
          datos={data}
          medida={medida}
          cargando={isLoading}
          enCurso={enCurso}
          cortes={cortesDe(usaRegional(fuente.canal))}
        />
      </div>
    </div>
  );
}

/** Un mes, con el selector de meses de la app. */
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
    <Field className="w-44">
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <InputMes
        id={id}
        value={valor}
        required
        onChange={(valor) => {
          if (desdeValorMes(valor)) onChange(valor);
        }}
      />
    </Field>
  );
}

/** El ancho del eje de las cifras y los márgenes de la gráfica, en píxeles. */
const EJE_CIFRAS = 56;
const MARGEN_LADOS = 12;
/**
 * Lo que necesita cada mes para que su nombre y su variación no se encimen con
 * los del lado. Con menos (un celular, o muchos meses en pantalla), la gráfica
 * se desliza de lado en lugar de apretarse.
 */
const ANCHO_MINIMO_MES = 38;
/** Desde este ancho cabe la variación completa, con su flecha y su decimal. */
const ANCHO_COMODO_MES = 68;

type Detalle = 'completo' | 'corto';

interface PuntoMes {
  mes: string;
  /** El año, solo en el primer mes y en cada enero: así no se repite en todos. */
  anio: string | null;
  nombre: string;
  ventas: number;
  variacion: number | null;
  enCurso: boolean;
}

/**
 * La variación como cabe debajo de la columna. Completa: «↑ +12.9%». Corta,
 * para columnas angostas: «+13%», sin flecha (el color y el signo ya lo dicen)
 * y sin decimal desde 10 %, que ahí no cambia la lectura.
 */
const textoVariacion = (variacion: number, detalle: Detalle) => {
  const signo = variacion > 0 ? '+' : variacion < 0 ? '−' : '';
  const valor = Math.abs(variacion);
  if (detalle === 'completo') {
    const flecha = variacion > 0 ? '↑ ' : variacion < 0 ? '↓ ' : '';
    return `${flecha}${signo}${valor}%`;
  }
  return `${signo}${valor >= 10 ? Math.round(valor) : valor}%`;
};

/**
 * La marca de cada mes en el eje, en tres renglones: el mes, debajo su
 * variación contra el anterior —verde si subió, roja si bajó— y, solo en el
 * primer mes y en cada enero, el año. Así la variación se lee alineada con su
 * columna, sin tapar las barras, y el año no se repite en cada mes. El mes en
 * curso dice «en curso» en lugar de una caída que todavía no es.
 */
function MarcaMes({
  x,
  y,
  payload,
  puntos,
  detalle,
  columna,
}: {
  x?: number;
  y?: number;
  payload?: { index: number };
  puntos: PuntoMes[];
  detalle: Detalle;
  /** El ancho de cada columna, en píxeles. */
  columna: number;
}) {
  const punto = payload ? puntos[payload.index] : undefined;
  if (!punto || x === undefined || y === undefined) return null;
  const { variacion } = punto;
  // «en curso» no cabe en una columna angosta: como el mes en curso es el
  // último, se corre hacia el margen derecho, que está libre.
  const cursoAlBorde = punto.enCurso && detalle === 'corto' && payload?.index === puntos.length - 1;
  const color =
    punto.enCurso || variacion === null || variacion === 0
      ? 'var(--muted-foreground)'
      : variacion > 0
        ? 'var(--success)'
        : 'var(--destructive)';
  return (
    <g transform={`translate(${x},${y})`}>
      <text dy={12} textAnchor="middle" fontSize={12} fill="var(--foreground)" opacity={0.75}>
        {punto.mes}
      </text>
      <text
        dy={28}
        dx={cursoAlBorde ? columna / 2 + 6 : 0}
        textAnchor={cursoAlBorde ? 'end' : 'middle'}
        fontSize={detalle === 'completo' ? 11 : 10.5}
        fontWeight={600}
        fill={color}
      >
        {punto.enCurso ? 'en curso' : variacion === null ? '—' : textoVariacion(variacion, detalle)}
      </text>
      {punto.anio && (
        <text
          dy={45}
          textAnchor="middle"
          fontSize={11}
          fontWeight={600}
          fill="var(--muted-foreground)"
        >
          {punto.anio}
        </text>
      )}
    </g>
  );
}

/**
 * Una columna por mes, en el color del canal: una sola serie, sin leyenda.
 *
 * El eje se ajusta al ancho que hay: con espacio, la variación va completa;
 * en una columna angosta, corta; y si ni así cabe (un celular, o dos años de
 * meses), la gráfica se desliza de lado y arranca mostrando los más recientes.
 */
function ColumnasMeses({
  datos,
  medida,
  enCurso,
}: {
  datos: Variaciones;
  medida: MedidaAnalisis;
  enCurso: string;
}) {
  const [caja, setCaja] = useState<HTMLDivElement | null>(null);
  const ancho = useAncho(caja);
  const deslizador = useRef<HTMLDivElement>(null);

  const puntos: PuntoMes[] = datos.meses.map((mes, i) => ({
    mes: mes.nombre.slice(0, 3),
    anio: i === 0 || mes.mes === 1 ? String(mes.anio) : null,
    nombre: `${mes.nombre} de ${mes.anio}`,
    ventas: valorDe(datos.serie[i], medida),
    variacion: variacionDe(datos.serie[i], medida),
    enCurso: mes.valor === enCurso,
  }));

  const porMes = puntos.length ? (ancho - EJE_CIFRAS - MARGEN_LADOS) / puntos.length : 0;
  const desliza = ancho > 0 && porMes < ANCHO_MINIMO_MES;
  const detalle: Detalle = porMes >= ANCHO_COMODO_MES ? 'completo' : 'corto';
  const columna = desliza ? ANCHO_MINIMO_MES : porMes;

  /**
   * Un desvanecido en el borde por donde hay más meses: así el corte se ve a
   * propósito y no como un error. Se escribe en el elemento, sin repintar.
   */
  const marcarBordes = () => {
    const el = deslizador.current;
    if (!el) return;
    const izquierda = el.scrollLeft > 2;
    const derecha = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
    el.dataset.mas =
      izquierda && derecha ? 'ambos' : izquierda ? 'izquierda' : derecha ? 'derecha' : 'nada';
  };

  // Al deslizar, se arranca en los meses más recientes: son los que se miran.
  useLayoutEffect(() => {
    const el = deslizador.current;
    if (el && desliza) {
      el.scrollLeft = el.scrollWidth;
      marcarBordes();
    }
  }, [desliza, puntos.length]);

  const ejeCifras = (
    <YAxis
      tickLine={false}
      axisLine={false}
      tickMargin={8}
      width={EJE_CIFRAS}
      tickFormatter={(valor: number) => formatearEje(valor, medida)}
    />
  );
  // Las dos gráficas (la del eje quieto y la que se desliza) tienen que medir
  // lo mismo de alto y de pie para que sus cifras y sus líneas coincidan.
  const ejeMeses = (marcas: boolean) => (
    <XAxis
      dataKey="nombre"
      tickLine={false}
      axisLine={false}
      interval={0}
      height={54}
      tick={marcas ? <MarcaMes puntos={puntos} detalle={detalle} columna={columna} /> : false}
    />
  );
  const columnas = (
    <>
      <CartesianGrid vertical={false} stroke="var(--border)" />
      <ChartTooltip
        cursor={{ fill: 'var(--muted)', opacity: 0.5 }}
        content={({ active, payload }) => {
          const punto = payload?.[0]?.payload as PuntoMes | undefined;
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
      <Bar dataKey="ventas" radius={[4, 4, 0, 0]} maxBarSize={32}>
        {puntos.map((punto) => (
          <Cell
            key={punto.nombre}
            fill="var(--color-ventas)"
            fillOpacity={punto.enCurso ? 0.35 : 1}
          />
        ))}
      </Bar>
    </>
  );

  return (
    <div className="flex flex-col gap-2">
      <div ref={setCaja} className="min-w-0">
        {desliza ? (
          // Las cifras se quedan quietas a la izquierda y solo los meses se
          // deslizan: así nunca se pierde la escala.
          <div className="flex">
            <ChartContainer
              config={configuracion}
              className="aspect-auto h-80 shrink-0"
              style={{ width: EJE_CIFRAS + 4 }}
              aria-hidden
            >
              <BarChart data={puntos} margin={{ left: 4, right: 0, top: 8, bottom: 0 }}>
                {ejeMeses(false)}
                {ejeCifras}
                <Bar dataKey="ventas" fill="transparent" isAnimationActive={false} />
              </BarChart>
            </ChartContainer>
            <div
              ref={deslizador}
              onScroll={marcarBordes}
              className="min-w-0 flex-1 overflow-x-auto overscroll-x-contain [scrollbar-width:thin] data-[mas=ambos]:[mask-image:linear-gradient(to_right,transparent,black_24px,black_calc(100%-24px),transparent)] data-[mas=derecha]:[mask-image:linear-gradient(to_left,transparent,black_24px)] data-[mas=izquierda]:[mask-image:linear-gradient(to_right,transparent,black_24px)]"
            >
              <ChartContainer
                config={configuracion}
                className="aspect-auto h-80"
                style={{ width: puntos.length * ANCHO_MINIMO_MES + 8 }}
              >
                <BarChart data={puntos} margin={{ left: 0, right: 8, top: 8, bottom: 0 }}>
                  {ejeMeses(true)}
                  <YAxis hide width={0} />
                  {columnas}
                </BarChart>
              </ChartContainer>
            </div>
          </div>
        ) : (
          <ChartContainer config={configuracion} className="aspect-auto h-80 w-full">
            <BarChart data={puntos} margin={{ left: 4, right: 8, top: 8, bottom: 0 }}>
              {ejeMeses(true)}
              {ejeCifras}
              {columnas}
            </BarChart>
          </ChartContainer>
        )}
      </div>
      {desliza && (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <ChevronsLeftIcon className="size-3.5" />
          Desliza la gráfica para ver los meses anteriores.
        </p>
      )}
    </div>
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
  cortes,
}: {
  datos?: Variaciones;
  medida: MedidaAnalisis;
  cargando: boolean;
  enCurso: string;
  /** Los cortes que ofrece el canal (ver `cortesDe`). */
  cortes: Corte[];
}) {
  const [corte, setCorte] = useState<Corte>('punto');
  const [todos, setTodos] = useState(false);
  const filas: FilaVariacion[] = !datos
    ? []
    : corte === 'regional'
      ? datos.porRegional
      : corte === 'punto'
        ? datos.porPuntoVenta
        : corte === 'marca'
          ? datos.porMarca
          : datos.porProducto;
  const totalDe = (fila: { totalDinero: number; totalCantidad: number }) =>
    medida === 'dinero' ? fila.totalDinero : fila.totalCantidad;
  // Se ordena por el nombre, por el total o por cualquiera de los meses.
  const columnas: Record<string, (fila: FilaVariacion) => ValorOrden> = {
    nombre: (fila) => fila.label,
    total: totalDe,
    ...Object.fromEntries(
      (datos?.meses ?? []).map((_, i) => [
        `mes-${i}`,
        (fila: FilaVariacion) => valorDe(fila.meses[i], medida),
      ]),
    ),
  };
  const { ordenadas, cabecera } = useOrden(filas, columnas);
  const visibles = todos ? ordenadas : ordenadas.slice(0, FILAS_VISIBLES);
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
                <TableHeadOrden {...cabecera('nombre')} className={cn(fija, 'min-w-36')}>
                  {CORTES.find((c) => c.value === corte)?.label}
                </TableHeadOrden>
                {datos.meses.map((mes, i) => (
                  <TableHeadOrden
                    key={mes.valor}
                    {...cabecera(`mes-${i}`)}
                    className={cn(mesCelda(i), 'capitalize')}
                  >
                    {mes.nombre.slice(0, 3)}
                    {mes.valor === enCurso && <span className="text-primary">*</span>}
                  </TableHeadOrden>
                ))}
                <TableHeadOrden {...cabecera('total')} className={cn(alFinal, 'text-right')}>
                  Total
                </TableHeadOrden>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visibles.map((fila) => (
                <TableRow key={fila.key}>
                  <TableCell className={cn(fija, 'max-w-48')}>
                    <NombreFila label={fila.label} negrita />
                    {(corte === 'producto' ? fila.marca : corte === 'punto' && fila.regional) && (
                      <span className="block text-xs text-muted-foreground">
                        {corte === 'producto' ? fila.marca : fila.regional}
                      </span>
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
        {!cargando && !!filas.length && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>{pieDelCorte(corte, filas.length, false)}</span>
            {filas.length > FILAS_VISIBLES && (
              <Button variant="ghost" size="sm" onClick={() => setTodos(!todos)}>
                {todos ? 'Ver menos' : `Ver los ${filas.length}`}
              </Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
