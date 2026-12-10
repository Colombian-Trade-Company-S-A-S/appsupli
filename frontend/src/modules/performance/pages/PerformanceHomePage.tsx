import { Link } from 'react-router-dom';
import {
  ArrowRightIcon,
  CircleXIcon,
  ClipboardCheckIcon,
  ClockIcon,
  ListChecksIcon,
  UsersIcon,
} from 'lucide-react';
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/shared/components/ui';
import { Encabezado, Kpi } from '@/shared/components/layout';
import { EsqueletoPagina } from '@/shared/components/feedback';
import { diaLegible, etiquetaMes, fechaMasCercana, type ConteoMes } from '../api';
import { useResumenPerformance } from '../hooks';
import { EstadoDelMes } from '../components/Piezas';
import { BASE } from './PerformanceLayout';

const total = (filas: ConteoMes[]) => filas.reduce((suma, fila) => suma + fila.cantidad, 0);
const meses = (filas: ConteoMes[]) => filas.map((fila) => etiquetaMes(fila.periodo)).join(' y ');

/**
 * La portada del sub-módulo: en qué va el mes.
 *
 * Cada quien ve lo suyo: el colaborador su ponderación, el líder cuántas
 * personas de su equipo ya quedaron completas. Arriba, lo que espera una
 * respuesta: objetivos por aceptar, o rechazados por corregir.
 */
export default function PerformanceHomePage() {
  const { data: resumen, isLoading } = useResumenPerformance();

  if (isLoading || !resumen)
    return <EsqueletoPagina forma="tablero" label="Abriendo Objetivos y KPIs…" />;

  const { capacidades, porAceptar, rechazadosEquipo } = resumen;
  const esLider = capacidades.esLider || capacidades.puedeDefinirACualquiera;
  const cuantosPorAceptar = total(porAceptar);
  const cuantosRechazados = total(rechazadosEquipo);
  const plazoPorAceptar = fechaMasCercana(porAceptar.map((fila) => fila.plazo));

  return (
    <div className="flex flex-col gap-6">
      <Encabezado
        titulo="Objetivos y KPIs"
        descripcion="La medición cuantitativa del Performance: qué se espera de cada persona este mes y con qué se mide."
      >
        <EstadoDelMes estado={resumen.estado} label={resumen.estadoLabel} />
      </Encabezado>

      {cuantosPorAceptar > 0 && (
        <Alert>
          <ClockIcon />
          <AlertTitle>
            Tienes {cuantosPorAceptar} objetivo{cuantosPorAceptar === 1 ? '' : 's'} por aceptar
          </AlertTitle>
          <AlertDescription className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="text-pretty">
              De {meses(porAceptar)}. Revísalos uno por uno: acéptalos o recházalos con el motivo.
              {plazoPorAceptar &&
                ` Tienes hasta el ${diaLegible(plazoPorAceptar)}: lo que no respondas, el sistema lo da por aceptado.`}
            </span>
            <Button
              size="sm"
              variant="outline"
              render={<Link to={`${BASE}/mis-objetivos?periodo=${porAceptar[0].periodo}`} />}
            >
              Revisar mis objetivos
              <ArrowRightIcon data-icon="inline-end" />
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {cuantosRechazados > 0 && (
        <Alert variant="destructive">
          <CircleXIcon />
          <AlertTitle>
            Tu equipo rechazó {cuantosRechazados} objetivo{cuantosRechazados === 1 ? '' : 's'}
          </AlertTitle>
          <AlertDescription className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="text-pretty">
              De {meses(rechazadosEquipo)}. Lee el motivo y corrígelos: les vuelven a llegar para
              que los acepten.
            </span>
            <Button
              size="sm"
              variant="outline"
              render={<Link to={`${BASE}/pendientes?periodo=${rechazadosEquipo[0].periodo}`} />}
            >
              Ver pendientes
              <ArrowRightIcon data-icon="inline-end" />
            </Button>
          </AlertDescription>
        </Alert>
      )}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi
          label="Periodo"
          value={etiquetaMes(resumen.periodo)}
          hint={
            resumen.estado === 'definicion'
              ? 'Se pueden definir y editar objetivos'
              : 'Los objetivos quedaron congelados'
          }
        />
        <Kpi
          label="Mis objetivos"
          value={resumen.misObjetivos}
          hint={`${resumen.miPonderacion}% de ponderación asignada`}
          extra={<ListChecksIcon className="size-4 text-muted-foreground" />}
        />
        {esLider && (
          <>
            <Kpi
              label="Mi equipo"
              value={resumen.equipo}
              hint={`${resumen.equipoSinObjetivos} sin objetivos este mes`}
              extra={<UsersIcon className="size-4 text-muted-foreground" />}
            />
            <Kpi
              label="Completos al 100%"
              value={`${resumen.equipoCompleto} de ${resumen.equipo}`}
              hint="Personas cuyos objetivos ya suman 100%"
              extra={<ClipboardCheckIcon className="size-4 text-muted-foreground" />}
            />
          </>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Mis objetivos</CardTitle>
            <CardDescription>
              Lo que se definió para ti este mes, con su meta y su peso. Se consulta, no se edita:
              los objetivos los define tu jefe.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button variant="outline" render={<Link to={`${BASE}/mis-objetivos`} />}>
              Ver mis objetivos
              <ArrowRightIcon data-icon="inline-end" />
            </Button>
          </CardContent>
        </Card>

        {esLider && (
          <Card>
            <CardHeader>
              <CardTitle>Objetivos del equipo</CardTitle>
              <CardDescription>
                Define los objetivos de cada persona a tu cargo. La ponderación de cada una debe
                sumar 100% para poder poner el mes en medición.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Button render={<Link to={`${BASE}/equipo`} />}>
                Definir objetivos
                <ArrowRightIcon data-icon="inline-end" />
              </Button>
            </CardContent>
          </Card>
        )}
      </div>

      <Card className="border-dashed bg-muted/30">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm">
            <ClipboardCheckIcon className="size-4 text-muted-foreground" />
            Cómo se mide el mes
          </CardTitle>
          <CardDescription>
            Los objetivos se definen antes de que el mes empiece; cuando arranca, quedan congelados.
            Cada persona acepta o rechaza, con el motivo, los objetivos que le asignan; si rechaza
            uno, su jefe lo corrige y le vuelve a llegar. Cuando el mes termina, cada quien registra
            su % de cumplimiento (0 a 100) con el enlace de la evidencia, y su jefe la revisa y lo
            aprueba. Con asesores y promotores lo registra el jefe inmediato y lo aprueba el Trade
            Marketing Manager. De ahí salen el semáforo —verde ≥ 100%, naranja 85–99.9%, rojo &lt;
            85%— y el Top Performance.
          </CardDescription>
        </CardHeader>
      </Card>
    </div>
  );
}
