import type { ComponentProps } from 'react';
import { ArrowDownIcon, ArrowUpIcon, ChevronsUpDownIcon } from 'lucide-react';

import type { PropsOrden } from '@/shared/hooks/useOrden';
import { cn } from '@/shared/lib/utils';
import { TableHead } from './table';

/**
 * Encabezado de columna que ordena la tabla al tocarlo (ver `useOrden`).
 *
 * La flecha tenue dice que la columna se puede ordenar; la marcada, hacia
 * dónde está ordenada. En las columnas de cifras (`text-right`) la flecha va
 * a la izquierda, para que el título siga alineado con los números.
 */
export function TableHeadOrden({
  orden,
  onOrdenar,
  className,
  children,
  ...props
}: ComponentProps<typeof TableHead> & PropsOrden) {
  const derecha = className?.includes('text-right');
  const Icono =
    orden === 'desc' ? ArrowDownIcon : orden === 'asc' ? ArrowUpIcon : ChevronsUpDownIcon;
  return (
    <TableHead
      aria-sort={orden === 'asc' ? 'ascending' : orden === 'desc' ? 'descending' : undefined}
      className={className}
      {...props}
    >
      <button
        type="button"
        onClick={onOrdenar}
        className={cn(
          '-mx-1.5 inline-flex items-center gap-1 rounded-md px-1.5 py-1 font-medium transition-colors outline-none select-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50',
          derecha && 'flex-row-reverse',
          orden && 'text-primary',
        )}
      >
        {children}
        <Icono aria-hidden className={cn('size-3.5 shrink-0', !orden && 'opacity-35')} />
        <span className="sr-only">
          {orden === 'desc'
            ? ', orden descendente'
            : orden === 'asc'
              ? ', orden ascendente'
              : ', ordenar'}
        </span>
      </button>
    </TableHead>
  );
}
