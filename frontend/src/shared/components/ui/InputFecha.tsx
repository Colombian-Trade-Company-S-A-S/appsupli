import { useRef, useState, type ReactNode, type Ref } from 'react';
import { format } from 'date-fns';
import type { Matcher } from 'react-day-picker';
import { es } from 'react-day-picker/locale';
import { CalendarIcon, ChevronLeftIcon, ChevronRightIcon, ClockIcon } from 'lucide-react';

import { fechaISO, fechaLocal, hoyLocal } from '@/shared/lib/formato';
import { cn } from '@/shared/lib/utils';
import { Button } from './button';
import { Calendar } from './calendar';
import { InputGroup, InputGroupAddon, InputGroupInput } from './input-group';
import { Popover, PopoverContent, PopoverTrigger } from './popover';
import { Separator } from './separator';

/**
 * Campos de fecha, de mes y de fecha con hora con el calendario de la app, en
 * lugar del que trae el navegador (cada uno distinto y ninguno con nuestros
 * colores).
 *
 * Reciben y devuelven el mismo texto que el `<input>` nativo —`AAAA-MM-DD`,
 * `AAAA-MM` y `AAAA-MM-DDTHH:mm`, o vacío—, así que cambian uno por otro sin
 * tocar el formulario ni la API.
 */
interface PropsCampo {
  /** Va al botón: así el `FieldLabel` con `htmlFor` lo abre al tocarlo. */
  id?: string;
  value: string;
  /** Recibe el valor nuevo, o vacío si se borró. */
  onChange: (valor: string) => void;
  /** Límites, en el mismo formato del valor. */
  min?: string;
  max?: string;
  placeholder?: string;
  disabled?: boolean;
  /** Obligatorio: no se puede borrar y el formulario no se envía vacío. */
  required?: boolean;
  /** Va en la caja que envuelve el campo: sirve para el ancho. */
  className?: string;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
}

const MESES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

/**
 * Un botón no puede ser `required`: este `<input>` invisible lo es por él, así
 * el navegador frena el envío con el campo vacío y muestra su aviso, igual que
 * con el control nativo. Si el aviso lo enfoca, el foco pasa al botón.
 */
function Requerido({ value, alEnfocar }: { value: string; alEnfocar: () => void }) {
  return (
    <input
      tabIndex={-1}
      aria-hidden
      required
      value={value}
      onChange={() => {}}
      onFocus={alEnfocar}
      className="pointer-events-none absolute inset-0 size-full opacity-0"
    />
  );
}

/** El botón que abre el calendario: se ve como los demás campos del formulario. */
function Disparador({
  id,
  disabled,
  vacio,
  icono,
  texto,
  aria,
  ref,
}: {
  id?: string;
  disabled?: boolean;
  vacio: boolean;
  icono: ReactNode;
  texto: string;
  aria: Pick<PropsCampo, 'aria-invalid' | 'aria-describedby'>;
  ref: Ref<HTMLButtonElement>;
}) {
  return (
    <PopoverTrigger
      ref={ref}
      render={
        <Button
          id={id}
          variant="outline"
          disabled={disabled}
          data-vacio={vacio || undefined}
          className="w-full justify-start font-normal data-vacio:text-muted-foreground"
          {...aria}
        />
      }
    >
      {icono}
      <span className="truncate">{texto}</span>
    </PopoverTrigger>
  );
}

/** El pie del calendario: el atajo a hoy y, si se puede, borrar. */
function Pie({
  atajo,
  atajoDeshabilitado,
  alAtajo,
  alBorrar,
}: {
  atajo: string;
  atajoDeshabilitado: boolean;
  alAtajo: () => void;
  alBorrar?: () => void;
}) {
  return (
    <>
      <Separator />
      <div className="flex items-center justify-between gap-2 p-2">
        <Button variant="ghost" size="sm" disabled={atajoDeshabilitado} onClick={alAtajo}>
          {atajo}
        </Button>
        {alBorrar && (
          <Button variant="ghost" size="sm" onClick={alBorrar}>
            Borrar
          </Button>
        )}
      </div>
    </>
  );
}

const menor = (a: Date, b?: Date) => (b && b < a ? b : a);
/** Si `valor` cae fuera de los límites, el límite por donde se sale. */
const limiteCercano = (valor: string, min?: string, max?: string) =>
  min && valor < min ? min : max && valor > max ? max : undefined;
const mayor = (a: Date, b?: Date) => (b && b > a ? b : a);

/** Una fecha (`AAAA-MM-DD`) con el calendario de la app. */
export function InputFecha({
  id,
  value,
  onChange,
  min,
  max,
  placeholder = 'Elige una fecha',
  disabled,
  required,
  className,
  ...aria
}: PropsCampo) {
  const [abierto, setAbierto] = useState(false);
  const boton = useRef<HTMLButtonElement>(null);
  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(value) ? fechaLocal(value) : undefined;
  const hoy = hoyLocal();
  const hoyHacia = limiteCercano(hoy, min, max);
  const anio = new Date().getFullYear();
  // Los años del desplegable: de diez atrás a cinco adelante, estirados hasta
  // los límites y hasta la fecha elegida si caen fuera.
  const inicio = menor(min ? fechaLocal(min) : new Date(anio - 10, 0), fecha);
  const fin = mayor(max ? fechaLocal(max) : new Date(anio + 5, 11, 31), fecha);
  const deshabilitados: Matcher[] = [];
  if (min) deshabilitados.push({ before: fechaLocal(min) });
  if (max) deshabilitados.push({ after: fechaLocal(max) });

  const elegir = (valor: string) => {
    onChange(valor);
    setAbierto(false);
  };

  return (
    <div className={cn('relative min-w-0', className)}>
      {required && <Requerido value={value} alEnfocar={() => boton.current?.focus()} />}
      <Popover open={abierto} onOpenChange={setAbierto}>
        <Disparador
          ref={boton}
          id={id}
          disabled={disabled}
          vacio={!fecha}
          icono={<CalendarIcon data-icon="inline-start" />}
          texto={fecha ? format(fecha, 'd MMM yyyy', { locale: es }) : placeholder}
          aria={aria}
        />
        {/* El foco va al día elegido (o a hoy), no a la flecha: así se
            recorre el mes con las flechas del teclado. */}
        <PopoverContent align="start" className="w-auto overflow-y-auto" initialFocus={false}>
          <Calendar
            autoFocus
            mode="single"
            required
            locale={es}
            captionLayout="dropdown"
            selected={fecha}
            defaultMonth={fecha ?? (hoyHacia ? fechaLocal(hoyHacia) : undefined)}
            startMonth={inicio}
            endMonth={fin}
            disabled={deshabilitados}
            onSelect={(dia) => elegir(fechaISO(dia))}
            className="[--cell-size:--spacing(8)]"
          />
          <Pie
            atajo="Hoy"
            atajoDeshabilitado={Boolean(hoyHacia)}
            alAtajo={() => elegir(hoy)}
            alBorrar={!required && value ? () => elegir('') : undefined}
          />
        </PopoverContent>
      </Popover>
    </div>
  );
}

/** `'2026-03'` → `'marzo 2026'`. */
const nombreMes = (valor: string) => `${MESES[Number(valor.slice(5, 7)) - 1]} ${valor.slice(0, 4)}`;

/** Un mes (`AAAA-MM`): el año con flechas y los doce meses en una cuadrícula. */
export function InputMes({
  id,
  value,
  onChange,
  min,
  max,
  placeholder = 'Elige un mes',
  disabled,
  required,
  className,
  ...aria
}: PropsCampo) {
  const elegido = /^\d{4}-(0[1-9]|1[0-2])$/.test(value) ? value : '';
  const actual = hoyLocal().slice(0, 7);
  const actualHacia = limiteCercano(actual, min, max);
  // Sin mes elegido, abre en el año en curso o, si cae fuera, en el del límite.
  const anioInicial = Number((elegido || actualHacia || actual).slice(0, 4));
  const [abierto, setAbierto] = useState(false);
  const [anio, setAnio] = useState(anioInicial);
  const boton = useRef<HTMLButtonElement>(null);

  const elegir = (valor: string) => {
    onChange(valor);
    setAbierto(false);
  };

  return (
    <div className={cn('relative min-w-0', className)}>
      {required && <Requerido value={elegido} alEnfocar={() => boton.current?.focus()} />}
      <Popover
        open={abierto}
        onOpenChange={(abrir) => {
          // Cada vez que abre, muestra el año del mes elegido.
          if (abrir) setAnio(anioInicial);
          setAbierto(abrir);
        }}
      >
        <Disparador
          ref={boton}
          id={id}
          disabled={disabled}
          vacio={!elegido}
          icono={<CalendarIcon data-icon="inline-start" />}
          texto={elegido ? nombreMes(elegido) : placeholder}
          aria={aria}
        />
        <PopoverContent align="start" className="w-64 overflow-y-auto" initialFocus={false}>
          <div className="flex flex-col gap-2 p-2">
            <div className="flex items-center justify-between">
              <Button
                variant="ghost"
                size="icon"
                aria-label="Año anterior"
                disabled={Boolean(min && anio <= Number(min.slice(0, 4)))}
                onClick={() => setAnio(anio - 1)}
              >
                <ChevronLeftIcon />
              </Button>
              <span className="text-sm font-medium tabular-nums" aria-live="polite">
                {anio}
              </span>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Año siguiente"
                disabled={Boolean(max && anio >= Number(max.slice(0, 4)))}
                onClick={() => setAnio(anio + 1)}
              >
                <ChevronRightIcon />
              </Button>
            </div>
            <div className="grid grid-cols-3 gap-1">
              {MESES.map((nombre, i) => {
                const valor = `${anio}-${String(i + 1).padStart(2, '0')}`;
                const esElegido = valor === elegido;
                return (
                  <Button
                    key={nombre}
                    variant={esElegido ? 'default' : 'ghost'}
                    // El foco arranca en el mes elegido, o en el actual si no hay.
                    autoFocus={elegido ? esElegido : valor === actual}
                    aria-pressed={esElegido}
                    aria-current={valor === actual ? 'date' : undefined}
                    aria-label={`${nombre} de ${anio}`}
                    disabled={Boolean((min && valor < min) || (max && valor > max))}
                    onClick={() => elegir(valor)}
                    className={cn(
                      'h-9 font-normal',
                      // El mes en curso se marca como «hoy» en el calendario de días.
                      valor === actual && !esElegido && 'bg-muted',
                    )}
                  >
                    {nombre.slice(0, 3)}
                  </Button>
                );
              })}
            </div>
          </div>
          <Pie
            atajo="Este mes"
            atajoDeshabilitado={Boolean(actualHacia)}
            alAtajo={() => elegir(actual)}
            alBorrar={!required && elegido ? () => elegir('') : undefined}
          />
        </PopoverContent>
      </Popover>
    </div>
  );
}

/**
 * Fecha y hora (`AAAA-MM-DDTHH:mm`): el día con el calendario y la hora en su
 * propio campo, que se escribe con el teclado.
 */
export function InputFechaHora({
  value,
  onChange,
  min,
  max,
  disabled,
  required,
  className,
  ...resto
}: Omit<PropsCampo, 'placeholder'>) {
  const [fecha = '', hora = ''] = value ? value.split('T') : [];
  const horaCorta = hora.slice(0, 5);

  return (
    <div className={cn('flex min-w-0 gap-2', className)}>
      <InputFecha
        {...resto}
        value={fecha}
        min={min?.slice(0, 10)}
        max={max?.slice(0, 10)}
        disabled={disabled}
        required={required}
        className="flex-1"
        onChange={(dia) => onChange(dia ? `${dia}T${horaCorta || '00:00'}` : '')}
      />
      <InputGroup className="w-36 shrink-0">
        <InputGroupAddon>
          <ClockIcon />
        </InputGroupAddon>
        <InputGroupInput
          type="time"
          aria-label="Hora"
          value={horaCorta}
          disabled={disabled}
          required={required}
          onChange={(e) => onChange(`${fecha || hoyLocal()}T${e.target.value || '00:00'}`)}
          className="[&::-webkit-calendar-picker-indicator]:hidden"
        />
      </InputGroup>
    </div>
  );
}
