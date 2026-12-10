import { useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  CircleAlertIcon,
  CircleCheckIcon,
  ClipboardCheckIcon,
  ClockIcon,
  FileSpreadsheetIcon,
  ListTodoIcon,
  SearchIcon,
  TargetIcon,
  UploadIcon,
  UsersIcon,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Spinner,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsList,
  TabsTrigger,
  ToggleGroup,
  ToggleGroupItem,
} from '@/shared/components/ui';
import { Encabezado, EstadoTabla, Kpi } from '@/shared/components/layout';
import { EsqueletoPagina } from '@/shared/components/feedback';
import { cn } from '@/shared/lib/utils';
import {
  diaLegible,
  etiquetaMes,
  inicioDeMedicion,
  periodoPorDefecto,
  type AlcancePendientes,
  type EtapaEquipo,
  type FilaEquipo,
  type FilaPendiente,
  type Pendientes,
} from '../api';
import { useDescargarSeguimiento, useOpcionesPerformance, usePendientes } from '../hooks';
import { Selector } from '../components/Piezas';

type Lista = 'porAsignar' | 'porCargar' | 'porAprobar';
type Vista = 'equipo' | Lista;

const LISTAS: Record<
  Lista,
  { titulo: string; corto: string; quien: string; vacio: string; icono: LucideIcon }
> = {
  porAsignar: {
    titulo: 'Pendientes por asignar o corregir objetivos y KPIs',
    corto: 'Por asignar',
    quien: 'Jefe que los asigna',
    vacio: 'Todas las personas tienen sus objetivos completos (100%) y ninguno rechazado.',
    icono: TargetIcon,
  },
  porCargar: {
    titulo: 'Pendientes por cargar cumplimiento y evidencias',
    corto: 'Por cargar',
    quien: 'Quien carga',
    vacio: 'Nadie tiene cumplimientos ni evidencias por cargar.',
    icono: UploadIcon,
  },
  porAprobar: {
    titulo: 'Pendientes por aprobación del jefe inmediato',
    corto: 'Por aprobar',
    quien: 'Quien aprueba',
    vacio: 'No hay resultados esperando aprobación.',
    icono: ClipboardCheckIcon,
  },
};

const VISTAS: Vista[] = ['equipo', 'porAsignar', 'porCargar', 'porAprobar'];

/** Cómo se ve cada paso en la columna «En qué va», en el orden en que se recorren. */
const ETAPAS: Record<EtapaEquipo, { label: string; icono: LucideIcon; alDia?: boolean }> = {
  por_asignar: { label: 'Por asignar', icono: TargetIcon },
  por_aceptar: { label: 'Por aceptar', icono: ClockIcon },
  por_cargar: { label: 'Por cargar', icono: UploadIcon },
  por_aprobar: { label: 'Por aprobar', icono: ClipboardCheckIcon },
  al_dia: { label: 'Al día', icono: CircleCheckIcon, alDia: true },
};
const ORDEN_ETAPAS = Object.keys(ETAPAS) as EtapaEquipo[];

/** Si la búsqueda (ya en minúsculas) aparece en alguno de los campos; sin búsqueda, siempre. */
const coincide = (texto: string, ...campos: string[]) =>
  !texto || campos.some((campo) => campo.toLowerCase().includes(texto));

/** Hoy como `AAAA-MM-DD` con la fecha local, para comparar con los plazos. */
const hoyLocal = () => {
  const hoy = new Date();
  return `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}`;
};

/**
 * Quién tiene algo pendiente en el mes y cómo va todo el equipo.
 *
 * «Todo el equipo» muestra a cada persona, esté al día o no: si tiene sus
 * objetivos, si los aceptó, si cargó su cumplimiento y si se lo aprobaron.
 * Un líder ve a todo su equipo hacia abajo, sin que nadie le dé permiso. Las
 * otras tres son las listas de pendientes, y cada fila dice quién tiene que
 * actuar, que no siempre es la persona: los objetivos los asigna el jefe y el
 * resultado lo aprueba el jefe (o el Trade Marketing Manager, con asesores y
 * promotores).
 */
export default function PendientesPage() {
  const { data: opciones } = useOpcionesPerformance();
  // `?periodo=2026-12-01` abre ese mes: el aviso de objetivos rechazados lleva acá.
  const [params] = useSearchParams();
  const [periodo, setPeriodo] = useState(params.get('periodo') ?? '');
  const [vista, setVista] = useState<Vista>(params.get('periodo') ? 'porAsignar' : 'equipo');
  const [alcance, setAlcance] = useState<AlcancePendientes | undefined>();
  const [busqueda, setBusqueda] = useState('');

  const periodos = opciones?.periodos ?? [];
  const elegido = periodo || periodoPorDefecto(periodos);
  const { data, isLoading, isFetching } = usePendientes(
    elegido ? elegido.slice(0, 7) : '',
    alcance,
  );
  const descargar = useDescargarSeguimiento();

  const texto = busqueda.trim().toLowerCase();
  const filasEquipo = useMemo(
    () =>
      (data?.equipo ?? [])
        .filter((f) => coincide(texto, f.nombre, f.cargo, f.area, f.jefe, f.aprobador))
        // Primero lo que está más atrás en el ciclo; al día, al final.
        .sort((a, b) => ORDEN_ETAPAS.indexOf(a.etapa) - ORDEN_ETAPAS.indexOf(b.etapa)),
    [data, texto],
  );
  const filasLista = useMemo(
    () =>
      vista === 'equipo'
        ? []
        : (data?.[vista] ?? []).filter((f) =>
            coincide(texto, f.nombre, f.cargo, f.area, f.responsable),
          ),
    [data, vista, texto],
  );

  if (!opciones) return <EsqueletoPagina forma="tablero" label="Buscando pendientes…" />;

  const alDia = data?.equipo.filter((f) => f.etapa === 'al_dia').length ?? 0;
  const config = vista === 'equipo' ? null : LISTAS[vista];
  const Icono = config?.icono ?? UsersIcon;
  const sinMedicion =
    data && !data.medicionIniciada && (vista === 'porCargar' || vista === 'porAprobar');
  const cuantas = vista === 'equipo' ? filasEquipo.length : filasLista.length;

  return (
    <div className="flex flex-col gap-6">
      <Encabezado
        titulo="Pendientes del mes"
        descripcion={
          data?.alcance === 'compania'
            ? 'Toda la compañía: en qué va cada persona y quién tiene algo pendiente en el mes.'
            : 'Todo tu equipo, a cualquier nivel: en qué va cada persona y quién tiene algo pendiente en el mes.'
        }
      >
        {/* Todo el mes en un Excel: objetivos y su aceptación, cumplimiento, retos de
            Challenge, Valoración y Planner, con una columna «Pendientes» por persona. */}
        <Button
          variant="outline"
          disabled={!elegido || descargar.isPending}
          onClick={() => descargar.mutate({ periodo: elegido.slice(0, 7), alcance })}
        >
          {descargar.isPending ? (
            <Spinner data-icon="inline-start" />
          ) : (
            <FileSpreadsheetIcon data-icon="inline-start" />
          )}
          Exportar seguimiento en Excel
        </Button>
      </Encabezado>

      <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
        <Selector
          id="pendientes-periodo"
          label="Mes"
          placeholder="Elige un mes"
          className="w-full max-w-xs"
          value={elegido}
          onChange={setPeriodo}
          opciones={periodos.map((p) => ({
            value: p.periodo,
            label: `${etiquetaMes(p.periodo)} · ${p.estadoLabel}`,
          }))}
        />
        {data?.puedeElegirAlcance && (
          <ToggleGroup
            value={[data.alcance]}
            onValueChange={(v) => v[0] && setAlcance(v[0] as AlcancePendientes)}
            variant="outline"
            aria-label="De quién son los pendientes"
          >
            <ToggleGroupItem value="compania">Toda la compañía</ToggleGroupItem>
            <ToggleGroupItem value="equipo">Mi equipo</ToggleGroupItem>
          </ToggleGroup>
        )}
        {isFetching && !isLoading && <Spinner className="mb-2.5 text-muted-foreground" />}
      </div>

      {data && <PlazosDelMes datos={data} />}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {VISTAS.map((clave) => (
          <button
            key={clave}
            type="button"
            className="text-left"
            onClick={() => setVista(clave)}
            aria-pressed={vista === clave}
          >
            <Kpi
              label={clave === 'equipo' ? 'Todo el equipo' : LISTAS[clave].corto}
              value={data ? (clave === 'equipo' ? data.personas : data[clave].length) : '—'}
              hint={clave === 'equipo' ? `${alDia} al día` : `de ${data?.personas ?? '—'} personas`}
              cargando={isLoading}
              className={vista === clave ? 'ring-2 ring-primary' : undefined}
            />
          </button>
        ))}
      </div>

      <Card className="gap-0 py-0">
        <CardHeader className="gap-3 border-b py-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-col gap-1">
              <CardTitle className="flex items-center gap-2">
                <Icono className="size-4" />
                {config ? config.titulo : 'Todo el equipo: en qué va cada persona'}
              </CardTitle>
              <CardDescription>
                {data ? `${data.periodoLabel} · ${cuantas} persona(s)` : 'Cargando…'}
              </CardDescription>
            </div>
            <Tabs value={vista} onValueChange={(v) => setVista(v as Vista)}>
              <TabsList>
                {VISTAS.map((clave) => (
                  <TabsTrigger key={clave} value={clave}>
                    {clave === 'equipo' ? 'Todo el equipo' : LISTAS[clave].corto}
                    {data && (
                      <Badge variant="secondary" className="ml-1">
                        {clave === 'equipo' ? data.personas : data[clave].length}
                      </Badge>
                    )}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          </div>
          <div className="relative max-w-sm">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder={
                vista === 'equipo'
                  ? 'Buscar persona, cargo, área o jefe'
                  : 'Buscar persona, cargo, área o responsable'
              }
              className="pl-8"
            />
          </div>
        </CardHeader>

        <EstadoTabla
          cargando={isLoading}
          vacio={cuantas === 0}
          icono={vista === 'equipo' ? <UsersIcon /> : <ListTodoIcon />}
          titulo={
            sinMedicion
              ? 'El mes todavía no termina'
              : vista === 'equipo'
                ? 'Sin personas'
                : 'Sin pendientes'
          }
          descripcion={
            sinMedicion
              ? 'Los cumplimientos se cargan y se aprueban cuando el mes termina: desde el 1 del mes siguiente.'
              : busqueda
                ? 'Nadie coincide con la búsqueda.'
                : config
                  ? config.vacio
                  : 'No hay personas a cargo para mostrar.'
          }
        >
          {vista === 'equipo' && data ? (
            <TablaEquipo filas={filasEquipo} datos={data} />
          ) : (
            <TablaPendientes
              filas={filasLista}
              quien={config?.quien ?? ''}
              conPlazo={vista === 'porAprobar'}
            />
          )}
        </EstadoTabla>
      </Card>
    </div>
  );
}

/**
 * Hasta cuándo va cada paso del mes. Lo que siga por aceptar o por aprobar al
 * vencer, el sistema lo acepta o lo aprueba; cargar es la fecha pactada para
 * que el jefe alcance a revisar.
 */
function PlazosDelMes({ datos }: { datos: Pendientes }) {
  const hoy = hoyLocal();
  const pasos = [
    {
      label: 'Aceptar objetivos',
      dia: datos.plazos.aceptacion,
      nota: datos.plazos.aceptacionPorEdicion
        ? 'People habilitó la edición hasta ese día'
        : 'el día antes de que empiece el mes',
    },
    { label: 'Cargar cumplimiento', dia: datos.plazos.carga, nota: 'día hábil 5' },
    { label: 'Aprobar cumplimiento', dia: datos.plazos.aprobacion, nota: 'día hábil 7' },
  ];
  return (
    <div className="flex flex-col gap-2 rounded-lg border bg-muted/30 px-4 py-3">
      <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-3">
        {pasos.map((paso) => {
          const vencido = !!paso.dia && paso.dia < hoy;
          return (
            <div key={paso.label} className="flex items-start gap-2">
              <ClockIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0">
                <dt className="text-xs text-muted-foreground">{paso.label}</dt>
                <dd className={cn('text-sm font-medium', vencido && 'text-muted-foreground')}>
                  {paso.dia
                    ? `Hasta el ${diaLegible(paso.dia)}`
                    : 'Mientras People tenga la edición abierta'}
                  <span className="font-normal text-muted-foreground">
                    {' '}
                    · {vencido ? 'ya pasó' : paso.nota}
                  </span>
                </dd>
              </div>
            </div>
          );
        })}
      </dl>
      <p className="text-xs text-muted-foreground text-pretty">
        Días hábiles de lunes a viernes, sin festivos. Lo que siga por aceptar o por aprobar al
        vencer su plazo, el sistema lo da por aceptado o aprobado.
      </p>
    </div>
  );
}

/** A quién le toca mover a la persona: el jefe asigna, ella acepta, quien carga y quien aprueba. */
function leToca(fila: FilaEquipo): string {
  switch (fila.etapa) {
    case 'por_asignar':
      return fila.jefe;
    case 'por_aceptar':
      return fila.nombre;
    case 'por_cargar':
      return fila.carga;
    case 'por_aprobar':
      return fila.aprobador;
    default:
      return '';
  }
}

/** Una celda de estado: ✓ si está completo, ⚠ si falta algo, en gris si no aplica todavía. */
function Estado({ ok, children }: { ok: boolean | null; children: ReactNode }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 text-sm',
        ok === null && 'text-muted-foreground',
      )}
    >
      {ok === true && (
        <CircleCheckIcon className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
      )}
      {ok === false && (
        <CircleAlertIcon className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
      )}
      {children}
    </span>
  );
}

function TablaEquipo({ filas, datos }: { filas: FilaEquipo[]; datos: Pendientes }) {
  const medicion = datos.medicionIniciada;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Persona</TableHead>
          <TableHead className="hidden 2xl:table-cell">Jefe</TableHead>
          <TableHead>Objetivos</TableHead>
          <TableHead>Aceptación</TableHead>
          <TableHead>Cumplimiento</TableHead>
          <TableHead>Aprobación</TableHead>
          <TableHead>En qué va</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {filas.map((fila) => {
          const etapa = ETAPAS[fila.etapa];
          const IconoEtapa = etapa.icono;
          const quien = leToca(fila);
          return (
            <TableRow key={fila.colaborador}>
              <TableCell>
                <div className="flex max-w-64 flex-col">
                  <span className="truncate font-medium">{fila.nombre}</span>
                  <span className="truncate text-xs text-muted-foreground" title={fila.cargo}>
                    {fila.cargo}
                  </span>
                  {/* En pantallas angostas el jefe no tiene columna: va debajo del cargo. */}
                  {fila.jefe && (
                    <span className="truncate text-xs text-muted-foreground 2xl:hidden">
                      Jefe: {fila.jefe}
                    </span>
                  )}
                </div>
              </TableCell>
              <TableCell className="hidden text-sm text-muted-foreground 2xl:table-cell">
                {fila.jefe || '—'}
              </TableCell>
              <TableCell>
                {fila.objetivos === 0 ? (
                  <Estado ok={false}>Sin objetivos</Estado>
                ) : (
                  <Estado ok={fila.completo}>
                    {fila.objetivos} · {fila.pesoAsignado}%
                  </Estado>
                )}
              </TableCell>
              <TableCell>
                <Aceptacion fila={fila} />
              </TableCell>
              <TableCell>
                {fila.objetivos === 0 ? (
                  <Estado ok={null}>—</Estado>
                ) : !medicion ? (
                  <Estado ok={null}>Desde el {inicioDeMedicion(datos.periodo)}</Estado>
                ) : (
                  <div className="flex flex-col">
                    <Estado
                      ok={fila.cargados === fila.objetivos && !fila.sinEvidencia && !fila.devueltos}
                    >
                      {fila.cargados} de {fila.objetivos} cargados
                    </Estado>
                    {(fila.sinEvidencia > 0 || fila.devueltos > 0) && (
                      <span className="text-xs text-muted-foreground">
                        {[
                          fila.sinEvidencia ? `${fila.sinEvidencia} sin evidencia` : '',
                          fila.devueltos ? `${fila.devueltos} devuelto(s)` : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    )}
                  </div>
                )}
              </TableCell>
              <TableCell className="max-w-48 whitespace-normal">
                {fila.objetivos === 0 || !medicion || fila.cargados === 0 ? (
                  <Estado ok={null}>—</Estado>
                ) : (
                  <div className="flex flex-col">
                    <Estado ok={fila.porAprobar === 0}>
                      {fila.aprobados} de {fila.cargados} aprobados
                    </Estado>
                    {fila.porAprobar > 0 && (
                      <span className="text-xs text-muted-foreground">
                        {fila.porAprobar} por aprobar{fila.aprobador ? ` · ${fila.aprobador}` : ''}
                      </span>
                    )}
                    {fila.aprobadosPorSistema > 0 && (
                      <span className="text-xs text-muted-foreground">
                        {fila.aprobadosPorSistema} por el sistema (venció el plazo)
                      </span>
                    )}
                  </div>
                )}
              </TableCell>
              <TableCell className="max-w-44 whitespace-normal">
                <div className="flex flex-col items-start gap-1">
                  <Badge
                    variant="outline"
                    className={cn(
                      'gap-1',
                      etapa.alDia
                        ? 'border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                        : 'border-amber-500/40 text-amber-700 dark:text-amber-300',
                    )}
                  >
                    <IconoEtapa />
                    {etapa.label}
                  </Badge>
                  {quien && (
                    <span className="text-xs text-muted-foreground">
                      {quien === fila.nombre ? 'Le toca a la persona' : `Le toca a ${quien}`}
                    </span>
                  )}
                </div>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

function Aceptacion({ fila }: { fila: FilaEquipo }) {
  if (fila.objetivos === 0) return <Estado ok={null}>—</Estado>;
  if (fila.rechazados > 0) return <Estado ok={false}>{fila.rechazados} rechazado(s)</Estado>;
  if (fila.porAceptar > 0) return <Estado ok={false}>{fila.porAceptar} por aceptar</Estado>;
  if (fila.sinAceptacion === fila.objetivos) return <Estado ok={null}>No aplica</Estado>;
  return (
    <Estado ok>
      {fila.aceptados} de {fila.objetivos} aceptados
    </Estado>
  );
}

function TablaPendientes({
  filas,
  quien,
  conPlazo,
}: {
  filas: FilaPendiente[];
  quien: string;
  conPlazo: boolean;
}) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Persona</TableHead>
          <TableHead className="hidden md:table-cell">Área</TableHead>
          <TableHead>Pendiente</TableHead>
          <TableHead>{quien}</TableHead>
          {conPlazo && <TableHead>Plazo</TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {filas.map((fila) => (
          <TableRow key={fila.colaborador}>
            <TableCell>
              <div className="flex flex-col">
                <span className="font-medium">{fila.nombre}</span>
                <span className="text-xs text-muted-foreground">{fila.cargo}</span>
              </div>
            </TableCell>
            <TableCell className="hidden text-sm text-muted-foreground md:table-cell">
              {fila.area || '—'}
            </TableCell>
            <TableCell className="text-sm whitespace-normal">{fila.detalle}</TableCell>
            <TableCell className="text-sm">
              {fila.responsable === fila.nombre ? (
                <span className="text-muted-foreground">La misma persona</span>
              ) : (
                fila.responsable
              )}
            </TableCell>
            {conPlazo && (
              <TableCell className="text-sm">
                {fila.plazo ? `Hasta el ${diaLegible(fila.plazo)}` : '—'}
              </TableCell>
            )}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
