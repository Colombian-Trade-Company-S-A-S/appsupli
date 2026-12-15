/** Formatos de fecha y número compartidos por todos los módulos. */

/**
 * Una fecha de la API como `Date`, sin correrla de día.
 *
 * `new Date('2026-11-27')` la lee como medianoche UTC, que en Colombia (UTC−5)
 * es el 26 a las 7 p. m.: una venta del 27 se mostraba como del 26. Las fechas
 * sin hora —`AAAA-MM-DD` o `AAAA-MM`— son un día del calendario, no un
 * instante, así que se arman con la fecha local. Las que traen hora (un
 * `DateTimeField`) sí son un instante y se convierten a la hora local.
 */
export const fechaLocal = (valor: string): Date => {
  const soloFecha = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(valor.trim());
  if (soloFecha) {
    const [, anio, mes, dia] = soloFecha;
    return new Date(Number(anio), Number(mes) - 1, Number(dia ?? 1));
  }
  return new Date(valor);
};

/**
 * Un `Date` como `AAAA-MM-DD`, con la fecha local. `toISOString()` está en UTC:
 * en Colombia, desde las 7 p. m. ya daría el día siguiente.
 */
export const fechaISO = (fecha: Date) =>
  [
    fecha.getFullYear(),
    String(fecha.getMonth() + 1).padStart(2, '0'),
    String(fecha.getDate()).padStart(2, '0'),
  ].join('-');

/** Hoy como `AAAA-MM-DD`, con la fecha local. */
export const hoyLocal = () => fechaISO(new Date());

export const formatoFecha = (valor?: string | null) =>
  valor
    ? fechaLocal(valor).toLocaleDateString('es-CO', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      })
    : '—';

export const formatoFechaHora = (valor?: string | null) =>
  valor
    ? fechaLocal(valor).toLocaleString('es-CO', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—';

/** `2026-05` → `may 2026`. Para los ejes de los gráficos por mes. */
export const formatoMes = (valor?: string | null) => {
  if (!valor) return '—';
  // `new Date('2026-05')` sería el 30 de abril en Colombia: se arma con la fecha local.
  return fechaLocal(valor).toLocaleDateString('es-CO', { month: 'short', year: 'numeric' });
};

/** Pesos colombianos, sin decimales: los precios del negocio son enteros. */
/** Pesos sin decimales. Un valor que falta (un precio sin dato) sale como «—». */
export const formatoMoneda = (valor: number | null | undefined) =>
  valor == null
    ? '—'
    : new Intl.NumberFormat('es-CO', {
        style: 'currency',
        currency: 'COP',
        maximumFractionDigits: 0,
      }).format(valor);

/** Versión corta para las cifras grandes de un tablero: `$4,2 M`. */
export const formatoMonedaCorta = (valor: number) => {
  if (Math.abs(valor) >= 1_000_000_000) return `$${(valor / 1_000_000_000).toFixed(1)} MM`;
  if (Math.abs(valor) >= 1_000_000) return `$${(valor / 1_000_000).toFixed(1)} M`;
  if (Math.abs(valor) >= 1_000) return `$${(valor / 1_000).toFixed(0)} K`;
  return formatoMoneda(valor);
};

export const formatoNumero = (valor: number) => new Intl.NumberFormat('es-CO').format(valor);

/** `2026-05-27T10:00` para un `<input type="datetime-local">`. */
export const paraInputFechaHora = (valor?: string | null) => {
  if (!valor) return '';
  const fecha = new Date(valor);
  const desfase = fecha.getTimezoneOffset() * 60000;
  return new Date(fecha.getTime() - desfase).toISOString().slice(0, 16);
};
