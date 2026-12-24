import { useState, type FormEvent } from 'react';
import { ArrowUpRightIcon, HandHelpingIcon, SendIcon } from 'lucide-react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldDescription,
  FieldLabel,
  InputFecha,
  Spinner,
  Textarea,
} from '@/shared/components/ui';
import { diaLegible, etiquetaMes } from '../../api';
import { fechaHora } from '../../flujo';
import {
  ETIQUETA_APOYO,
  MINIMOS,
  hoyLocal,
  planApi,
  useAtenderApoyo,
  usePlanMutation,
  type Apoyo,
  type ApoyoListado,
  type EstadoApoyo,
  type Plan,
} from '../../plan';
import { Selector } from '../Piezas';
import { Alerta, EstadoApoyoBadge } from './PiezasPlan';

/** Lo que pide cada paso al atender una petición: derivar y resolver piden texto. */
const PIDE_TEXTO: Partial<Record<EstadoApoyo, { minimo: number; etiqueta: string }>> = {
  derivado: { minimo: MINIMOS.motivo, etiqueta: 'A quién del área se la pasaste' },
  resuelto: { minimo: MINIMOS.respuesta, etiqueta: 'Cómo se resolvió' },
};

const VERBO: Record<EstadoApoyo, string> = {
  recibido: 'Recibir',
  en_revision: 'Tomar',
  derivado: 'Derivar al área',
  resuelto: 'Resolver',
};

/** Tomarla, derivarla o resolverla. Tomarla no pide nada; las otras, una respuesta. */
function AtenderApoyo({ apoyo }: { apoyo: Apoyo }) {
  const [paso, setPaso] = useState<EstadoApoyo | null>(null);
  const [respuesta, setRespuesta] = useState('');
  const atender = useAtenderApoyo();
  const pide = paso ? PIDE_TEXTO[paso] : undefined;
  const corto = pide ? respuesta.trim().length < pide.minimo : false;

  const ejecutar = (estado: EstadoApoyo) => {
    if (!PIDE_TEXTO[estado]) {
      atender.mutate({ apoyo: apoyo.id, estado });
      return;
    }
    setRespuesta('');
    setPaso(estado);
  };
  const enviar = (evento: FormEvent) => {
    evento.preventDefault();
    if (!paso || corto) return;
    atender.mutate(
      { apoyo: apoyo.id, estado: paso, respuesta: respuesta.trim() },
      { onSuccess: () => setPaso(null) },
    );
  };

  return (
    <>
      <div className="flex flex-wrap gap-2">
        {apoyo.siguientes.map((estado) => (
          <Button
            key={estado}
            size="sm"
            variant={estado === 'resuelto' ? 'default' : 'outline'}
            disabled={atender.isPending}
            onClick={() => ejecutar(estado)}
          >
            {VERBO[estado]}
          </Button>
        ))}
      </div>
      <Dialog open={!!paso} onOpenChange={(abierto) => !abierto && setPaso(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{paso ? VERBO[paso] : ''} la petición</DialogTitle>
            <DialogDescription className="text-pretty">{apoyo.necesito}</DialogDescription>
          </DialogHeader>
          <form onSubmit={enviar} className="flex flex-col gap-4">
            <Field>
              <FieldLabel htmlFor={`apoyo-respuesta-${apoyo.id}`}>{pide?.etiqueta}</FieldLabel>
              <Textarea
                id={`apoyo-respuesta-${apoyo.id}`}
                value={respuesta}
                onChange={(e) => setRespuesta(e.target.value)}
                rows={3}
                maxLength={2000}
              />
              <FieldDescription>
                Lo ve {apoyo.solicitadoPorNombre || 'quien la pidió'}.
                {pide && respuesta.trim().length < pide.minimo
                  ? ` Mínimo ${pide.minimo} caracteres.`
                  : ''}
              </FieldDescription>
            </Field>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setPaso(null)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={corto || atender.isPending}>
                {atender.isPending && <Spinner data-icon="inline-start" />}
                {paso ? VERBO[paso] : ''}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Una petición de apoyo: qué se necesita, de qué área, para cuándo y en qué va. */
export function TarjetaApoyo({
  apoyo,
  onVerPlan,
}: {
  apoyo: Apoyo | ApoyoListado;
  /** En la bandeja: abre el plan del objetivo de donde salió. */
  onVerPlan?: () => void;
}) {
  const listado = 'objetivoTexto' in apoyo ? apoyo : null;
  return (
    <li className="flex flex-col gap-2 rounded-lg border p-4">
      <div className="flex flex-wrap items-center gap-2">
        <EstadoApoyoBadge estado={apoyo.estado} />
        {apoyo.sinAtenderATiempo && <Alerta>Sin atender a tiempo</Alerta>}
        {apoyo.vencida && apoyo.estado !== 'resuelto' && <Alerta>Pasó la fecha</Alerta>}
        <span className="text-xs text-muted-foreground">
          {apoyo.areaNombre} · para el {diaLegible(apoyo.fechaLimite)}
        </span>
      </div>
      {listado && (
        <p className="text-xs text-muted-foreground text-pretty">
          <span className="font-medium text-foreground">{listado.colaboradorNombre}</span> ·{' '}
          {listado.objetivoTexto} · {etiquetaMes(listado.periodo)}
        </p>
      )}
      <p className="text-sm whitespace-pre-line text-pretty">{apoyo.necesito}</p>
      {apoyo.focoDescripcion && (
        <p className="text-xs text-muted-foreground text-pretty">Foco: {apoyo.focoDescripcion}</p>
      )}
      <p className="text-xs text-muted-foreground text-pretty">
        Pidió {apoyo.solicitadoPorNombre || 'alguien'} el {fechaHora(apoyo.fecha)} · la recibe{' '}
        {apoyo.destinatarioNombre || 'People'}
        {apoyo.estado === 'recibido' &&
          !apoyo.escaladoANombre &&
          `, que tiene hasta el ${diaLegible(apoyo.plazoRespuesta)} para atenderla`}
        .
        {apoyo.escaladoANombre && (
          <>
            {' '}
            <ArrowUpRightIcon className="inline size-3" aria-hidden /> Escalada a{' '}
            {apoyo.escaladoANombre}
            {apoyo.fechaEscalamiento && ` el ${fechaHora(apoyo.fechaEscalamiento)}`}.
          </>
        )}
      </p>
      {apoyo.respuesta && (
        <p className="rounded-md bg-muted/50 px-3 py-2 text-sm text-pretty">
          <span className="font-medium">
            {ETIQUETA_APOYO[apoyo.estado]}
            {apoyo.atendidoPorNombre && ` por ${apoyo.atendidoPorNombre}`}:
          </span>{' '}
          {apoyo.respuesta}
        </p>
      )}
      {(apoyo.puedeAtender || onVerPlan) && (
        <div className="flex flex-wrap items-center gap-2">
          {apoyo.puedeAtender && <AtenderApoyo apoyo={apoyo} />}
          {onVerPlan && (
            <Button size="sm" variant="ghost" className="ml-auto" onClick={onVerPlan}>
              Ver el plan
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

/** Pedir apoyo a otra área: lo recibe el líder de quien lo pide. */
export function FormularioApoyo({ plan, onListo }: { plan: Plan; onListo: () => void }) {
  const [area, setArea] = useState('');
  const [necesito, setNecesito] = useState('');
  const [fecha, setFecha] = useState('');
  const [foco, setFoco] = useState('');
  const pedir = usePlanMutation(
    plan.objetivo.id,
    () =>
      planApi.pedirApoyo(plan.objetivo.id, {
        area: Number(area),
        necesito: necesito.trim(),
        fechaLimite: fecha,
        ...(foco ? { foco: Number(foco) } : {}),
      }),
    'Petición enviada a tu líder',
  );
  const corto = necesito.trim().length < MINIMOS.necesito;
  const listo = !!area && !!fecha && !corto;

  const enviar = (evento: FormEvent) => {
    evento.preventDefault();
    if (listo) pedir.mutate(undefined, { onSuccess: onListo });
  };

  return (
    <form onSubmit={enviar} className="flex flex-col gap-4 rounded-lg border border-dashed p-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Selector
          id={`apoyo-area-${plan.objetivo.id}`}
          label="Área a la que le pides apoyo"
          placeholder="Elige el área"
          value={area}
          onChange={setArea}
          opciones={plan.areas.map((a) => ({ value: String(a.id), label: a.nombre }))}
        />
        <Field>
          <FieldLabel htmlFor={`apoyo-fecha-${plan.objetivo.id}`}>Para cuándo</FieldLabel>
          <InputFecha
            id={`apoyo-fecha-${plan.objetivo.id}`}
            value={fecha}
            onChange={setFecha}
            min={hoyLocal()}
            required
          />
        </Field>
      </div>
      <Field>
        <FieldLabel htmlFor={`apoyo-necesito-${plan.objetivo.id}`}>Qué necesitas</FieldLabel>
        <Textarea
          id={`apoyo-necesito-${plan.objetivo.id}`}
          value={necesito}
          onChange={(e) => setNecesito(e.target.value)}
          rows={3}
          maxLength={2000}
          placeholder="Ej.: Confirmar inventario en las bodegas de Cali antes del 10"
        />
        <FieldDescription>
          La recibe tu líder: si no la atiende en dos días hábiles, pasa a su jefe.
          {necesito.length > 0 && corto ? ` Mínimo ${MINIMOS.necesito} caracteres.` : ''}
        </FieldDescription>
      </Field>
      {plan.focos.length > 0 && (
        <Selector
          id={`apoyo-foco-${plan.objetivo.id}`}
          label="Foco relacionado (opcional)"
          placeholder="Ninguno"
          value={foco}
          onChange={setFoco}
          opciones={plan.focos.map((f, i) => ({
            value: String(f.id),
            label: `${i + 1}. ${f.descripcion}`,
          }))}
        />
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onListo}>
          Cancelar
        </Button>
        <Button type="submit" disabled={!listo || pedir.isPending}>
          {pedir.isPending ? (
            <Spinner data-icon="inline-start" />
          ) : (
            <SendIcon data-icon="inline-start" />
          )}
          Pedir apoyo
        </Button>
      </div>
    </form>
  );
}

/** Las peticiones del plan y el botón para hacer una. */
export function ApoyosPlan({ plan }: { plan: Plan }) {
  const [pidiendo, setPidiendo] = useState(false);
  return (
    <div className="flex flex-col gap-3">
      {plan.apoyos.length > 0 ? (
        <ul className="flex flex-col gap-3">
          {plan.apoyos.map((apoyo) => (
            <TarjetaApoyo key={apoyo.id} apoyo={apoyo} />
          ))}
        </ul>
      ) : (
        !pidiendo && <p className="text-sm text-muted-foreground">Sin peticiones de apoyo.</p>
      )}
      {plan.permisos.pedirApoyo &&
        (pidiendo ? (
          <FormularioApoyo plan={plan} onListo={() => setPidiendo(false)} />
        ) : (
          <div>
            <Button variant="outline" size="sm" onClick={() => setPidiendo(true)}>
              <HandHelpingIcon data-icon="inline-start" />
              Pedir apoyo a otra área
            </Button>
          </div>
        ))}
    </div>
  );
}
