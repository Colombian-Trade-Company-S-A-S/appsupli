import { useState } from 'react';

/**
 * Ordenar una tabla tocando el encabezado de la columna.
 *
 * El primer toque deja los números y las fechas de mayor a menor (lo que se
 * busca casi siempre: el que más vendió, lo más reciente) y el texto de la A a
 * la Z; el segundo lo invierte y el tercero vuelve al orden de la tabla. Los
 * vacíos van siempre al final, para que una columna sin dato no tape a las que
 * sí lo tienen.
 *
 * `useOrden` ordena en el navegador las filas que ya llegaron; `useOrdenServidor`
 * arma el `ordering` de la API para las tablas paginadas, donde el orden tiene
 * que ser el de todas las páginas y no solo el de la visible.
 */
export type Direccion = 'asc' | 'desc';

export interface Orden<K extends string = string> {
  clave: K;
  direccion: Direccion;
}

export type ValorOrden = string | number | boolean | Date | null | undefined;

/** Lo que recibe el encabezado de la columna (`TableHeadOrden`). */
export interface PropsOrden {
  orden: Direccion | null;
  onOrdenar: () => void;
}

const COMPARADOR = new Intl.Collator('es', { numeric: true, sensitivity: 'base' });
const ES_FECHA = /^\d{4}-\d{2}/;

const vacio = (valor: ValorOrden) =>
  valor === null ||
  valor === undefined ||
  valor === '' ||
  (typeof valor === 'number' && Number.isNaN(valor));

function comparar(a: ValorOrden, b: ValorOrden): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (a instanceof Date && b instanceof Date) return a.getTime() - b.getTime();
  if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b);
  return COMPARADOR.compare(String(a), String(b));
}

/** Las filas ordenadas por un valor. El orden es estable: los empates quedan como venían. */
export function ordenarFilas<T>(
  filas: readonly T[],
  valor: (fila: T) => ValorOrden,
  direccion: Direccion,
): T[] {
  const signo = direccion === 'asc' ? 1 : -1;
  return filas
    .map((fila, indice) => ({ fila, valor: valor(fila), indice }))
    .sort((x, y) => {
      const vx = vacio(x.valor);
      const vy = vacio(y.valor);
      if (vx || vy) return vx === vy ? x.indice - y.indice : vx ? 1 : -1;
      return signo * comparar(x.valor, y.valor) || x.indice - y.indice;
    })
    .map((x) => x.fila);
}

/** Con qué dirección arranca una columna: texto de la A a la Z, lo demás de mayor a menor. */
function primeraDireccion(muestra: ValorOrden): Direccion {
  return typeof muestra === 'string' && !ES_FECHA.test(muestra) ? 'asc' : 'desc';
}

/** Primer toque: `primera`; segundo: al revés; tercero: sin orden. */
function siguiente<K extends string>(
  previo: Orden<K> | null,
  clave: K,
  primera: Direccion,
): Orden<K> | null {
  if (previo?.clave !== clave) return { clave, direccion: primera };
  if (previo.direccion === primera) return { clave, direccion: primera === 'asc' ? 'desc' : 'asc' };
  return null;
}

/**
 * Ordena en el navegador. `columnas` dice, para cada clave, qué valor de la
 * fila se compara (el número crudo, no el texto con formato).
 */
export function useOrden<T, K extends string>(
  filas: readonly T[] | undefined,
  columnas: Record<K, (fila: T) => ValorOrden>,
) {
  const [orden, setOrden] = useState<Orden<K> | null>(null);
  const lista = filas ?? [];
  const valor = orden ? columnas[orden.clave] : undefined;
  const ordenadas: readonly T[] =
    orden && valor ? ordenarFilas(lista, valor, orden.direccion) : lista;

  const cabecera = (clave: K): PropsOrden => ({
    orden: orden?.clave === clave ? orden.direccion : null,
    onOrdenar: () => {
      const muestra = lista.map(columnas[clave]).find((v) => !vacio(v));
      setOrden(siguiente(orden, clave, primeraDireccion(muestra)));
    },
  });

  return { ordenadas, orden, cabecera };
}

/** Una columna de una tabla paginada: el campo de la API y si es texto. */
export interface CampoOrden {
  campo: string;
  texto?: boolean;
}

/**
 * Ordena en la API (`ordering` de DRF: `campo` o `-campo`). `alCambiar` se
 * llama al cambiar el orden: ahí se vuelve a la primera página.
 */
export function useOrdenServidor<K extends string>(
  campos: Record<K, CampoOrden>,
  alCambiar?: () => void,
) {
  const [orden, setOrden] = useState<Orden<K> | null>(null);
  const ordering = orden
    ? `${orden.direccion === 'desc' ? '-' : ''}${campos[orden.clave].campo}`
    : undefined;

  const cabecera = (clave: K): PropsOrden => ({
    orden: orden?.clave === clave ? orden.direccion : null,
    onOrdenar: () => {
      setOrden(siguiente(orden, clave, campos[clave].texto ? 'asc' : 'desc'));
      alCambiar?.();
    },
  });

  return { ordering, orden, cabecera };
}
