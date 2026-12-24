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
  invalid_session: 'Faltan datos de la partida o alguno no es válido. Revísala.',
  session_not_found: 'Esa partida ya no existe o no es tuya.',
  player_not_available: 'Solo puedes apuntar a tus amistades y a la gente de tus grupos. Añade al resto con su nombre.',
  too_many_sessions: 'Has apuntado demasiadas partidas en un día. Las demás se enviarán mañana.',
  item_not_found: 'Ese juego ya no está en una biblioteca que puedas ver.',
  item_not_available: 'Ese juego no se puede prestar ahora mismo.',
  already_requested: 'Ya has pedido este juego. Mira en Préstamos cómo va.',
  invalid_transition: 'Ese préstamo ya ha cambiado. Actualiza la lista.',
  invalid_due_date: 'La fecha tiene que estar entre hoy y dentro de un año.',
  invalid_achievement: 'Al logro le falta algo o alguna regla no es válida.',
  achievement_not_found: 'Ese logro ya no existe.',
  too_many_achievements: 'Ya has creado 100 logros. Borra alguno antes de añadir más.',
  invalid_subscription: 'Este navegador usa un servicio de avisos que GameBox no conoce.',
  invalid_invite_code: 'Ningún grupo usa ese código. Revísalo con quien te lo pasó.',
  invalid_group_name: 'El nombre del grupo debe tener entre 2 y 60 caracteres.',
  invalid_display_name: 'El nombre debe tener entre 1 y 40 caracteres.',
  group_not_found: 'Ya no perteneces a ese grupo.',
  ghost_not_found: 'Solo quien creó este perfil puede generar su código.',
  invalid_batch: 'Son demasiados juegos de una vez. Divídelos en varias partes.',
  game_not_found: 'Ese juego ya no está disponible.',
  game_not_editable: 'Solo puede cambiar esta ficha quien la creó.',
  room_not_found: 'Esta sala ya no existe o ya no participas en ella.',
  room_not_available: 'Ninguna sala abierta usa ese código. Pide uno nuevo a quien la creó.',
  room_full: 'La sala está llena: caben 20 personas.',
  room_already_started: 'La votación ya ha empezado.',
  too_many_rooms: 'Tienes 20 salas abiertas. Cierra alguna antes de crear otra.',
  invalid_room: 'La fecha de cierre tiene que estar entre 5 minutos y 31 días.',
  no_libraries: 'Elige al menos una biblioteca.',
  library_not_available: 'Ya no puedes usar una de las bibliotecas elegidas. Quítala y prueba otra vez.',
  host_only: 'Solo puede hacerlo quien creó la sala.',
  not_enough_players: 'Hacen falta al menos dos personas con cuenta para empezar.',
  invalid_filters: 'Alguno de esos filtros no es válido.',
  parental_locked: 'Juega gente menor de 16: el filtro parental solo lo puede quitar quien creó la sala, si es mayor.',
  proposal_closed: 'Esa propuesta ya está decidida.',
  voting_closed: 'La votación ya ha terminado.',
  deck_outdated: 'Los filtros acaban de cambiar y las cartas son otras.',
  card_not_in_deck: 'Ese juego ya no está entre las cartas.',
  card_vetoed: 'Alguien acaba de vetar ese juego.',
  no_vetoes_left: 'Ya has gastado tus vetos.',
  invalid_pack: 'Al pack le falta algo: revisa cuántas palabras tiene y que ninguna esté vacía.',
  too_many_packs: 'Ya tienes 100 packs. Borra alguno antes de añadir más.',
  pack_not_found: 'Ese pack ya no existe.',
  adult_pack_not_allowed: 'Con gente menor de 18 en la sala no se puede jugar con un pack para adultos.',
  too_many_players: 'Sois demasiadas personas para este juego.',
  round_not_started: 'Todavía no se ha repartido.',
  not_your_turn: 'Ahora no te toca a ti.',
  invalid_hangout: 'Falta algún dato o alguno no es válido. Revísalo.',
  hangout_not_found: 'Alguien lo ha borrado mientras tanto.',
  too_many_hangouts: 'Este grupo ha llegado al máximo. Borra algo antiguo antes de añadir más.',
  stale_hangout: 'Alguien ha cambiado el torneo a la vez que tú. Revisa el cuadro y apunta tu resultado otra vez.',
  already_taken: 'Otra persona ya se ha apuntado a traerlo.',
  invalid_playlist: 'A la lista le falta algo o algún enlace no es válido. Revísala.',
  too_many_playlists: 'Has llegado al máximo de listas de música. Borra alguna antes de añadir más.',
  birth_year_locked: 'El año de nacimiento de una persona menor de 18 años solo lo puede corregir un administrador.',
  adults_only: 'Google solo permite leer fotos con su IA a mayores de 18 años.',
  invalid_claim_code: 'El código no es válido, ya se ha usado o ha caducado. Pide uno nuevo.',
};

function readString(error: unknown, key: string): string {
  if (typeof error !== 'object' || error === null || !(key in error)) return '';
  const value: unknown = Reflect.get(error, key);
  return typeof value === 'string' ? value : '';
}

/** Name of the exception raised by our RPCs. */
export const errorCode = (error: unknown): string => readString(error, 'message');

export function isNetworkError(error: unknown): boolean {
  return (
    readString(error, 'name') === 'AuthRetryableFetchError' ||
    /failed to fetch|networkerror|load failed|fetch failed/i.test(readString(error, 'message'))
  );
}

export function toUserMessage(error: unknown): string {
  if (error instanceof UserError) return error.message;
  if (isNetworkError(error)) return NETWORK_MESSAGE;
  // Any other repeated thing is not about the name of the account.
  if (readString(error, 'code') === '23505' && !/username/i.test(errorCode(error))) return 'Eso ya existe. Recarga y compruébalo.';
  // Our RPC names travel in `message` and are more specific than the Postgres code.
  return (
    MESSAGES[errorCode(error)] ?? MESSAGES[readString(error, 'code')] ?? FALLBACK_MESSAGE
  );
}
