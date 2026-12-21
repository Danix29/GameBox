/** An error whose message is already written for the person using the app. */
export class UserError extends Error {
  override name = 'UserError';
}

const NETWORK_MESSAGE = 'No hay conexión con el servidor. Comprueba tu red y vuelve a intentarlo.';
const FALLBACK_MESSAGE = 'Algo ha fallado. Vuelve a intentarlo en un momento.';

/** Keys are Supabase Auth codes, Postgres codes and the exception names raised by our RPCs. */
const MESSAGES: Readonly<Record<string, string>> = {
  invalid_credentials: 'El correo o la contraseña no son correctos.',
  email_not_confirmed: 'Confirma tu correo con el enlace que te enviamos y vuelve a entrar.',
  user_already_exists: 'Ya existe una cuenta con ese correo. Entra con tu contraseña.',
  weak_password: 'Esa contraseña es fácil de adivinar. Prueba con una más larga.',
  email_address_invalid: 'Ese correo no es válido.',
  email_address_not_authorized: 'El servidor todavía no puede enviar correos a esa dirección.',
  over_email_send_rate_limit: 'Se han enviado demasiados correos. Espera una hora y prueba otra vez.',
  over_request_rate_limit: 'Demasiados intentos seguidos. Espera unos minutos.',
  signup_disabled: 'El registro está cerrado ahora mismo.',
  not_authenticated: 'Tu sesión ha caducado. Vuelve a entrar.',
  '23505': 'Ese nombre de usuario ya está ocupado. Elige otro.',
  '42501': 'No tienes permiso para hacer eso.',
  profile_not_found: 'No encontramos a nadie con ese nombre de usuario.',
  profile_blocked_by_you: 'Has bloqueado a esta persona. Desbloquéala antes de añadirla.',
  cannot_befriend_self: 'No puedes añadirte a ti.',
  cannot_block_self: 'No puedes bloquearte a ti.',
  request_not_found: 'Esa solicitud ya no existe.',
  invalid_invite_code: 'Ningún grupo usa ese código. Revísalo con quien te lo pasó.',
  invalid_group_name: 'El nombre del grupo debe tener entre 2 y 60 caracteres.',
  invalid_display_name: 'El nombre debe tener entre 1 y 40 caracteres.',
  group_not_found: 'Ya no perteneces a ese grupo.',
  ghost_not_found: 'Solo quien creó este perfil puede generar su código.',
  invalid_batch: 'Son demasiados juegos de una vez. Divídelos en varias partes.',
  game_not_found: 'Ese juego ya no está disponible.',
  game_not_editable: 'Solo puede cambiar esta ficha quien la creó.',
  invalid_claim_code: 'El código no es válido, ya se ha usado o ha caducado. Pide uno nuevo.',
};

function readString(error: unknown, key: string): string {
  if (typeof error !== 'object' || error === null || !(key in error)) return '';
  const value: unknown = Reflect.get(error, key);
  return typeof value === 'string' ? value : '';
}

export function isNetworkError(error: unknown): boolean {
  return (
    readString(error, 'name') === 'AuthRetryableFetchError' ||
    /failed to fetch|networkerror|load failed|fetch failed/i.test(readString(error, 'message'))
  );
}

export function toUserMessage(error: unknown): string {
  if (error instanceof UserError) return error.message;
  if (isNetworkError(error)) return NETWORK_MESSAGE;
  // Our RPC names travel in `message` and are more specific than the Postgres code.
  return (
    MESSAGES[readString(error, 'message')] ?? MESSAGES[readString(error, 'code')] ?? FALLBACK_MESSAGE
  );
}
