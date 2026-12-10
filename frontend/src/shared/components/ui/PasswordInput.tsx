import { useId, useState, type ComponentProps, type KeyboardEvent } from 'react';
import { ArrowBigUpIcon, EyeIcon, EyeOffIcon } from 'lucide-react';
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from './input-group';

type PasswordInputProps = Omit<ComponentProps<typeof InputGroupInput>, 'type'>;

/**
 * Campo de contraseña con botón para mostrar/ocultar. Si Bloq Mayús está
 * prendido (la causa más común de «la clave no es»), lo dice dentro del mismo
 * campo, con el color de la marca y sin mover nada de lugar.
 */
export function PasswordInput({ id, onKeyDown, onKeyUp, onBlur, ...props }: PasswordInputProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const avisoId = `${inputId}-mayus`;
  const [visible, setVisible] = useState(false);
  const [mayus, setMayus] = useState(false);

  const revisarMayus = (event: KeyboardEvent<HTMLInputElement>) =>
    setMayus(event.getModifierState?.('CapsLock') ?? false);

  return (
    <InputGroup>
      <InputGroupInput
        id={inputId}
        type={visible ? 'text' : 'password'}
        aria-describedby={mayus ? avisoId : undefined}
        onKeyDown={(event) => {
          revisarMayus(event);
          onKeyDown?.(event);
        }}
        onKeyUp={(event) => {
          revisarMayus(event);
          onKeyUp?.(event);
        }}
        onBlur={(event) => {
          setMayus(false);
          onBlur?.(event);
        }}
        {...props}
      />
      <InputGroupAddon align="inline-end">
        {mayus && (
          <span
            id={avisoId}
            role="status"
            title="Bloq Mayús está activado"
            className="flex animate-in items-center gap-0.5 rounded-md bg-primary/15 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-primary uppercase duration-150 fade-in-0 zoom-in-95"
          >
            <ArrowBigUpIcon className="size-3" />
            Bloq Mayús
          </span>
        )}
        <InputGroupButton
          type="button"
          size="icon-xs"
          aria-label={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'}
          aria-pressed={visible}
          onClick={() => setVisible((v) => !v)}
        >
          {visible ? <EyeOffIcon /> : <EyeIcon />}
        </InputGroupButton>
      </InputGroupAddon>
    </InputGroup>
  );
}
