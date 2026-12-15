import { useEffect, useState } from 'react';

/**
 * El ancho de un elemento en píxeles, al día cuando cambia (la ventana, el
 * menú que se recoge, el celular que se gira). Cero mientras no hay elemento.
 *
 * Recibe el nodo, no un ref: se pasa `ref={setNodo}` con un `useState`, así el
 * hook se entera también cuando el elemento aparece después.
 */
export function useAncho(elemento: HTMLElement | null): number {
  const [ancho, setAncho] = useState(0);

  useEffect(() => {
    if (!elemento) return;
    const medir = () => setAncho(Math.round(elemento.getBoundingClientRect().width));
    medir();
    const observador = new ResizeObserver(medir);
    observador.observe(elemento);
    return () => observador.disconnect();
  }, [elemento]);

  return ancho;
}
