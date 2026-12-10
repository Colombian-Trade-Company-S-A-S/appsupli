import { useRef, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertCircleIcon, ArrowRightIcon, MailIcon } from 'lucide-react';
import {
  irAMicrosoft,
  leerUltimaCuenta,
  olvidarUltimaCuenta,
  useAuth,
  type UltimaCuenta,
} from '@/core/auth';
import { authApi } from '@/core/auth/auth.api';
import { useTarda } from '@/shared/hooks';
import {
  Alert,
  AlertDescription,
  Avatar,
  AvatarFallback,
  AvatarImage,
  Button,
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  PasswordInput,
  Separator,
  Spinner,
} from '@/shared/components/ui';

export default function LoginPage() {
  const { login, error, isSubmitting } = useAuth();
  const [cuenta, setCuenta] = useState<UltimaCuenta | null>(leerUltimaCuenta);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [touched, setTouched] = useState(false);
  const [olvido, setOlvido] = useState(false);
  const [respaldo, setRespaldo] = useState(false);
  const [yendo, setYendo] = useState(false);
  const [errorMicrosoft, setErrorMicrosoft] = useState<string | null>(null);
  const formulario = useRef<HTMLFormElement>(null);

  // Además de decir si se entra con contraseña, esta consulta despierta el
  // backend de Render: cuando la persona vuelva de Microsoft ya estará arriba.
  const { data: ingreso, isError: sinConfig } = useQuery({
    queryKey: ['auth', 'ingreso'],
    queryFn: authApi.ingreso,
    staleTime: Infinity,
  });
  // El botón de Microsoft no depende del backend: siempre está. Si no se pudo
  // saber cómo se entra, también se deja la contraseña: mejor que nada.
  const conContrasena = sinConfig || !ingreso || ingreso.contrasena || respaldo;
  const despertando = useTarda(isSubmitting);

  const entrarConMicrosoft = async (correo?: string) => {
    setYendo(true);
    setErrorMicrosoft(null);
    try {
      await irAMicrosoft(correo);
    } catch (e) {
      setYendo(false);
      setErrorMicrosoft(e instanceof Error ? e.message : 'No se pudo abrir Microsoft.');
    }
  };

  // «Continuar como…»: con Microsoft va directo; con contraseña deja el
  // correo puesto y el cursor en la clave.
  const continuar = (ultima: UltimaCuenta) => {
    if (ultima.metodo === 'microsoft') {
      void entrarConMicrosoft(ultima.email);
      return;
    }
    setEmail(ultima.email);
    setRespaldo(true);
    setCuenta(null);
    window.setTimeout(() => document.getElementById('password')?.focus(), 0);
  };

  const noSoyYo = () => {
    olvidarUltimaCuenta();
    setCuenta(null);
  };

  /** Vuelve a correr la sacudida aunque ya se hubiera visto. */
  const sacudir = () => {
    const el = formulario.current;
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    el.classList.remove('animate-sacudida');
    void el.offsetWidth;
    el.classList.add('animate-sacudida');
  };

  const emailError = touched && !email ? 'El correo es obligatorio' : undefined;
  const passwordError = touched && !password ? 'La contraseña es obligatoria' : undefined;

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setTouched(true);
    if (!email || !password) {
      sacudir();
      return;
    }
    try {
      await login({ email, password });
    } catch {
      // El mensaje ya quedó en el store.
      sacudir();
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1.5">
        <h1 className="text-3xl font-semibold tracking-tight">
          {cuenta ? `Hola de nuevo, ${cuenta.firstName}` : 'Bienvenido a appsupli'}
        </h1>
        <p className="text-sm text-muted-foreground">
          {cuenta
            ? 'Retoma donde quedaste con un clic.'
            : 'Entra con tu cuenta corporativa @supli.tech.'}
        </p>
      </div>

      <div className="flex flex-col gap-2">
        {cuenta ? (
          <ContinuarComo
            cuenta={cuenta}
            yendo={yendo}
            onContinuar={() => continuar(cuenta)}
            onNoSoyYo={noSoyYo}
          />
        ) : (
          <Button size="lg" onClick={() => void entrarConMicrosoft()} disabled={yendo}>
            {yendo ? <Spinner data-icon="inline-start" /> : <LogoMicrosoft />}
            Ingresar con Microsoft
          </Button>
        )}
        {errorMicrosoft && (
          <Alert variant="destructive">
            <AlertCircleIcon />
            <AlertDescription>{errorMicrosoft}</AlertDescription>
          </Alert>
        )}
        {/* Solo cuando el backend ya dijo que la contraseña está apagada. */}
        {!cuenta && ingreso && !ingreso.contrasena && !respaldo && (
          <button
            type="button"
            onClick={() => setRespaldo(true)}
            className="self-center text-xs text-muted-foreground transition-colors hover:text-foreground"
          >
            Ingreso de respaldo del administrador
          </button>
        )}
      </div>

      {conContrasena && !cuenta && (
        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          <Separator className="flex-1" />o con contraseña
          <Separator className="flex-1" />
        </div>
      )}

      {conContrasena && !cuenta && (
        <form ref={formulario} onSubmit={onSubmit} noValidate>
          <FieldGroup>
            <Field data-invalid={!!emailError || undefined}>
              <FieldLabel htmlFor="email">Correo corporativo</FieldLabel>
              <InputGroup>
                <InputGroupAddon>
                  <MailIcon />
                </InputGroupAddon>
                <InputGroupInput
                  id="email"
                  type="email"
                  autoComplete="email"
                  placeholder="nombre@empresa.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  aria-invalid={!!emailError || undefined}
                />
              </InputGroup>
              {emailError && <FieldError>{emailError}</FieldError>}
            </Field>

            <Field data-invalid={!!passwordError || undefined}>
              <FieldLabel htmlFor="password">Contraseña</FieldLabel>
              <PasswordInput
                id="password"
                autoComplete="current-password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-invalid={!!passwordError || undefined}
              />
              {passwordError && <FieldError>{passwordError}</FieldError>}
            </Field>

            {error && (
              <Alert variant="destructive">
                <AlertCircleIcon />
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}

            <Field>
              <Button type="submit" size="lg" disabled={isSubmitting}>
                {isSubmitting && <Spinner data-icon="inline-start" />}
                {isSubmitting ? 'Iniciando sesión…' : 'Iniciar sesión'}
              </Button>
              {despertando && (
                <p className="text-center text-xs text-muted-foreground text-pretty">
                  El servidor se está despertando; puede tardar hasta un minuto.
                </p>
              )}
              <button
                type="button"
                onClick={() => setOlvido((v) => !v)}
                className="self-center text-sm text-muted-foreground transition-colors hover:text-foreground"
              >
                ¿Olvidaste tu contraseña?
              </button>
              {olvido && (
                <p className="text-center text-sm text-muted-foreground">
                  Solicita el restablecimiento de tu contraseña con el administrador de appsupli.
                </p>
              )}
            </Field>
          </FieldGroup>
        </form>
      )}
    </div>
  );
}

/**
 * La tarjeta de quien entró la última vez en este navegador. La foto lleva
 * el mismo nombre de transición que la del saludo del inicio: al entrar,
 * viaja de aquí para allá.
 */
function ContinuarComo({
  cuenta,
  yendo,
  onContinuar,
  onNoSoyYo,
}: {
  cuenta: UltimaCuenta;
  yendo: boolean;
  onContinuar: () => void;
  onNoSoyYo: () => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        onClick={onContinuar}
        disabled={yendo}
        className="group flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.04] p-3 text-left ring-primary/40 transition-[background-color,border-color,box-shadow] outline-none hover:border-primary/40 hover:bg-primary/10 hover:shadow-[0_0_0_4px_color-mix(in_oklch,var(--primary)_12%,transparent)] focus-visible:ring-2 disabled:opacity-70"
      >
        <span className="rounded-full bg-linear-to-br from-[#a66bff] via-[#5932d7] to-[#3b6dff] p-0.5">
          <Avatar
            className="size-11 ring-2 ring-background"
            style={{ viewTransitionName: 'avatar-usuario' }}
          >
            <AvatarImage src={cuenta.foto} alt="" />
            <AvatarFallback>{cuenta.fullName.charAt(0).toUpperCase()}</AvatarFallback>
          </Avatar>
        </span>
        <span className="grid min-w-0 flex-1 leading-tight">
          <span className="truncate font-medium">Continuar como {cuenta.firstName}</span>
          <span className="truncate text-xs text-muted-foreground">{cuenta.email}</span>
        </span>
        {yendo ? (
          <Spinner />
        ) : cuenta.metodo === 'microsoft' ? (
          <span className="flex items-center gap-1.5">
            <LogoMicrosoft />
            <ArrowRightIcon className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground motion-reduce:transition-none" />
          </span>
        ) : (
          <ArrowRightIcon className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground motion-reduce:transition-none" />
        )}
      </button>
      <button
        type="button"
        onClick={onNoSoyYo}
        className="self-center text-xs text-muted-foreground transition-colors hover:text-foreground"
      >
        ¿No eres {cuenta.firstName}? Usar otra cuenta
      </button>
    </div>
  );
}

/** El logo de Microsoft, como lo pide su guía de marca para el botón de ingreso. */
function LogoMicrosoft() {
  return (
    <svg data-icon="inline-start" viewBox="0 0 21 21" aria-hidden="true" className="size-4">
      <rect x="1" y="1" width="9" height="9" fill="#f25022" />
      <rect x="11" y="1" width="9" height="9" fill="#7fba00" />
      <rect x="1" y="11" width="9" height="9" fill="#00a4ef" />
      <rect x="11" y="11" width="9" height="9" fill="#ffb900" />
    </svg>
  );
}
