import { UserError } from '../errors.ts';

/** Codes shared by the Kotlin and Rust sides. */
const MESSAGES: Readonly<Record<string, string>> = {
  scan_failed: 'No hemos podido leer los juegos de este dispositivo. Vuelve a intentarlo.',
  offline: 'No hay conexión con GitHub, de donde vienen las actualizaciones. Prueba cuando tengas red.',
  download_failed: 'GitHub no ha podido enviar la actualización. Prueba dentro de un rato.',
  hash_mismatch: 'El archivo no es el que publicamos, así que lo hemos borrado. Vuelve a descargarlo.',
  too_large: 'El archivo es más grande de lo que debería y no lo hemos descargado.',
  invalid_url: 'La actualización apunta a un sitio que no es el nuestro y no la hemos descargado.',
  invalid_hash: 'La actualización viene sin su comprobación de seguridad y no la hemos descargado.',
  bad_signature: 'La actualización no lleva nuestra firma y no la hemos descargado.',
  wrong_package: 'El archivo no es una versión más nueva de GameBox, así que lo hemos borrado.',
  storage_failed: 'No hay sitio para la actualización. Libera espacio y vuelve a intentarlo.',
  permission_needed: 'Permite que GameBox instale aplicaciones en la pantalla que se ha abierto y vuelve a pulsar Actualizar.',
  no_installer: 'Este dispositivo no permite instalar la actualización desde GameBox. Descárgala desde GitHub.',
  busy: 'Ya se está descargando. Espera a que termine.',
};

/** Capacitor rejects with an error that has a code, and Tauri with the code itself. */
export function nativeErrorCode(error: unknown): string {
  if (typeof error === 'string') return error;
  const code = error instanceof Error ? (Reflect.get(error, 'code') as unknown) : undefined;
  return typeof code === 'string' ? code : '';
}

export function toNativeError(error: unknown): unknown {
  const message = MESSAGES[nativeErrorCode(error)];
  return message ? new UserError(message) : error;
}
