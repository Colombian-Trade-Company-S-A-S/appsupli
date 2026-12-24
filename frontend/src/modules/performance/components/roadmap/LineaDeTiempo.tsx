import { useState, type DragEvent, type ReactNode } from 'react';
import { LockIcon, RotateCcwIcon } from 'lucide-react';
import { cn } from '@/shared/lib/utils';
import { estaAbierto, mesDe, mesesEntre, sumarMeses, type Hito } from '../../roadmap';
import { COLOR_SEMAFORO } from './PiezasRoadmap';

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

export interface FilaLinea {
  clave: string;
  /** Lo que va en la columna fija de la izquierda: nombre, insignias, avance. */
  cabeza: ReactNode;
  hitos: Hito[];
}

/** Del mes más temprano al más tardío de los hitos, y al menos un año desde el mes de hoy. */
export function rangoDeMeses(hitos: Hito[], hoy: string) {
  const actual = mesDe(hoy);
  const meses = hitos.map((h) => mesDe(h.fecha)).sort();
  const desde = meses[0] && meses[0] < actual ? meses[0] : actual;
  const ultimo = meses[meses.length - 1];
  const minimo = sumarMeses(actual, 11);
  return mesesEntre(desde, ultimo && ultimo > minimo ? ultimo : minimo);
}

function Ficha({
  hito,
  arrastrable,
  onAbrir,
}: {
  hito: Hito;
  arrastrable: boolean;
  onAbrir: (id: number) => void;
}) {
  const dia = Number(hito.fecha.slice(8, 10));
  const bloqueado = hito.bloqueadoPor.length > 0;
  return (
    <button
      type="button"
      draggable={arrastrable}
      onDragStart={(evento) => {
        evento.dataTransfer.setData('text/plain', String(hito.id));
        evento.dataTransfer.effectAllowed = 'move';
      }}
      onClick={() => onAbrir(hito.id)}
      title={`${hito.codigo} · ${hito.nombre} · ${hito.semaforoLabel} · ${hito.duenoNombre}`}
      className={cn(
        'flex w-full min-w-0 flex-col gap-0.5 rounded-md border border-l-4 bg-card px-1.5 py-1 text-left text-xs shadow-xs hover:bg-muted',
        COLOR_SEMAFORO[hito.semaforo].borde,
        arrastrable && 'cursor-grab active:cursor-grabbing',
        hito.estado === 'cancelado' && 'opacity-60',
      )}
    >
      <span className="flex items-center gap-1">
        <span className="font-semibold tabular-nums">{hito.codigo}</span>
        <span className="text-muted-foreground tabular-nums">· {dia}</span>
        {hito.reprogramaciones > 0 && (
          <RotateCcwIcon className="size-3 text-muted-foreground" aria-label="Reprogramado" />
        )}
        {bloqueado && <LockIcon className="size-3 text-red-600" aria-label="Bloqueado" />}
      </span>
      <span
        className={cn('line-clamp-2 text-pretty', hito.estado === 'cancelado' && 'line-through')}
      >
        {hito.nombre}
      </span>
    </button>
  );
}

/**
 * La línea de tiempo: una fila por gran objetivo (o por dirección y área) y
 * una columna por mes, con cada hito en su mes y el color del semáforo en el
 * borde. Sin flechas entre hitos, para que se lea de un vistazo: las
 * dependencias están en la ficha de cada uno.
 *
 * Quien edita arrastra un hito abierto a otro mes para reprogramarlo: se
 * abre el diálogo con el mismo día de ese mes, y ahí se ajusta y se pone el
 * motivo.
 */
export function LineaDeTiempo({
  filas,
  hoy,
  onAbrir,
  onSoltar,
}: {
  filas: FilaLinea[];
  hoy: string;
  onAbrir: (id: number) => void;
  /** Soltar un hito en un mes: lo reprograma. */
  onSoltar: (hito: number, mes: string) => void;
}) {
  const meses = rangoDeMeses(
    filas.flatMap((f) => f.hitos),
    hoy,
  );
  const actual = mesDe(hoy);
  const [encima, setEncima] = useState<string | null>(null);
  const columnas = `minmax(13rem, 16rem) repeat(${meses.length}, minmax(8.5rem, 1fr))`;

  // Los años, cada uno sobre sus meses.
  const anios: Array<{ anio: string; meses: number }> = [];
  for (const mes of meses) {
    const anio = mes.slice(0, 4);
    const ultimo = anios[anios.length - 1];
    if (ultimo?.anio === anio) ultimo.meses += 1;
    else anios.push({ anio, meses: 1 });
  }

  const soltar = (evento: DragEvent, mes: string) => {
    evento.preventDefault();
    setEncima(null);
    const id = Number(evento.dataTransfer.getData('text/plain'));
    if (id) onSoltar(id, mes);
  };

  return (
    <div
      className="overflow-x-auto rounded-lg border"
      role="region"
      aria-label="Línea de tiempo del roadmap"
      tabIndex={0}
    >
      <div className="grid min-w-max text-sm" style={{ gridTemplateColumns: columnas }}>
        <div className="sticky left-0 z-20 row-span-2 border-r border-b bg-card px-3 py-2 text-xs font-medium text-muted-foreground">
          Gran objetivo
        </div>
        {anios.map(({ anio, meses: cuantos }) => (
          <div
            key={anio}
            className="border-b border-l bg-muted/50 px-2 py-1 text-xs font-semibold"
            style={{ gridColumn: `span ${cuantos}` }}
          >
            {anio}
          </div>
        ))}
        {meses.map((mes) => (
          <div
            key={mes}
            className={cn(
              'border-b border-l px-2 py-1 text-xs text-muted-foreground',
              mes === actual && 'bg-primary/10 font-semibold text-foreground',
            )}
          >
            {MESES[Number(mes.slice(5, 7)) - 1]}
            {mes === actual && ' · hoy'}
          </div>
        ))}

        {filas.map((fila) => (
          <div key={fila.clave} className="contents">
            <div className="sticky left-0 z-10 border-r border-b bg-card px-3 py-3">
              {fila.cabeza}
            </div>
            {meses.map((mes) => {
              const delMes = fila.hitos
                .filter((h) => mesDe(h.fecha) === mes)
                .sort((a, b) => a.fecha.localeCompare(b.fecha));
              const clave = `${fila.clave}-${mes}`;
              return (
                <div
                  key={mes}
                  onDragOver={(evento) => {
                    evento.preventDefault();
                    if (encima !== clave) setEncima(clave);
                  }}
                  onDragLeave={() =>
                    setEncima((actualEncima) => (actualEncima === clave ? null : actualEncima))
                  }
                  onDrop={(evento) => soltar(evento, mes)}
                  className={cn(
                    'flex min-h-20 flex-col gap-1.5 border-b border-l p-1.5',
                    mes === actual && 'bg-primary/5',
                    encima === clave && 'bg-primary/15 ring-2 ring-primary ring-inset',
                  )}
                >
                  {delMes.map((hito) => (
                    <Ficha
                      key={hito.id}
                      hito={hito}
                      arrastrable={hito.puedeEditar && estaAbierto(hito)}
                      onAbrir={onAbrir}
                    />
                  ))}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
