/**
 * La última cuenta que entró en este navegador, para el «Continuar como…»
 * del login. Solo lo necesario para saludar: nombre, correo, foto y cómo
 * entró. Cerrar sesión no la borra (es justo para volver a entrar); «No soy
 * yo» sí.
 */
import { urlFotoDe } from './foto';
import type { User } from './types';

const CLAVE = 'supli.ultimaCuenta';

export interface UltimaCuenta {
  firstName: string;
  fullName: string;
  email: string;
  /** La dirección completa de la foto, o `undefined` si no tiene. */
  foto?: string;
  metodo: 'microsoft' | 'contrasena';
}

export function guardarUltimaCuenta(user: User, metodo: UltimaCuenta['metodo']) {
  const cuenta: UltimaCuenta = {
    firstName: user.firstName || user.fullName.split(' ')[0],
    fullName: user.fullName,
    email: user.email,
    foto: urlFotoDe(user),
    metodo,
  };
  try {
    localStorage.setItem(CLAVE, JSON.stringify(cuenta));
  } catch {
    // Sin almacenamiento (modo privado estricto): solo no habrá atajo.
  }
}

export function leerUltimaCuenta(): UltimaCuenta | null {
  try {
    const cuenta = JSON.parse(localStorage.getItem(CLAVE) ?? 'null') as UltimaCuenta | null;
    return cuenta?.email ? cuenta : null;
  } catch {
    return null;
  }
}

export function olvidarUltimaCuenta() {
  try {
    localStorage.removeItem(CLAVE);
  } catch {
    // Nada que borrar.
  }
}
