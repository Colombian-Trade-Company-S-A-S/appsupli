import { useMemo, useState } from 'react';
import { ClipboardListIcon, HandHelpingIcon, InfoIcon, SearchIcon } from 'lucide-react';
import {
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
  ToggleGroup,
  ToggleGroupItem,
} from '@/shared/components/ui';
import { Encabezado, EstadoTabla, Kpi } from '@/shared/components/layout';
import { etiquetaMes, periodoPorDefecto } from '../api';
import { useOpcionesPerformance } from '../hooks';
import { useApoyos, useTableroPlanes, type FilaTableroPlan } from '../plan';
import { Selector } from '../components/Piezas';
import { TarjetaApoyo } from '../components/plan/ApoyosPlan';
import { PlanDelObjetivo } from '../components/plan/PlanDelObjetivo';
import { CicloPlan, ResumenPlanCelda } from '../components/plan/PiezasPlan';

type Filtro = 'todos' | 'sin_plan' | 'vencidos' | 'apoyos' | 'cerrados';

const FILTROS: Record<Filtro, (fila: FilaTableroPlan) => boolean> = {
  todos: () => true,
  sin_plan: (f) => f.plan.disponible && f.plan.estado === 'sin_plan',
  vencidos: (f) => f.plan.vencidos > 0,
  apoyos: (f) => f.plan.apoyosAbiertos > 0,
  cerrados: (f) => f.plan.estado === 'cerrado',
};

/**
 * «Planes del equipo»: dónde se necesita la atención del líder, sin abrir cada
 * plan. Es la vista del líder del framework «Plan del objetivo»: el estado de
 * cada plan, los focos vencidos y las peticiones de apoyo por atender.
 *
 * El líder ve a todo su equipo hacia abajo; CEO y People, la compañía (o solo
 * su equipo). Solo aparecen las personas con el plan habilitado.
 */
export default function PlanesEquipoPage() {
  const { data: opciones } = useOpcionesPerformance();
  const periodos = opciones?.periodos ?? [];
  const [periodo, setPeriodo] = useState('');
  const [alcance, setAlcance] = useState<'compania' | 'equipo' | undefined>();
  const [filtro, setFiltro] = useState<Filtro>('todos');
  const [busqueda, setBusqueda] = useState('');
  const [planDe, setPlanDe] = useState<number | null>(null);
  const elegido = periodo || periodoPorDefecto(periodos);
  const { data, isLoading, isFetching } = useTableroPlanes(elegido, alcance);
  const { data: apoyos } = useApoyos();
  const porAtender = apoyos?.porAtender ?? [];

  const filas = useMemo(() => {
    const texto = busqueda.trim().toLowerCase();
    return (data?.filas ?? []).filter(
      (fila) =>
        FILTROS[filtro](fila) &&
        (!texto ||
          `${fila.colaboradorNombre} ${fila.objetivoTexto} ${fila.area}`
            .toLowerCase()
            .includes(texto)),
    );
  }, [data, filtro, busqueda]);
  const totales = data?.totales;

  const tarjetas: { clave: Filtro; label: string; valor?: number; hint: string }[] = [
    {
      clave: 'sin_plan',
      label: 'Planes sin registrar',
      valor: totales?.sinPlan,
      hint: `de ${totales?.objetivos ?? '—'} objetivos aceptados`,
    },
    {
      clave: 'vencidos',
      label: 'Con focos vencidos',
      valor: totales?.conVencidos,
      hint: 'pasó la fecha y no se completaron',
    },
    {
      clave: 'apoyos',
      label: 'Apoyos abiertos',
      valor: totales?.apoyosAbiertos,
      hint: 'peticiones a otras áreas sin resolver',
    },
    {
      clave: 'cerrados',
      label: 'Planes cerrados',
      valor: totales?.cerrados,
      hint: 'con qué funcionó y qué ajustamos',
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <Encabezado
        titulo="Planes del equipo"
        descripcion="El cómo de cada objetivo del mes: qué planes faltan, qué focos se vencieron y qué apoyos piden. Revísalos antes del día 15."
      />

      <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
        <Selector
          id="planes-periodo"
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
            onValueChange={(v) => v[0] && setAlcance(v[0] as 'compania' | 'equipo')}
            variant="outline"
            aria-label="De quién son los planes"
          >
            <ToggleGroupItem value="compania">Toda la compañía</ToggleGroupItem>
            <ToggleGroupItem value="equipo">Mi equipo</ToggleGroupItem>
          </ToggleGroup>
        )}
        {isFetching && !isLoading && <Spinner className="mb-2.5 text-muted-foreground" />}
      </div>

      {data && <CicloPlan ciclo={data.ciclo} />}

      {data && data.sinHabilitar > 0 && (
        <p className="flex items-start gap-2 text-sm text-muted-foreground">
          <InfoIcon className="mt-0.5 size-4 shrink-0" />
          <span className="text-pretty">
            {data.sinHabilitar === 1
              ? 'Una persona de este alcance no tiene'
              : `${data.sinHabilitar} personas de este alcance no tienen`}{' '}
            el plan del objetivo habilitado: el piloto se activa persona por persona desde
            Administración.
          </span>
        </p>
      )}

      {porAtender.length > 0 && (
        <Card className="gap-0 py-0">
          <CardHeader className="border-b py-4">
            <CardTitle className="flex items-center gap-2">
              <HandHelpingIcon className="size-4" />
              Peticiones de apoyo por atender
            </CardTitle>
            <CardDescription className="text-pretty">
              Te llegan de tu equipo (o te las escalaron). Tómalas, derívalas al área o resuélvelas:
              si no se atienden en dos días hábiles, pasan a tu jefe.
            </CardDescription>
          </CardHeader>
          <ul className="flex flex-col gap-3 p-4 sm:p-6">
            {porAtender.map((apoyo) => (
              <TarjetaApoyo
                key={apoyo.id}
                apoyo={apoyo}
                onVerPlan={() => setPlanDe(apoyo.objetivo)}
              />
            ))}
          </ul>
        </Card>
      )}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {tarjetas.map((tarjeta) => (
          <button
            key={tarjeta.clave}
            type="button"
            className="text-left"
            onClick={() => setFiltro(filtro === tarjeta.clave ? 'todos' : tarjeta.clave)}
            aria-pressed={filtro === tarjeta.clave}
          >
            <Kpi
              label={tarjeta.label}
              value={tarjeta.valor ?? '—'}
              hint={tarjeta.hint}
              cargando={isLoading}
              className={filtro === tarjeta.clave ? 'ring-2 ring-primary' : undefined}
            />
          </button>
        ))}
      </div>

      <Card className="gap-0 py-0">
        <CardHeader className="gap-3 border-b py-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-col gap-1">
              <CardTitle>
                {filtro === 'todos'
                  ? 'Todos los objetivos'
                  : tarjetas.find((t) => t.clave === filtro)?.label}
              </CardTitle>
              <CardDescription>
                {data
                  ? `${filas.length} de ${data.filas.length} objetivos · ${data.personas} persona${data.personas === 1 ? '' : 's'} con el plan habilitado`
                  : 'Cargando…'}
                {totales && totales.porAceptar > 0 && ` · ${totales.porAceptar} por aceptar`}
              </CardDescription>
            </div>
            <div className="relative w-full max-w-xs">
              <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                aria-label="Buscar por persona, objetivo o área"
                placeholder="Buscar persona, objetivo o área"
                className="pl-8"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
              />
            </div>
          </div>
        </CardHeader>
        <EstadoTabla
          cargando={isLoading}
          vacio={filas.length === 0}
          icono={<ClipboardListIcon />}
          titulo={data?.filas.length ? 'Nada con este filtro' : 'Todavía no hay objetivos con plan'}
          descripcion={
            data?.filas.length
              ? 'Cambia el filtro o la búsqueda.'
              : 'Aparecen cuando las personas con el plan habilitado tengan objetivos este mes.'
          }
        >
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Persona y objetivo</TableHead>
                <TableHead className="text-right">Peso</TableHead>
                <TableHead>Plan</TableHead>
                <TableHead className="w-28" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {filas.map((fila) => (
                <TableRow key={fila.objetivo}>
                  <TableCell className="max-w-md">
                    <p className="font-medium">{fila.colaboradorNombre}</p>
                    <p className="text-xs text-muted-foreground">
                      {[fila.cargo, fila.area, fila.jefe && `líder ${fila.jefe}`]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                    <p className="mt-1 text-sm text-pretty">{fila.objetivoTexto}</p>
                  </TableCell>
                  <TableCell className="text-right font-medium tabular-nums">
                    {Number(fila.peso)}%
                  </TableCell>
                  <TableCell>
                    <ResumenPlanCelda plan={fila.plan} />
                  </TableCell>
                  <TableCell className="text-right">
                    {fila.plan.disponible && (
                      <Button variant="outline" size="sm" onClick={() => setPlanDe(fila.objetivo)}>
                        {fila.plan.esEditor && fila.plan.estado === 'sin_plan'
                          ? 'Registrar plan'
                          : 'Ver plan'}
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </EstadoTabla>
      </Card>

      <PlanDelObjetivo objetivo={planDe} onCerrar={() => setPlanDe(null)} />
    </div>
  );
}
