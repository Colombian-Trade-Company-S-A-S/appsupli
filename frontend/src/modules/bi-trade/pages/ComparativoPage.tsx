import { Fragment, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { ChevronRightIcon, InfoIcon } from 'lucide-react';
import {
  Alert,
  AlertDescription,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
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
} from '@/shared/components/ui';
import { Encabezado } from '@/shared/components/layout';
import { ordenarFilas, useOrden, type ValorOrden } from '@/shared/hooks';
import { fechaLocal } from '@/shared/lib/formato';
import { cn } from '@/shared/lib/utils';
import type { CeldaComparativo, Comparativo, CortesAnalisis, FilaParticipacion } from '../api';
import { useComparativo } from '../hooks';
import { useFuente } from '../fuente';
import { FiltrosDeCorte } from '../components/FiltrosDeCorte';
import { HojasBi } from '../components/HojasBi';
import { ACCION_TARJETA } from '../components/estilos';
import {
  FILAS_VISIBLES,
  FranjaCifras,
  MEDIDAS_ANALISIS,
  NombreFila,
  Variacion,
  formatear,
  formatearCorto,
  type MedidaAnalisis,
} from '../components/Comparaciones';

const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

const valorDe = (celda: CeldaComparativo, medida: MedidaAnalisis) =>
  medida === 'dinero' ? celda.dinero : celda.cantidad;

const anteriorDe = (celda: CeldaComparativo, medida: MedidaAnalisis) =>
  medida === 'dinero' ? celda.anteriorDinero : celda.anteriorCantidad;

const variacionDe = (celda: CeldaComparativo, medida: MedidaAnalisis) =>
  medida === 'dinero' ? celda.variacionDinero : celda.variacionCantidad;

/** «8 de diciembre»: el último día cargado del año en curso. */
const diaYMes = (valor: string) =>
  fechaLocal(valor).toLocaleDateString('es-CO', { day: 'numeric', month: 'long' });

/** Lo que dice un año en curso, para no leer su variación como la de un año entero. */
const notaEnCurso = (datos: Comparativo) =>
  datos.periodo.anioEnCurso && datos.periodo.corte
    ? `${datos.periodo.anioEnCurso} va al ${diaYMes(datos.periodo.corte)}: su variación es contra ${
        datos.periodo.anioEnCurso - 1
      } hasta el mismo día.`
    : null;

/**
 * «Comparativo Sell Out», la hoja del Power BI de Homecenter: cada año contra
 * el anterior.
 *
 * Arriba las cifras del último año; después dos matrices —por punto de venta
 * y por mes, que se abre en sus semanas— con cada año en una columna y su
 * variación debajo; y al final qué marcas y productos vendieron más en un
 * año. La dona del Power BI pasa a una lista con barras: con diez marcas, la
 * dona no deja comparar y pide diez colores.
 *
 * El año en curso no se compara contra el anterior completo, sino hasta el
 * mismo día: si no, diría que se vende menos de lo que se vende.
 */
export default function ComparativoPage() {
  const fuente = useFuente();
  const [meses, setMeses] = useState<number[]>([]);
  const [cortes, setCortes] = useState<CortesAnalisis>({});
  const [medida, setMedida] = useState<MedidaAnalisis>('dinero');
  const [anio, setAnio] = useState<number>();

  const { data, isLoading, isFetching } = useComparativo({
    ...cortes,
    ...(meses.length ? { meses: meses.join(',') } : {}),
    ...(anio ? { anio } : {}),
  });

  // Solo Homecenter la tiene: en otro canal la ruta no existe, pero por si acaso.
  if (!fuente.comparativo) return <Navigate to={fuente.base} replace />;

  const hayFiltros = Object.values(cortes).some(Boolean) || meses.length > 0;
  const recargando = isFetching && !isLoading;
  const anios = data?.anios ?? [];
  const ultimo = anios.at(-1);
  const enCurso = data?.periodo.anioEnCurso ?? null;
  const nota = data ? notaEnCurso(data) : null;

  return (
    <div className="flex flex-col gap-6">
      <Encabezado
        titulo="Comparativo Sell Out"
        descripcion="Cada año contra el anterior: por punto de venta, por mes y semana, y qué marcas y productos venden más."
      />

      <HojasBi />

      <Card className="py-4">
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
            <Field className="w-auto">
              <FieldLabel>Meses</FieldLabel>
              <ToggleGroup
                multiple
                value={meses.map(String)}
                onValueChange={(v) => setMeses(v.map(Number).sort((a, b) => a - b))}
                variant="outline"
                size="sm"
                spacing={0}
                className="flex-wrap"
              >
                {MESES.map((nombre, i) => (
                  <ToggleGroupItem key={nombre} value={String(i + 1)} aria-label={nombre}>
                    {nombre}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </Field>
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
            prefijo="comparativo"
            valor={cortes}
            onChange={setCortes}
            puntos={data?.puntosVenta ?? []}
            puedeLimpiar={hayFiltros}
            onLimpiar={() => {
              setCortes({});
              setMeses([]);
            }}
          />
        </CardContent>
      </Card>

      {data && anios.length === 1 && (
        <Alert>
          <InfoIcon />
          <AlertDescription>
            Por ahora solo hay ventas de {anios[0]}. Cuando se cargue el histórico, cada año sale
            aquí contra el anterior.
          </AlertDescription>
        </Alert>
      )}

      <div className={cn('flex flex-col gap-4 transition-opacity', recargando && 'opacity-60')}>
        <Cifras datos={data} medida={medida} cargando={isLoading} />

        {/* Lado a lado mientras quepan: con cinco años, una debajo de la otra. */}
        <div className={cn('grid gap-4', anios.length <= 4 && 'xl:grid-cols-2')}>
          <MatrizAnios
            titulo="Por punto de venta"
            etiqueta="Punto de venta"
            datos={data}
            medida={medida}
            cargando={isLoading}
            nota={nota}
            filas={ordenarPorUltimo(data?.porPuntoVenta ?? [], medida).map((fila) => ({
              key: fila.key,
              label: fila.label,
              detalle: fila.regional,
              anios: fila.anios,
            }))}
            conVerTodos
          />
          <MatrizAnios
            titulo="Por mes"
            etiqueta="Mes"
            datos={data}
            medida={medida}
            cargando={isLoading}
            nota={nota}
            filas={(data?.porMes ?? []).map((fila) => ({
              key: String(fila.mes),
              label: fila.nombre,
              anios: fila.anios,
              hijos: fila.semanas.map((s) => ({
                key: `${fila.mes}-${s.semana}`,
                label: `Semana ${s.semana}`,
                anios: s.anios,
              })),
            }))}
            capitalizar
          />
        </div>

        <Card>
          <CardHeader>
            <CardTitle>
              Participación{data?.participacion.anio ? ` en ${data.participacion.anio}` : ''}
            </CardTitle>
            <CardDescription>
              Qué marcas y productos vendieron más ese año
              {data?.participacion.anio === enCurso && data?.periodo.corte
                ? `, hasta el ${diaYMes(data.periodo.corte)}`
                : ''}
              . La barra es contra el primero de la lista.
            </CardDescription>
            {anios.length > 1 && (
              <div className={ACCION_TARJETA}>
                <ToggleGroup
                  value={[String(data?.participacion.anio ?? ultimo)]}
                  onValueChange={(v) => v[0] && setAnio(Number(v[0]))}
                  variant="outline"
                  size="sm"
                >
                  {anios.map((a) => (
                    <ToggleGroupItem key={a} value={String(a)}>
                      {a}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              </div>
            )}
          </CardHeader>
          <CardContent className="grid gap-x-10 gap-y-8 lg:grid-cols-2">
            <ListaParticipacion
              titulo="Por marca"
              filas={data?.participacion.porMarca}
              total={data ? valorTotal(data, medida) : 0}
              medida={medida}
              cargando={isLoading}
              nombre={['marca', 'marcas']}
            />
            <ListaParticipacion
              titulo="Productos más vendidos"
              filas={data?.participacion.porProducto}
              total={data ? valorTotal(data, medida) : 0}
              medida={medida}
              cargando={isLoading}
              nombre={['producto', 'productos']}
              conMarca
            />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

const valorTotal = (datos: Comparativo, medida: MedidaAnalisis) =>
  medida === 'dinero' ? datos.participacion.dinero : datos.participacion.cantidad;

/** De mayor a menor en el último año, y después en los anteriores: en la medida que se mira. */
function ordenarPorUltimo<F extends { label: string; anios: CeldaComparativo[] }>(
  filas: F[],
  medida: MedidaAnalisis,
): F[] {
  return [...filas].sort((a, b) => {
    for (let i = a.anios.length - 1; i >= 0; i--) {
      const diferencia = valorDe(b.anios[i], medida) - valorDe(a.anios[i], medida);
      if (diferencia) return diferencia;
    }
    return a.label.localeCompare(b.label, 'es');
  });
}

/** Las cifras del último año: lo vendido, contra el anterior, cuántos puntos crecieron y la marca líder. */
function Cifras({
  datos,
  medida,
  cargando,
}: {
  datos?: Comparativo;
  medida: MedidaAnalisis;
  cargando: boolean;
}) {
  const ultimo = datos?.anios.at(-1);
  const total = ultimo !== undefined ? datos?.totales.at(-1) : undefined;
  const enCurso = !!datos && ultimo === datos.periodo.anioEnCurso;
  // Solo los puntos que vendieron el año anterior tienen contra qué medirse: un
  // punto sin nada antes no «dejó de crecer».
  const conComparacion = (datos?.porPuntoVenta ?? []).filter((fila) => {
    const celda = fila.anios.at(-1);
    return !!celda && anteriorDe(celda, medida) > 0;
  });
  const sinAnterior = !!total && !anteriorDe(total, medida);
  const crecieron = conComparacion.filter(
    (fila) => (variacionDe(fila.anios.at(-1)!, medida) ?? 0) > 0,
  ).length;
  const lider = datos?.participacion.porMarca
    .slice()
    .sort((a, b) => (medida === 'dinero' ? b.dinero - a.dinero : b.cantidad - a.cantidad))[0];
  const totalParticipacion = datos ? valorTotal(datos, medida) : 0;
  const valorLider = lider ? (medida === 'dinero' ? lider.dinero : lider.cantidad) : 0;

  return (
    <FranjaCifras
      cargando={cargando}
      cifras={[
        {
          label: ultimo ? `Vendido en ${ultimo}` : 'Vendido',
          value: total ? formatearCorto(valorDe(total, medida), medida) : '—',
          hint: total
            ? enCurso && datos?.periodo.corte
              ? `Hasta el ${diaYMes(datos.periodo.corte)}`
              : formatear(valorDe(total, medida), medida)
            : undefined,
        },
        {
          label: ultimo ? `Contra ${ultimo - 1}` : 'Contra el año anterior',
          value: total ? <Variacion valor={variacionDe(total, medida)} /> : '—',
          hint: !total
            ? undefined
            : sinAnterior && ultimo
              ? `Sin ventas de ${ultimo - 1} para comparar`
              : `${enCurso ? 'Mismos días: ' : ''}${formatearCorto(anteriorDe(total, medida), medida)}`,
        },
        {
          label: 'Puntos que crecieron',
          value: conComparacion.length ? `${crecieron} de ${conComparacion.length}` : '—',
          hint: !ultimo
            ? undefined
            : conComparacion.length
              ? `De los que vendieron en ${ultimo - 1}`
              : `Ninguno vendió en ${ultimo - 1}`,
        },
        {
          label: datos?.participacion.anio
            ? `Marca líder en ${datos.participacion.anio}`
            : 'Marca líder',
          value: lider ? lider.label : '—',
          hint:
            lider && totalParticipacion
              ? `${((valorLider * 100) / totalParticipacion).toFixed(1)}% de lo vendido`
              : undefined,
        },
      ]}
    />
  );
}

/** Un año de una fila: lo vendido y, debajo, su variación contra el año anterior. */
function CeldaAnio({
  celda,
  medida,
  contra,
}: {
  celda: CeldaComparativo;
  medida: MedidaAnalisis;
  /** Con qué se compara, para el recuadro: «2025» o «2025 hasta el mismo día». */
  contra: string;
}) {
  const valor = valorDe(celda, medida);
  const variacion = variacionDe(celda, medida);
  if (!valor && variacion === null) {
    return <span className="text-muted-foreground/50">—</span>;
  }
  return (
    <span
      className="flex flex-col items-end gap-0.5"
      title={`${formatear(valor, medida)} · ${contra}: ${formatear(anteriorDe(celda, medida), medida)}`}
    >
      <span className="tabular-nums">{formatearCorto(valor, medida)}</span>
      <Variacion valor={variacion} className="text-[11px]" />
    </span>
  );
}

interface FilaMatriz {
  key: string;
  label: string;
  detalle?: string | null;
  anios: CeldaComparativo[];
  hijos?: { key: string; label: string; anios: CeldaComparativo[] }[];
}

/**
 * La matriz del Power BI, más ordenada: una fila por punto de venta o por mes
 * y una columna por año, con lo vendido arriba y la variación contra el año
 * anterior debajo, en la misma celda. Los meses se abren en sus semanas.
 */
function MatrizAnios({
  titulo,
  etiqueta,
  datos,
  filas,
  medida,
  cargando,
  nota,
  conVerTodos = false,
  capitalizar = false,
}: {
  titulo: string;
  etiqueta: string;
  datos?: Comparativo;
  filas: FilaMatriz[];
  medida: MedidaAnalisis;
  cargando: boolean;
  nota: string | null;
  conVerTodos?: boolean;
  capitalizar?: boolean;
}) {
  const [todos, setTodos] = useState(false);
  const [abiertos, setAbiertos] = useState<Set<string>>(new Set());
  const anios = datos?.anios ?? [];
  const enCurso = datos?.periodo.anioEnCurso ?? null;
  // Se ordena por cualquier año y, si no son meses (que ya van en orden), por el nombre.
  const columnas: Record<
    string,
    (fila: { label: string; anios: CeldaComparativo[] }) => ValorOrden
  > = {
    nombre: (fila) => fila.label,
    ...Object.fromEntries(
      anios.map((anio, i) => [
        `anio-${anio}`,
        (fila: { anios: CeldaComparativo[] }) => valorDe(fila.anios[i], medida),
      ]),
    ),
  };
  const { ordenadas, orden, cabecera } = useOrden(filas, columnas);
  const ordenarHijos = <H extends { label: string; anios: CeldaComparativo[] }>(hijos: H[]) =>
    orden && columnas[orden.clave]
      ? ordenarFilas(hijos, columnas[orden.clave], orden.direccion)
      : hijos;
  const visibles = conVerTodos && !todos ? ordenadas.slice(0, FILAS_VISIBLES) : ordenadas;
  const conHijos = filas.some((f) => f.hijos?.length);
  const contra = (anio: number) =>
    anio === enCurso ? `${anio - 1} hasta el mismo día` : String(anio - 1);
  const fija = 'sticky left-0 z-10 bg-card';

  const alternar = (clave: string) =>
    setAbiertos((previos) => {
      const siguientes = new Set(previos);
      if (siguientes.has(clave)) siguientes.delete(clave);
      else siguientes.add(clave);
      return siguientes;
    });

  const celdas = (lista: CeldaComparativo[]) =>
    lista.map((celda, i) => (
      <TableCell key={anios[i]} className="border-l px-2 text-right">
        <CeldaAnio celda={celda} medida={medida} contra={contra(anios[i])} />
      </TableCell>
    ));

  return (
    <Card>
      <CardHeader>
        <CardTitle>{titulo}</CardTitle>
        <CardDescription>
          Cada celda: lo vendido y, debajo, su variación contra el año anterior. Pasa el cursor para
          ver las cifras exactas.
          {conHijos && ' Haz clic en un mes para ver sus semanas.'}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {cargando || !datos ? (
          <Skeleton className="h-56 w-full" />
        ) : !filas.length ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            Sin ventas con esos filtros.
          </p>
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  {capitalizar ? (
                    <TableHead className={cn(fija, 'min-w-32')}>{etiqueta}</TableHead>
                  ) : (
                    <TableHeadOrden {...cabecera('nombre')} className={cn(fija, 'min-w-32')}>
                      {etiqueta}
                    </TableHeadOrden>
                  )}
                  {anios.map((anio) => (
                    <TableHeadOrden
                      key={anio}
                      {...cabecera(`anio-${anio}`)}
                      className="min-w-20 border-l px-2 text-right"
                    >
                      {anio}
                      {anio === enCurso && <span className="text-primary">*</span>}
                    </TableHeadOrden>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibles.map((fila) => {
                  const abierto = abiertos.has(fila.key);
                  const seAbre = !!fila.hijos?.length;
                  return (
                    <Fragment key={fila.key}>
                      <TableRow
                        className={cn(seAbre && 'cursor-pointer')}
                        onClick={seAbre ? () => alternar(fila.key) : undefined}
                        aria-expanded={seAbre ? abierto : undefined}
                      >
                        <TableCell className={cn(fija, 'max-w-44')}>
                          <span className="flex min-w-0 items-center gap-1.5">
                            {conHijos && (
                              <ChevronRightIcon
                                className={cn(
                                  'size-4 shrink-0 text-muted-foreground transition-transform',
                                  abierto && 'rotate-90',
                                  !seAbre && 'invisible',
                                )}
                                aria-hidden
                              />
                            )}
                            <span className={cn('min-w-0', capitalizar && 'capitalize')}>
                              <NombreFila label={fila.label} negrita />
                              {fila.detalle && (
                                <span className="block text-xs text-muted-foreground">
                                  {fila.detalle}
                                </span>
                              )}
                            </span>
                          </span>
                        </TableCell>
                        {celdas(fila.anios)}
                      </TableRow>
                      {abierto &&
                        ordenarHijos(fila.hijos ?? []).map((hijo) => (
                          <TableRow key={hijo.key} className="bg-muted/30">
                            <TableCell
                              className={cn(fija, 'bg-muted/30 pl-9 text-muted-foreground')}
                            >
                              {hijo.label}
                            </TableCell>
                            {celdas(hijo.anios)}
                          </TableRow>
                        ))}
                    </Fragment>
                  );
                })}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell className={cn(fija, 'bg-muted')}>Total</TableCell>
                  {celdas(datos.totales)}
                </TableRow>
              </TableFooter>
            </Table>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>{nota && `* ${nota}`}</span>
              {conVerTodos && filas.length > FILAS_VISIBLES && (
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

/** Cuántas filas se ven de cada lista antes de «Ver todos». */
const LISTA_VISIBLE = 10;

/**
 * Lo de cada marca o producto en el año, de mayor a menor: el nombre con su
 * cifra y su parte del total, y debajo una barra en el color del canal contra
 * el primero de la lista. Un solo color: el nombre ya dice quién es.
 */
function ListaParticipacion({
  titulo,
  filas,
  total,
  medida,
  cargando,
  nombre,
  conMarca = false,
}: {
  titulo: string;
  filas?: FilaParticipacion[];
  total: number;
  medida: MedidaAnalisis;
  cargando: boolean;
  nombre: [string, string];
  conMarca?: boolean;
}) {
  const [todos, setTodos] = useState(false);
  const valor = (fila: FilaParticipacion) => (medida === 'dinero' ? fila.dinero : fila.cantidad);
  const ordenadas = [...(filas ?? [])].sort(
    (a, b) => valor(b) - valor(a) || a.label.localeCompare(b.label, 'es'),
  );
  const visibles = todos ? ordenadas : ordenadas.slice(0, LISTA_VISIBLE);
  const maximo = ordenadas.length ? valor(ordenadas[0]) : 0;

  return (
    <section className="flex min-w-0 flex-col gap-3">
      <h3 className="text-sm font-medium">{titulo}</h3>
      {cargando || !filas ? (
        <Skeleton className="h-56 w-full" />
      ) : !ordenadas.length ? (
        <p className="py-8 text-center text-sm text-muted-foreground">Sin ventas ese año.</p>
      ) : (
        <>
          <ol className="flex flex-col gap-3">
            {visibles.map((fila) => {
              const cifra = valor(fila);
              const parte = total ? (cifra * 100) / total : 0;
              return (
                <li
                  key={fila.key}
                  className="flex flex-col gap-1.5"
                  title={`${fila.label}: ${formatear(cifra, medida)} (${parte.toFixed(1)}%)`}
                >
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <NombreFila label={fila.label} detalle={conMarca ? fila.marca : null} />
                    <span className="flex shrink-0 items-baseline gap-2">
                      <span className="font-medium tabular-nums">
                        {formatearCorto(cifra, medida)}
                      </span>
                      <span className="w-12 text-right text-xs text-muted-foreground tabular-nums">
                        {parte.toFixed(1)}%
                      </span>
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-muted" aria-hidden>
                    <div
                      className="h-full rounded-full bg-[var(--chart-1)]"
                      style={{ width: `${maximo ? Math.max(1, (cifra / maximo) * 100) : 0}%` }}
                    />
                  </div>
                </li>
              );
            })}
          </ol>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>
              {ordenadas.length} {ordenadas.length === 1 ? nombre[0] : nombre[1]}, de mayor a menor.
            </span>
            {ordenadas.length > LISTA_VISIBLE && (
              <Button variant="ghost" size="sm" onClick={() => setTodos(!todos)}>
                {todos ? 'Ver menos' : `Ver los ${ordenadas.length}`}
              </Button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
