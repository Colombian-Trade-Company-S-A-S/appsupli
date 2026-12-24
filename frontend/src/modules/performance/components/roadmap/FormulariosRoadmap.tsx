import { useState, type FormEvent } from 'react';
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
  Input,
  InputFecha,
  Spinner,
  Textarea,
} from '@/shared/components/ui';
import { Selector } from '../Piezas';
import {
  ETIQUETA_HORIZONTE,
  fechaCorta,
  roadmapApi,
  useRoadmapMutation,
  type GranObjetivo,
  type Hito,
  type Horizonte,
  type OpcionesRoadmap,
  type TipoHito,
} from '../../roadmap';
import { Buscador } from './PiezasRoadmap';

const SIN = 'ninguno';

const faltan = (valor: string, minimo: number) => {
  const largo = valor.trim().length;
  return largo < minimo ? `Faltan ${minimo - largo} caracteres.` : null;
};

/**
 * Crear o editar un gran objetivo: nombre, horizonte, a cuál aporta, de qué
 * dirección o área es, quién lo lidera y qué resultado se espera.
 */
export function FormularioObjetivo({
  objetivo,
  objetivos,
  opciones,
  yo,
  onCerrar,
}: {
  /** Nulo para crear uno nuevo. */
  objetivo: GranObjetivo | null;
  objetivos: GranObjetivo[];
  opciones: OpcionesRoadmap;
  yo: number;
  onCerrar: () => void;
}) {
  const persona = opciones.personas.find((p) => p.id === yo);
  const areaPropia = opciones.areas.find((a) => a.nombre === persona?.area)?.id;
  const [datos, setDatos] = useState({
    nombre: objetivo?.nombre ?? '',
    horizonte: (objetivo?.horizonte ?? 'corto') as Horizonte,
    aportaA: objetivo?.aportaA ? String(objetivo.aportaA) : '',
    direccion: objetivo ? objetivo.direccion : (persona?.direccion ?? ''),
    area: objetivo
      ? objetivo.area
        ? String(objetivo.area)
        : ''
      : areaPropia
        ? String(areaPropia)
        : '',
    lider: String(objetivo?.lider ?? yo),
    descripcion: objetivo?.descripcion ?? '',
    resultadoEsperado: objetivo?.resultadoEsperado ?? '',
  });
  const cambiar = (cambios: Partial<typeof datos>) =>
    setDatos((actual) => ({ ...actual, ...cambios }));

  const permitidos = opciones.aportaA[datos.horizonte] ?? [];
  const padres = objetivos.filter((o) => o.id !== objetivo?.id && permitidos.includes(o.horizonte));
  const aportaA = permitidos.length ? datos.aportaA : '';
  const nombreCorto = faltan(datos.nombre, opciones.minimoNombre);
  const sinPadre = datos.horizonte === 'corto' && !aportaA;
  const sinLugar = !datos.direccion && !datos.area;

  const guardar = useRoadmapMutation(
    () => {
      const payload = {
        nombre: datos.nombre.trim(),
        horizonte: datos.horizonte,
        aportaA: aportaA ? Number(aportaA) : null,
        direccion: datos.direccion,
        area: datos.area ? Number(datos.area) : null,
        lider: Number(datos.lider),
        descripcion: datos.descripcion.trim(),
        resultadoEsperado: datos.resultadoEsperado.trim(),
      };
      return objetivo
        ? roadmapApi.editarObjetivo(objetivo.id, payload)
        : roadmapApi.crearObjetivo(payload);
    },
    objetivo ? 'Gran objetivo actualizado' : 'Gran objetivo creado en borrador',
  );

  const enviar = (evento: FormEvent) => {
    evento.preventDefault();
    if (!nombreCorto && !sinPadre && !sinLugar) guardar.mutate(undefined, { onSuccess: onCerrar });
  };

  const lideres = opciones.personas
    .filter((p) => p.puedeLiderar || p.id === objetivo?.lider)
    .map((p) => ({
      value: String(p.id),
      label: p.nombre,
      detalle: [p.cargo, p.area].filter(Boolean).join(' · '),
    }));

  return (
    <Dialog open onOpenChange={(abierto) => !abierto && onCerrar()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{objetivo ? 'Editar el gran objetivo' : 'Nuevo gran objetivo'}</DialogTitle>
          <DialogDescription className="text-pretty">
            {objetivo
              ? 'Los cambios quedan en el historial.'
              : 'Nace en borrador: solo lo ves tú (y quien está arriba). Agrégale los hitos y publícalo para que lo vea el equipo.'}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={enviar} className="flex flex-col gap-4" noValidate>
          <Field>
            <FieldLabel htmlFor="objetivo-nombre">Nombre</FieldLabel>
            <Input
              id="objetivo-nombre"
              value={datos.nombre}
              maxLength={200}
              onChange={(e) => cambiar({ nombre: e.target.value })}
              placeholder="Ej.: Supli OS: operación digital en Colombia, México, Perú y EE. UU."
              aria-invalid={datos.nombre.length > 0 && !!nombreCorto}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Selector
              id="objetivo-horizonte"
              label="Horizonte"
              placeholder="Elige el horizonte"
              value={datos.horizonte}
              onChange={(valor) => cambiar({ horizonte: valor as Horizonte })}
              opciones={opciones.horizontes}
            />
            {permitidos.length > 0 ? (
              <Selector
                id="objetivo-aporta"
                label={datos.horizonte === 'corto' ? 'Aporta a (obligatorio)' : 'Aporta a'}
                placeholder={padres.length ? 'Elige el gran objetivo' : 'Todavía no hay a cuál'}
                value={aportaA || (datos.horizonte === 'corto' ? '' : SIN)}
                onChange={(valor) => cambiar({ aportaA: valor === SIN ? '' : valor })}
                opciones={[
                  ...(datos.horizonte === 'corto' ? [] : [{ value: SIN, label: 'A ninguno' }]),
                  ...padres.map((o) => ({
                    value: String(o.id),
                    label: `${o.nombre} · ${ETIQUETA_HORIZONTE[o.horizonte].toLowerCase()}`,
                  })),
                ]}
              />
            ) : (
              <Field>
                <FieldLabel>Aporta a</FieldLabel>
                <FieldDescription className="text-pretty">
                  Uno de largo plazo es el de más arriba: no aporta a otro.
                </FieldDescription>
              </Field>
            )}
          </div>
          {sinPadre && padres.length === 0 && (
            <p className="text-sm text-pretty text-amber-800 dark:text-amber-200">
              Un gran objetivo de corto plazo aporta a uno de mediano o largo plazo. Crea primero
              ese (o pídeselo a quien corresponda) y después este.
            </p>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <Selector
              id="objetivo-direccion"
              label="Dirección"
              placeholder="Elige la dirección"
              value={datos.direccion || SIN}
              onChange={(valor) => cambiar({ direccion: valor === SIN ? '' : valor })}
              opciones={[
                { value: SIN, label: 'Sin dirección (área independiente)' },
                ...opciones.direcciones.map((d) => ({ value: d, label: d })),
              ]}
            />
            <Selector
              id="objetivo-area"
              label="Área"
              placeholder="Elige el área"
              value={datos.area || SIN}
              onChange={(valor) => cambiar({ area: valor === SIN ? '' : valor })}
              opciones={[
                { value: SIN, label: 'Toda la dirección' },
                ...opciones.areas.map((a) => ({ value: String(a.id), label: a.nombre })),
              ]}
            />
          </div>
          {sinLugar && (
            <p className="text-sm text-red-700 dark:text-red-300">
              Elige la dirección o el área a la que pertenece.
            </p>
          )}
          <Buscador
            id="objetivo-lider"
            label="Líder"
            placeholder="Elige quién lo lidera"
            opciones={lideres}
            valor={[datos.lider]}
            onChange={([valor]) => valor && cambiar({ lider: valor })}
            descripcion="Lo edita su líder y quien está arriba de él en el organigrama, además de People y el CEO."
          />
          <Field>
            <FieldLabel htmlFor="objetivo-resultado">Resultado esperado</FieldLabel>
            <Textarea
              id="objetivo-resultado"
              rows={2}
              maxLength={2000}
              value={datos.resultadoEsperado}
              onChange={(e) => cambiar({ resultadoEsperado: e.target.value })}
              placeholder="Qué tiene que ser verdad cuando se cumpla"
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="objetivo-descripcion">Descripción</FieldLabel>
            <Textarea
              id="objetivo-descripcion"
              rows={3}
              maxLength={2000}
              value={datos.descripcion}
              onChange={(e) => cambiar({ descripcion: e.target.value })}
            />
          </Field>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onCerrar}>
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={guardar.isPending || !!nombreCorto || sinPadre || sinLugar}
            >
              {guardar.isPending && <Spinner data-icon="inline-start" />}
              {objetivo ? 'Guardar' : 'Crear en borrador'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Agregar o editar un hito: qué es, quién responde, para cuándo y de cuáles
 * depende. Con el gran objetivo publicado, la fecha ya no se edita aquí: se
 * reprograma con su motivo.
 */
export function FormularioHito({
  objetivo,
  hito,
  hitos,
  opciones,
  onCerrar,
}: {
  objetivo: GranObjetivo;
  /** Nulo para agregar uno nuevo. */
  hito: Hito | null;
  /** Todos los hitos que se ven, para elegir de cuáles depende. */
  hitos: Array<Hito & { objetivoNombre: string }>;
  opciones: OpcionesRoadmap;
  onCerrar: () => void;
}) {
  const [datos, setDatos] = useState({
    nombre: hito?.nombre ?? '',
    tipo: (hito?.tipo ?? 'hito') as TipoHito,
    dueno: hito ? String(hito.dueno) : '',
    fecha: hito?.fecha ?? '',
    descripcion: hito?.descripcion ?? '',
    dependeDe: (hito?.dependeDe ?? []).map(String),
  });
  const cambiar = (cambios: Partial<typeof datos>) =>
    setDatos((actual) => ({ ...actual, ...cambios }));
  const fechaEditable = !hito || objetivo.estado === 'borrador';
  const nombreCorto = faltan(datos.nombre, opciones.minimoNombre);
  const listo = !nombreCorto && !!datos.dueno && !!datos.fecha;

  const guardar = useRoadmapMutation(
    () => {
      const payload = {
        nombre: datos.nombre.trim(),
        tipo: datos.tipo,
        dueno: Number(datos.dueno),
        descripcion: datos.descripcion.trim(),
        dependeDe: datos.dependeDe.map(Number),
        ...(fechaEditable ? { fecha: datos.fecha } : {}),
      };
      return hito
        ? roadmapApi.editarHito(hito.id, payload)
        : roadmapApi.agregarHito(objetivo.id, payload);
    },
    hito ? 'Hito actualizado' : 'Hito agregado',
  );

  const enviar = (evento: FormEvent) => {
    evento.preventDefault();
    if (listo) guardar.mutate(undefined, { onSuccess: onCerrar });
  };

  const personas = opciones.personas.map((p) => ({
    value: String(p.id),
    label: p.nombre,
    detalle: [p.cargo, p.area].filter(Boolean).join(' · '),
  }));
  // De cuáles puede depender: de cualquiera que se vea, menos él y los que ya dependen de él.
  const previos = hitos
    .filter((h) => h.id !== hito?.id && !(hito?.dependientes ?? []).includes(h.id))
    .sort((a, b) => a.fecha.localeCompare(b.fecha))
    .map((h) => ({
      value: String(h.id),
      label: `${h.codigo} · ${h.nombre}`,
      detalle: `${fechaCorta(h.fecha)} · ${h.objetivoNombre}`,
    }));

  return (
    <Dialog open onOpenChange={(abierto) => !abierto && onCerrar()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{hito ? `Editar ${hito.codigo}` : 'Nuevo hito'}</DialogTitle>
          <DialogDescription className="text-pretty">
            {objetivo.nombre}. Un hito es un resultado verificable con dueño y fecha, no una tarea:
            las tareas siguen en Planner.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={enviar} className="flex flex-col gap-4" noValidate>
          <Field>
            <FieldLabel htmlFor="hito-nombre">Nombre</FieldLabel>
            <Input
              id="hito-nombre"
              value={datos.nombre}
              maxLength={200}
              onChange={(e) => cambiar({ nombre: e.target.value })}
              placeholder="Ej.: Piloto de objetivos y planes con cinco colaboradores"
              aria-invalid={datos.nombre.length > 0 && !!nombreCorto}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Selector
              id="hito-tipo"
              label="Tipo"
              placeholder="Elige el tipo"
              value={datos.tipo}
              onChange={(valor) => cambiar({ tipo: valor as TipoHito })}
              opciones={opciones.tipos}
            />
            {fechaEditable ? (
              <Field>
                <FieldLabel htmlFor="hito-fecha">Fecha compromiso</FieldLabel>
                <InputFecha
                  id="hito-fecha"
                  value={datos.fecha}
                  onChange={(valor) => cambiar({ fecha: valor })}
                  required
                />
              </Field>
            ) : (
              <Field>
                <FieldLabel>Fecha compromiso</FieldLabel>
                <p className="text-sm">{fechaCorta(datos.fecha)}</p>
                <FieldDescription>
                  Ya está publicado: para cambiarla, reprograma el hito con su motivo.
                </FieldDescription>
              </Field>
            )}
          </div>
          <Buscador
            id="hito-dueno"
            label="Dueño"
            placeholder="Elige quién responde por él"
            opciones={personas}
            valor={datos.dueno ? [datos.dueno] : []}
            onChange={([valor]) => cambiar({ dueno: valor ?? '' })}
            descripcion="Una sola persona: actualiza el estado, el avance y la evidencia."
          />
          <Buscador
            id="hito-depende"
            label="Depende de"
            placeholder="Ninguno: puede arrancar sin esperar a otro"
            vacio="No hay hitos con ese nombre."
            opciones={previos}
            valor={datos.dependeDe}
            onChange={(valor) => cambiar({ dependeDe: valor })}
            multiple
            descripcion="Si alguno de estos se corre hacia adelante, este se corre los mismos días."
          />
          <Field>
            <FieldLabel htmlFor="hito-descripcion">Descripción</FieldLabel>
            <Textarea
              id="hito-descripcion"
              rows={3}
              maxLength={2000}
              value={datos.descripcion}
              onChange={(e) => cambiar({ descripcion: e.target.value })}
              placeholder="Qué se entrega y cómo se sabe que está listo"
            />
          </Field>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onCerrar}>
              Cancelar
            </Button>
            <Button type="submit" disabled={guardar.isPending || !listo}>
              {guardar.isPending && <Spinner data-icon="inline-start" />}
              {hito ? 'Guardar' : 'Agregar'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
