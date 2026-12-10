/** Una app/módulo de la plataforma a la que el usuario tiene acceso. */
export interface Application {
  id: number;
  code: string;
  name: string;
  description: string;
  basePath: string;
  /** Nombre del ícono en lucide-react. */
  icon: string;
  order: number;
  /** Si viene, esta app es un sub-módulo y cuelga de esa otra. */
  parent: number | null;
  /** Sub-módulos a los que la persona tiene acceso. */
  children: Application[];
}

import type { Accent, Radius, Theme } from '@/shared/hooks';

/** El jefe directo, para «Tu lugar en el equipo» del perfil. */
export interface Jefe {
  id: number;
  fullName: string;
  firstName: string;
  position: string;
  /** La foto de perfil, relativa a la raíz de la API; null si no tiene. */
  foto: string | null;
}

export interface User {
  id: number;
  email: string;
  username: string;
  firstName: string;
  lastName: string;
  fullName: string;
  area: string;
  position: string;
  kind: 'admin' | 'lider' | 'colaborador';
  phone: string;
  /** Organigrama extendido: lo diligencia People, puede venir vacío. */
  direccion: string;
  organizacion: string;
  regional: string;
  puntoVenta: string;
  /** Jefe directo, vacío si no tiene. */
  managerName: string;
  /** El jefe directo con su foto y su cargo; `null` si no tiene. */
  manager: Jefe | null;
  /** Cuándo inició la sesión actual. */
  lastLoginAt: string | null;
  /** La última vez que sus datos llegaron de Odoo. */
  sincronizadoOdooAt: string | null;
  /** Personas activas a su cargo. */
  teamCount: number;
  avatarUrl: string;
  /** La foto de perfil, relativa a la raíz de la API; null si no tiene. */
  foto: string | null;
  isActive: boolean;
  /** Apariencia guardada en la cuenta: sigue a la persona entre equipos. */
  theme: Theme;
  accent: Accent;
  radius: Radius;
  /** Ya instaló la app en algún dispositivo: no se le vuelve a ofrecer. */
  appInstalada: boolean;
  /**
   * Aviso que le toca al entrar: `ofrecer` (sin instalar: ¿la instalas?),
   * `recordar` (instalada: cómo reinstalarla) o `null` (nada).
   */
  avisoApp: 'ofrecer' | 'recordar' | null;
  /** Entra con contraseña (y puede cambiarla). Con Microsoft, solo las cuentas de respaldo. */
  usaContrasena: boolean;
  /** Admin de la plataforma: entra a todo. */
  isAdmin: boolean;
  roles: string[];
  applications: Application[];
  /** Permisos efectivos, formato `app:recurso:accion`. */
  permissions: string[];
}

export interface LoginCredentials {
  email: string;
  password: string;
}

/** Cómo se entra a appsupli. Lo decide el backend. */
export interface ConfigIngreso {
  microsoft: { tenantId: string; clientId: string } | null;
  /** `false`: la contraseña solo queda para la cuenta de respaldo. */
  contrasena: boolean;
}

export interface LoginResponse {
  accessToken: string;
  refreshToken: string;
  user: User;
}

export interface ChangePasswordPayload {
  currentPassword: string;
  newPassword: string;
}

export interface PreferencesPayload {
  theme?: Theme;
  accent?: Accent;
  radius?: Radius;
}

/** Una persona del equipo a cargo, para el perfil de su jefe. */
export interface MiembroEquipo {
  id: number;
  email: string | null;
  firstName: string;
  lastName: string;
  fullName: string;
  position: string;
  phone: string;
  areaName: string;
  /** La foto de perfil, relativa a la raíz de la API; null si no tiene. */
  foto: string | null;
  destacado: boolean;
}

/** Lo que responde el backend al cambiar la foto. */
export interface ResultadoFoto {
  user: User;
  /** Si quedó también en Odoo, si la cuenta no está enlazada o si Odoo falló. */
  odoo: 'actualizada' | 'sin_vinculo' | 'error';
  message: string;
}
