import { useEffect, useState } from 'react';
import { useIsFetching, useIsMutating } from '@tanstack/react-query';

/** Lo que dura menos que esto no alcanza a mostrar la barra: así no parpadea. */
const ESPERA_MS = 150;
/** Lo que tarda en llenarse y desvanecerse al terminar. */
const SALIDA_MS = 350;

type Fase = 'quieta' | 'cargando' | 'terminando';

/**
 * Una línea de un pixel arriba de todo, con el degradado de la marca, mientras
 * la pantalla trae datos o guarda algo. Como en GitHub o YouTube.
 *
 * Solo cuenta lo que la persona está esperando: lo que se pide por primera vez
 * y lo que se guarda. Los refrescos en segundo plano (al volver a la pestaña,
 * el de «Tu día» cada cinco minutos) ya tienen datos a la vista y no la
 * encienden. Vive sola en su componente: cuando cambia, solo se pinta ella.
 */
export function BarraCarga() {
  const trayendo = useIsFetching({ predicate: (consulta) => consulta.state.data === undefined });
  const guardando = useIsMutating();
  const ocupada = trayendo + guardando > 0;
  const [fase, setFase] = useState<Fase>('quieta');

  useEffect(() => {
    if (ocupada) {
      const temporizador = window.setTimeout(() => setFase('cargando'), ESPERA_MS);
      return () => window.clearTimeout(temporizador);
    }
    // Terminó: si se alcanzó a ver, se llena y se va.
    setFase((actual) => (actual === 'cargando' ? 'terminando' : 'quieta'));
    const temporizador = window.setTimeout(() => setFase('quieta'), SALIDA_MS);
    return () => window.clearTimeout(temporizador);
  }, [ocupada]);

  if (fase === 'quieta') return null;

  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-x-0 top-0 z-[60] h-0.5 overflow-hidden"
    >
      <div
        className="h-full origin-left bg-linear-to-r from-[#a66bff] via-[#5932d7] to-[#83e6ff] shadow-[0_0_10px_#83e6ff]"
        style={
          fase === 'cargando'
            ? { animation: 'barra-avanza 8s cubic-bezier(0.1, 0.7, 0.2, 1) forwards' }
            : {
                transform: 'scaleX(1)',
                opacity: 0,
                transition: `transform ${SALIDA_MS / 2}ms ease-out, opacity ${SALIDA_MS}ms ease-in ${SALIDA_MS / 3}ms`,
              }
        }
      />
    </div>
  );
}
