# SCHEMA

Fase 0: implementada en `supabase/migrations/0001_phase0_core_auth_social.sql`, `0002_phase0_audit_fixes.sql` y `0003_phase0_rotate_invite_code.sql`, y verificada por `supabase/tests/0001_rls_verify.sql`.

Fase 1: implementada en `0004_phase1_catalog_library.sql` y verificada por `0002_phase1_rls_verify.sql`; `0005_phase1_custom_game_privacy.sql` la corrige y la verifica `0003_custom_game_privacy_verify.sql`.

Fase 2: implementada en `0006_phase2_recommender_helpers.sql` y verificada por `0004_phase2_rls_verify.sql`. No añade tablas.

Fase 3: implementada en `0007_phase3_tinder_rooms.sql` y verificada por `0005_phase3_rls_verify.sql`.

Fase 4: implementada en `0008_phase4_history_elo_loans_achievements.sql` y verificada por `0006_phase4_rls_verify.sql`.

Fase 5: `0009_phase5_hardening.sql` corrige tres hallazgos de la auditoría de la Fase 4 y la verifica `0007_phase5_hardening_verify.sql`. No añade tablas, columnas ni RPC: las apps nativas usan las mismas que la web.

Fase 6: implementada en `0010_phase6_utilities_party_hangouts.sql` y verificada por `0008_phase6_rls_verify.sql`.

Fase 7: implementada en `0011_phase7_playlists_and_scan_quota.sql` y verificada por `0009_phase7_rls_verify.sql`. `0012_lock_minor_birth_year.sql` corrige el hallazgo H1 de su auditoría y la verifica `0010_minor_birth_year_verify.sql`; solo añade el trigger de la invariante 13.

## Tablas

### `public.profiles`

| Columna | Definición |
|---|---|
| `id` | `uuid PK DEFAULT gen_random_uuid()` |
| `auth_user_id` | `uuid UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE`; `NULL` en perfiles fantasma |
| `username` | `text UNIQUE NOT NULL`, `^[a-z0-9_]{3,24}$` |
| `display_name` | `text NOT NULL`, 1-40 chars |
| `avatar_url` | `text`, solo `https://` |
| `birth_year` | `smallint CHECK (1920..2025)`. Una cuenta de menor de 18 no puede cambiarlo: invariante 13 |
| `experience_level` | `smallint DEFAULT 3 CHECK (1..5)` |
| `ui_mode` | `text DEFAULT 'simple'`: `simple`, `advanced` |
| `theme` | `text DEFAULT 'light'`: `light`, `dark`, `oled` |
| `parental_filter_default` | `boolean DEFAULT false` |
| `is_admin`, `is_ghost` | `boolean DEFAULT false` |
| `created_by_profile_id` | `uuid REFERENCES profiles(id) ON DELETE SET NULL` |
| `privacy_default` | `text DEFAULT 'friends'`: `friends`, `group`, `private` |
| `created_at`, `updated_at` | `timestamptz` |

Un fantasma nunca tiene `auth_user_id` y un perfil normal siempre lo tiene (`CHECK`).

### `public.friendships`

`id uuid PK`, `requester_id` y `addressee_id` (FK `profiles(id) ON DELETE CASCADE`), `status` (`pending`, `accepted`, `blocked`), `created_at`, `updated_at`.

- `CHECK (requester_id <> addressee_id)`.
- Índice único en `(LEAST(requester_id, addressee_id), GREATEST(requester_id, addressee_id))`.
- En una fila `blocked`, `requester_id` es **quien bloquea**. La persona bloqueada no ve la fila.

### `public.groups`

`id uuid PK`, `name text NOT NULL` (2-60 chars), `invite_code text UNIQUE NOT NULL` (10 chars, ~50 bits, generado en servidor), `owner_id uuid NOT NULL` (FK `ON DELETE CASCADE`), `created_at`, `updated_at`.

### `public.group_members`

PK `(group_id, profile_id)`, ambas `ON DELETE CASCADE`; `role` (`owner`, `admin`, `member`); `joined_at`. En Fase 0 ninguna operación asigna `admin`.

### `private.ghost_claim_codes`

Tabla auxiliar fuera del esquema expuesto por la API: `ghost_profile_id PK`, `code_hash`, `expires_at`. Guarda el SHA-256 del código de reclamación. Sin ella, cualquier miembro del grupo podría quedarse un fantasma ajeno.

## Funciones helper

Todas `SECURITY DEFINER` con `SET search_path = public` y tablas cualificadas.

| Función | Devuelve |
|---|---|
| `current_profile_id()` | Perfil del `auth.uid()` actual |
| `are_friends(p1, p2)` | Amistad aceptada |
| `share_group(p1, p2)` | Al menos un grupo en común |
| `is_group_member(group_id)` | Si el usuario actual pertenece al grupo |
| `can_view_resource(owner_profile_id, resource_visibility, resource_group_id DEFAULT NULL)` | Regla única de visibilidad |

`are_friends` y `share_group` solo responden `true` si el usuario actual es `p1` o `p2`, así nadie puede sondear relaciones ajenas.

`can_view_resource`: el dueño siempre ve lo suyo; un bloqueo en cualquier sentido deniega; `private` deniega; `friends` exige amistad; `group` exige pertenecer ambos al grupo indicado o, sin grupo indicado, compartir alguno.

`private.creator_controls_ghost(ghost_id)` es interna: `true` si quien creó el fantasma sigue en todos sus grupos (y hay al menos uno). Hace falta porque quien reclama no es quien creó el fantasma, y `share_group` solo responde sobre el usuario actual.

## RPC

| RPC | Regla |
|---|---|
| `get_my_profile()` | Única vía para leer las columnas privadas propias |
| `find_profile_by_username(lookup_username)` | Coincidencia exacta; tarjeta mínima; oculta bloqueos |
| `list_my_connections()` | Amistades con tarjeta mínima |
| `list_group_members(target_group_id)` | Solo para miembros; un bloqueo en cualquier sentido reduce la tarjeta como en `private` |
| `request_friendship(target_profile_id)` | Una solicitud cruzada pendiente se acepta |
| `accept_friendship(friendship_id)` | Solo la persona destinataria |
| `block_profile(target_profile_id)` | Crea o convierte la relación en bloqueo |
| `create_group(group_name)` | Grupo y miembro `owner` en una transacción |
| `join_group_by_code(code)` | Única vía de entrada a un grupo ajeno |
| `create_ghost_profile(ghost_display_name, target_group_id)` | Exige pertenecer al grupo |
| `create_ghost_claim_code(ghost_id)` | Solo quien creó el fantasma y sigue en sus grupos; caduca en 7 días |
| `claim_ghost_profile(claim_code)` | Un solo uso; exige que quien creó el fantasma siga en sus grupos; traslada los grupos al perfil real y borra el fantasma |
| `export_my_data()` | JSON completo de la cuenta |
| `delete_my_account()` | Borra `auth.users` y cascada. En las partidas que apuntaron otras personas queda como «Jugador eliminado» |
| `keepalive()` | Única función accesible para `anon`; no expone datos |

La **tarjeta mínima** es `id`, `username`, `display_name`, `avatar_url` e `is_ghost`. En un perfil `private`, el nombre visible se sustituye por el `username` y no hay avatar.

## Invariantes RLS

1. RLS activo en las cuatro tablas públicas y en la privada. `anon` no tiene privilegios sobre ninguna.
2. Sin recursión: las políticas de `group_members` usan `is_group_member`, que no pasa por RLS.
3. `is_admin`, `auth_user_id`, `is_ghost` y `created_by_profile_id` no son modificables por el cliente: sin privilegio de columna y con trigger de defensa.
4. `birth_year`, `auth_user_id`, `is_admin`, `theme`, `ui_mode` y `parental_filter_default` no se pueden leer con `SELECT` directo, ni siquiera de un amigo.
5. `groups.invite_code` solo es visible para miembros.
6. `friendships`, `groups` y `group_members` no aceptan `INSERT` directo: solo vía RPC.
7. El dueño no puede abandonar su grupo; debe borrarlo.
8. Al registrarse, un trigger crea el perfil. Si el `username` pedido no es válido o está ocupado, asigna uno provisional.
9. Al borrar una cuenta se borran sus fantasmas, salvo los que están en grupos de otra persona.
10. Editar o borrar un fantasma exige haberlo creado **y** compartir grupo con él. Al salir del grupo se pierde ese control.
11. Las funciones nuevas nacen sin `EXECUTE` para `PUBLIC`, `anon` y `authenticated`: cada migración debe concederlo de forma explícita.
12. Expulsar a una persona cambia el `invite_code` del grupo (trigger en `group_members`). No cambia al salir por voluntad propia, al quitar un fantasma ni al borrar una cuenta.
13. Una cuenta cuyo `birth_year` indica menos de 18 años no puede cambiarlo ni borrarlo: `birth_year_locked` (`42501`), con el trigger `profiles_guard_birth_year`. Se libra quien tiene `is_admin`, y no afecta a fantasmas ni a las migraciones. Las políticas RLS no cambian: un admin no puede editar el perfil de otra persona desde la API, así que corregir un año mal puesto se hace desde el SQL Editor.

# Fase 1: catálogo y bibliotecas

Ningún cliente escribe en estas tablas: toda escritura pasa por una RPC `SECURITY DEFINER`.

## Tablas de la Fase 1

### `public.platforms`

`id text PK`, `name`, `family` (`pc`, `console`, `mobile`, `emulator`, `physical`, `other`), `sort_order`. La migración carga 16 filas; `PLATFORM_IDS` en `packages/core` es la misma lista.

### `public.games`

| Columna | Definición |
|---|---|
| `id` | `uuid PK` |
| `kind` | `board`, `video`, `utility`, `party` |
| `parent_game_id` | FK `games(id) ON DELETE SET NULL`; un solo nivel (trigger `games_prepare`) |
| `standalone_playable` | `boolean DEFAULT true`; `false` en expansiones que necesitan el juego base |
| `title`, `normalized_title` | 1-200 chars; el segundo lo calcula el trigger |
| `cover_url` | Solo CDN de Steam, IGDB y BGG, o `manual-covers/<perfil>/<uuid>.webp` |
| `external_ids` | `jsonb` con `bgg_id`, `igdb_id`, `steam_appid`, `android_pkg` y ninguna clave más |
| `min_players`, `max_players`, `best_players` | Jugadores; el mínimo no supera al máximo |
| `min_age`, `pegi_rating` | 0-21; 3, 7, 12, 16 o 18 |
| `duration_min`, `setup_min`, `weight` | Minutos y dificultad de 1,00 a 5,00 |
| `motivations` | `text[]` con las 10 etiquetas cerradas |
| `table_space`, `noise_level`, `multiplayer_mode` | Enumerados |
| `rules_pdf_url`, `tutorial_video_url` | Solo `https://` |
| `quick_rules_md` | Hasta 4.000 chars; se muestra como texto plano |
| `is_custom` | Juego inventado o privado; nunca lleva `external_ids` |
| `created_by_profile_id` | FK `ON DELETE SET NULL`; no es legible por la API |
| `created_at`, `updated_at` | `timestamptz` |

Índices: únicos parciales por cada identificador externo; `normalized_title`, `parent_game_id`, `created_by_profile_id` y `cover_url`.

### `public.game_translations`

PK `(game_id, lang)`, `description`, `quick_rules_md`, `source_hash`, `translated_at`. La fila `en` guarda el original y su SHA-256; la fila `es`, la traducción compartida.

### `public.game_crossplay_matrix`

PK `(game_id, platform_id)`, `platform_group_id` (1-50). Dos plataformas juegan juntas si comparten `platform_group_id`. Índice en `platform_id`.

### `public.user_library_items`

| Columna | Definición |
|---|---|
| `id` | `uuid PK`, generado en el dispositivo |
| `owner_user_id`, `owner_group_id` | Exactamente uno de los dos (`CHECK`); `ON DELETE CASCADE` |
| `game_id`, `platform_id` | FK |
| `status` | 12 estados: `installed`, `owned_digital`, `owned_physical`, `backlog`, `playing`, `completed`, `lent_out`, `wishlist`, `sold_lost`, `subscription`, `family_shared`, `unofficial_local` |
| `subscription_source` | `gamepass`, `psplus`, `switch_online`, `ea_play`, `steam_family` |
| `edition_language`, `text_dependency`, `knows_rules` | Edición y reglas |
| `lent_to_profile_id`, `lent_to_name` | Préstamo a un perfil conocido o a un nombre libre |
| `visibility` | `friends`, `group`, `private`; en una estantería de grupo siempre `group` |
| `personal_rating`, `notes` | 1-5; hasta 2.000 chars |
| `updated_at` | Reloj del servidor: cursor de la sincronización |
| `client_updated_at` | Momento de la edición, para *last-write-wins*; nunca posterior a `now()` |
| `deleted_at` | Borrado lógico |

Índices: `(owner_user_id, updated_at)`, `(owner_group_id, updated_at)`, `game_id`, `platform_id` y `lent_to_profile_id`.

### `public.game_community_overrides`

PK `(group_id, game_id)`, `avg_duration_min`, `avg_weight`, `sample_count`, `updated_at`. Solo lectura para miembros; la rellenan las partidas de la Fase 4.

## RPC de la Fase 1

Solo `authenticated` puede ejecutarlas.

| RPC | Regla |
|---|---|
| `upsert_canonical_game(game)` | Busca por cualquier identificador externo o crea. Solo quien lo creó, o un admin, rellena campos vacíos; nunca sobrescribe. Los enlaces y las reglas rápidas de un juego compartido son solo de admin |
| `upsert_canonical_games(games)` | Hasta 200, en el mismo orden |
| `push_library_changes(games, items)` | Vacía la cola: hasta 500 cambios. Cada uno devuelve `ok`, `stale` o `rejected` con su motivo, sin bloquear a los demás |
| `get_library_delta(since)` | Ítems propios y de mis grupos con `updated_at >= since`, incluidos los borrados, más sus juegos, matrices y traducciones. El cursor se solapa 10 s |
| `list_profile_library(target_profile_id)` | Biblioteca ajena según su privacidad, sin notas ni préstamos |
| `save_game_translation(game, text, hash)` | Exige el hash del original guardado; no sustituye una traducción vigente |
| `set_crossplay_matrix(game, entries)` | Quien creó el juego, una sola vez si es compartido; después, solo admin |
| `admin_update_game(game, patch)`, `admin_merge_games(source, target)` | Solo admin |

`claim_ghost_profile` traslada además préstamos e ítems del fantasma. `export_my_data` pasa a `schema_version` 2 con `library_items` y `custom_games`. `delete_my_account` borra los juegos propios, salvo los que estén en la estantería de un grupo ajeno.

## RLS de la Fase 1

| Tabla | Lectura |
|---|---|
| `platforms` | Cualquier persona con sesión |
| `user_library_items` | Propios, los de mis grupos y los que permita `can_view_resource(owner, visibility)` si no están borrados |
| `games` | Los compartidos; un juego propio, solo quien lo creó y quien pueda ver un ítem no borrado que lo use |
| `game_translations`, `game_crossplay_matrix` | Si se puede ver el juego |
| `game_community_overrides` | Miembros del grupo |

13. `notes`, `lent_to_*`, `client_updated_at` y `games.created_by_profile_id` no se pueden leer con `SELECT` directo. Sus dueños los reciben por `get_library_delta` (que sustituye la autoría por `is_mine`).
14. Un ítem ajeno y uno inexistente dan el mismo error, `item_not_found`.
15. Solo se puede prestar a amigos o a gente de un grupo común.
16. Un juego propio solo puede apuntar a una portada de la carpeta de quien lo edita. De lo contrario, daría acceso al archivo de otra persona.
17. Solo quien creó un juego propio puede añadirlo a una biblioteca o estantería, usarlo como juego base o recuperar un ítem borrado que lo use (`private.can_use_game`, 0005). Los demás lo ven mientras se comparta: al ocultarlo, retirarlo o bloquear a alguien, el acceso termina en ese momento.
18. Una expansión compartida no revela su juego base si este es propio y privado.

## Storage

Bucket privado `manual-covers`: solo `image/webp` y 80 KB como máximo (el cliente comprime a 60 KB). Ruta `<profile_id>/<uuid>.webp`.

| Operación | Política |
|---|---|
| Leer | Carpeta propia, o portada de un juego que se puede ver |
| Subir | Solo en la carpeta propia y con ese formato de nombre |
| Borrar | Solo en la carpeta propia |
| Sobrescribir | Sin política: una portada nueva es un archivo nuevo |

# Fase 2: recomendador

Dos RPC de solo lectura. Solo `authenticated` puede ejecutarlas; `private.age_tier(birth_year)` es interna.

| RPC | Regla |
|---|---|
| `get_participants_recommender_meta(profile_ids uuid[])` | `profile_id`, `experience_level` y `age_tier` de hasta 50 perfiles: el propio, amigos, gente de un grupo común y fantasmas de esos grupos |
| `get_recommender_pool(profile_ids uuid[], group_ids uuid[])` | Hasta 50 bibliotecas y 20 estanterías: `items`, `games`, `crossplay` y `overrides`. Sin notas, préstamos ni autoría |

`age_tier`: `child_under_7`, `kid_7_11`, `teen_12_15`, `teen_16_17`, `adult_18_plus` o `unknown`. Usa la edad mínima posible ese año (`año actual - birth_year - 1`), para no dar a nadie por mayor de lo que es. `ageTierFromBirthYear` en `packages/core` es la misma regla.

19. Ni `birth_year` ni la edad exacta salen de la base, se pregunte por quien se pregunte.
20. Los perfiles que no se pueden ver (desconocidos, bloqueados en cualquier sentido o `private`) no aparecen en la respuesta, sin error que los distinga de uno inexistente.
21. Quien comparte grupo ve el tramo y la experiencia aunque el perfil sea `friends`: elegir a quien juega hoy lo necesita. Con `private` no se ve nada.
22. Por persona, `get_recommender_pool` devuelve lo mismo que `list_profile_library`. Un juego propio ajeno solo sale si quien lo creó lo comparte contigo.
23. Los `group_ids` a los que no se pertenece se ignoran, tanto en estanterías como en `overrides`.

**Límite conocido:** quien consulte el tramo de alguien durante años puede ver en qué año cambia y deducir el de nacimiento. Es inherente a mostrar tramos.

La app pide el pool sin `group_ids`: las estanterías ya están en el dispositivo, con las ediciones sin enviar. Ese parámetro sirve a quien no tenga réplica local.

# Fase 3: salas Tinder

## Tablas de la Fase 3

### `public.tinder_rooms`

| Columna | Definición |
|---|---|
| `id` | `uuid PK DEFAULT gen_random_uuid()` |
| `code` | `text UNIQUE NOT NULL`, 10 caracteres sin `I`, `O`, `0` ni `1` |
| `host_profile_id` | `uuid NOT NULL REFERENCES profiles ON DELETE CASCADE` |
| `group_id` | `uuid REFERENCES groups ON DELETE SET NULL`; si existe, solo entra gente del grupo |
| `mode` | `live`, `async` o `pass_and_play`. El último está reservado: esas partidas no salen del dispositivo |
| `status` | `text DEFAULT 'configuring'`: `configuring`, `swiping`, `tiebreak`, `finished`, `cancelled` |
| `selected_library_profile_ids`, `selected_library_group_ids` | `uuid[]`, hasta 50 y 20. **No se leen por la API**; solo los recibe quien creó la sala |
| `active_filters` | `jsonb`: lo que difiere de los filtros por defecto del motor |
| `deck_version`, `deck_game_ids`, `deck_ready` | Mazo compartido. La versión sube cuando cambian los filtros o la gente |
| `match_threshold_pct` | `smallint DEFAULT 100 CHECK (51..100)` |
| `vetoes_per_player` | `smallint DEFAULT 1 CHECK (0..2)` |
| `matched_game_id` | `uuid REFERENCES games ON DELETE SET NULL` |
| `expires_at` | Cierre de la votación: por defecto 1 día (`live`) o 7 (`async`), entre 5 minutos y 31 días |
| `created_at`, `updated_at` | `timestamptz` |

### `public.tinder_room_participants`

`id`, `room_id`, `profile_id` **o** `guest_name` (`CHECK`: exactamente uno), `age_tier`, `experience_level`, `is_host` y `joined_at`. Una fila por perfil y sala. Los invitados cuentan como jugadores para el motor, pero no votan. `age_tier` y `experience_level` no se leen directamente.

### `public.tinder_filter_proposals` y `public.tinder_proposal_votes`

Propuesta: `room_id`, `proposer_profile_id`, `proposed_patch jsonb`, `summary` (hasta 200), `status` (`open`, `accepted`, `rejected`, `expired`), `created_at` y `resolved_at`. Voto: PK `(proposal_id, voter_profile_id)` y `approve`.

### `public.tinder_votes`

PK `(room_id, deck_version, game_id, participant_id)` y `vote`: `no`, `yes`, `superlike` o `veto`. Al publicar un mazo nuevo, los votos de los juegos que siguen pasan a su versión.

## RPC de la Fase 3

Solo `authenticated`. Toda escritura bloquea antes la fila de la sala (`FOR UPDATE`), así que vetos, mayorías y matches se cuentan de uno en uno.

| RPC | Regla |
|---|---|
| `create_tinder_room(...)` | Crea la sala con sus bibliotecas, filtros, mayoría, vetos, invitados (hasta 10) y plazo. Máximo 20 salas abiertas |
| `update_tinder_room(...)` | Quien la creó, solo antes de empezar |
| `join_tinder_room(code)` | Hasta 20 participantes. Un único error para código erróneo, bloqueo o grupo ajeno |
| `remove_tinder_participant(participant_id)` | Salir, o sacar a alguien: entonces cambia el código. Si sale quien la creó, se cancela |
| `start_tinder_room(room_id)` | Quien la creó, con dos cuentas o más |
| `get_tinder_room(room_id)` | Sala, participantes, propuestas abiertas y mis votos |
| `get_tinder_room_pool(room_id)` | Copias, juegos, cross-play y medias para construir el mazo |
| `get_tinder_room_progress(room_id)` | Totales por carta y persona. Qué se votó, solo al acabar la votación |
| `list_my_tinder_rooms()` | Mis 30 salas más recientes |
| `publish_tinder_deck(room_id, deck_version, game_ids)` | Vale el primer mazo de cada versión. El servidor quita lo que no esté en las bibliotecas, lo vetado y, con filtro parental, lo de 16 o más |
| `cast_tinder_vote(room_id, game_id, vote)` | Vota o cambia el voto. Un veto no se deshace |
| `propose_tinder_filter_change(room_id, patch, summary)` | Cualquier participante; una abierta por persona, durante un día |
| `vote_tinder_filter_proposal(proposal_id, approve)` | Se aplica con más de la mitad de las cuentas de la sala |
| `close_tinder_voting(room_id)` | Quien la creó pasa al desempate |
| `relax_tinder_filters(room_id, patch)` | Quien la creó, en el desempate. Nunca cambia el filtro parental |
| `resolve_tinder_tiebreak(room_id, game_id)` | Quien la creó elige entre los juegos no vetados |
| `my_tinder_room_ids()` | Salas a las que tengo acceso ahora. La usan las políticas |

## RLS de la Fase 3

24. Una sala y lo suyo solo los ve quien participa. Un bloqueo con quien la creó o salir del grupo de la sala lo corta en el acto.
25. Ninguna tabla de salas acepta escrituras directas.
26. El voto es secreto hasta que la sala termina: cada persona lee solo los suyos. Mientras se vota se sabe cuántos han votado cada carta y si está vetada. En el desempate se ven los totales; al terminar, quién votó qué.
27. Se juega con lo que puede ver quien creó la sala. Los ítems `private` nunca entran, tampoco los suyos, ni los de quien tenga un bloqueo con alguien de la sala.
28. Un juego propio solo entra si lo puede ver toda la sala.
29. El dueño de una copia solo se nombra a quien ya podía verla.
30. Con alguien menor de 16 en la sala, solo quien la creó, y si es mayor, puede quitar el filtro parental. Si entra otro menor, se reactiva.
31. El canal de Realtime `tinder:<id>` es privado: participantes reciben y anuncian su presencia, y nadie puede emitir. Los avisos `room` y `progress` los manda la base, sin datos.

`claim_ghost_profile` y `export_my_data` (versión 3) incluyen las salas.

**Límites conocidos:** quien participa publica el orden del mazo, así que podría alterar el orden o dejar juegos fuera, pero no colar ninguno. En una sala de dos, el resultado revela el voto de la otra persona.

# Fase 4: partidas, Elo, préstamos, logros y avisos

Ninguna de estas tablas acepta escrituras directas: todo pasa por las RPC. `anon` no tiene ningún acceso.

## Tablas de la Fase 4

### `public.play_sessions`

| Columna | Definición |
|---|---|
| `id` | `uuid PK DEFAULT gen_random_uuid()` |
| `client_id` | `uuid NOT NULL`, generado en el dispositivo. Único junto a `created_by_profile_id`. **No se lee por la API** |
| `game_id` | `uuid NOT NULL REFERENCES games ON DELETE CASCADE` |
| `group_id` | `uuid REFERENCES groups ON DELETE SET NULL` |
| `created_by_profile_id` | `uuid NOT NULL REFERENCES profiles ON DELETE CASCADE` |
| `played_at` | `timestamptz`, entre 1970 y mañana; una fecha futura se recorta a ahora |
| `duration_actual_min` | `smallint CHECK (1..1440)` |
| `difficulty_level` | `text`, 1-60 caracteres: dificultad elegida en la partida |
| `is_coop`, `coop_won` | `coop_won` solo puede existir si `is_coop` |
| `notes` | `text`, hasta 2.000. **No se lee directamente**; la da `get_play_history` a quien jugó o la apuntó |
| `visibility` | `text DEFAULT 'friends'`: `friends`, `group` (exige `group_id`), `private` |
| `created_at`, `updated_at`, `deleted_at` | `updated_at` mueve la sincronización; el borrado es lógico |

### `public.session_participants`

`id`, `session_id`, `profile_id` **o** `guest_name` (`CHECK`: exactamente uno), `rank` (>= 1), `score numeric(12,2)`, `is_winner`, `faction_or_role`, `fun_rating` (1..5), `perceived_weight` (1..5), `elo_before`, `elo_after` y `rescued_backlog`. Una fila por perfil y partida, de 1 a 30 personas. `rescued_backlog` no se lee: diría qué hay en una biblioteca privada.

### `public.player_ratings`

PK `(profile_id, game_id)`, `elo DEFAULT 1000`, `games_played`, `wins`, `coop_played`, `coop_wins`, `current_win_streak`, `best_win_streak`, `updated_at`. **Se calcula siempre a partir de las partidas**, nunca se edita. `games_played` y `wins` cuentan solo las competitivas.

### `public.borrow_requests`

`id`, `library_item_id`, `lender_profile_id` **o** `lender_group_id`, `requester_profile_id`, `status` (`requested`, `approved`, `rejected`, `handed_over`, `returned`, `cancelled`), `previous_item_status`, `due_date`, `notes` (hasta 500), `created_at`, `updated_at`. Índices únicos: una petición abierta por persona y copia, y una sola entrega por copia.

### `public.achievements` y `public.user_achievements`

Logro: `slug UNIQUE`, `scope` (`global`, `board`, `video`, `game_specific`), `game_id`, `group_id`, `title`, `description`, `icon`, `tier` (`bronze`, `silver`, `gold`, `platinum`), `rule_json`, `is_builtin`, `created_by_profile_id` (no se lee) y `created_at`. Hay 29 integrados. Los propios van siempre ligados a un juego o a un grupo.

Conseguido: PK `(profile_id, achievement_id)`, `unlocked_at` y `source_session_id`.

`rule_json` son datos, nunca código. Una condición es `{"metric", "op", "value"}` con 19 métricas cerradas, `>=`, `==` o `<=` y un entero de hasta 6 cifras. `{"all": [...]}` y `{"any": [...]}` combinan de 1 a 5 reglas, con 3 niveles como máximo. Lo comprueban `achievementRuleSchema` y un `CHECK` con `private.is_achievement_rule`.

### `public.notification_inbox`

`id`, `recipient_profile_id`, `kind` (`friend_request`, `tinder_invite`, `tinder_match`, `borrow_request`, `borrow_update`, `borrow_due`, `achievement`, `session_logged`), `title`, `body`, `payload jsonb`, `read_at`, `pushed_at`, `created_at`. Los avisos se guardan 90 días.

### `public.push_subscriptions`

`id`, `profile_id`, `endpoint`, `p256dh`, `auth`, `prefs` (`tinder`, `borrows`, `friends`, `achievements`), `user_agent`, `created_at`, `updated_at`. Única por `(profile_id, endpoint)`, hasta 10 dispositivos por persona. `endpoint` solo admite los servicios de Google, Mozilla, Apple y Microsoft: el servidor envía peticiones a esa dirección. **`p256dh` y `auth` no se leen por la API**, tampoco los propios.

## RPC de la Fase 4

Solo `authenticated`, salvo las dos últimas.

| RPC | Regla |
|---|---|
| `log_play_session(payload)` | Apunta una partida. Repetir el `client_id` devuelve la primera sin tocar nada (`created: false`). Solo admite a quien la apunta, amistades, gente de sus grupos e invitados con nombre. Máximo 300 al día |
| `update_play_session(session_id, payload)`, `delete_play_session(session_id)` | Solo quien la apuntó. Recalculan Elo y medias; los logros conseguidos se conservan |
| `rate_play_session(session_id, fun_rating, perceived_weight)` | La opinión propia de quien jugó. Prevalece sobre la que escribiera quien apuntó la partida |
| `get_play_history(since)` | Partidas visibles cambiadas desde `since`, más `total` y `checksum` de todas: si no cuadran en el dispositivo, lo relee entero |
| `get_play_summaries(game_ids, profile_ids, group_id)` | Partidas, nota media y última fecha por juego, solo con lo que puede ver quien pregunta |
| `my_play_session_ids()` | Partidas visibles ahora. La usan las políticas |
| `request_borrow(library_item_id, due_date, notes)` | Pide una copia visible y prestable. Un único error para inexistente, oculta, bloqueada o propia |
| `transition_borrow_request(request_id, next_status, due_date)` | Quien presta aprueba, rechaza, entrega y recupera. Quien pide solo cancela antes de la entrega. En una estantería de grupo decide cualquier otro miembro |
| `evaluate_my_achievements()` | Desbloquea lo pendiente. Repetirla no cambia nada |
| `create_achievement(payload)`, `delete_achievement(achievement_id)` | Hasta 100 propios. Los borra quien los creó o quien tiene el grupo |
| `get_activity()` | Elo visible, métricas, logros, préstamos y los 100 últimos avisos |
| `mark_notifications_read(notification_ids)` | Solo los propios; sin ids, todos |
| `save_push_subscription(...)`, `delete_push_subscription(endpoint)` | El dispositivo actual. Si cambia de cuenta, la anterior deja de recibir ahí |
| `claim_push_notifications(batch_size)`, `settle_push_notifications(expired, retry)` | **Solo `service_role`**, desde `push-dispatch`. Devuelven y ajustan lo pendiente de enviar |

### Elo

Cada partida competitiva con dos perfiles o más y un resultado se puntúa por parejas, K = 32, y la suma se reparte entre el número de rivales. Mismo puesto, empate. Sin puesto, ganar es ser primero y el resto comparte el último lugar. Invitados, cooperativas y partidas `private` no puntúan. Excepción: quien borró su cuenta sigue contando como rival, con el Elo que tenía.

El Elo depende del orden de las partidas, así que al llegar una con retraso, editarla o borrarla se recalculan desde ese momento las de la gente afectada (`private.rebuild_ratings`). Un bloqueo por juego (`pg_advisory_xact_lock`) hace que se escriban de una en una. `calculateMultiplayerElo` en `packages/core` es la misma fórmula y un test compara ambas.

### Medias del grupo

`game_community_overrides` se rellena sola con triggers sobre partidas y participantes: duración media, dificultad percibida media y número de partidas. Las `private` no cuentan. El motor las usa a partir de 2 partidas, al elegir el grupo en el recomendador.

## RLS de la Fase 4

32. Una partida la ven quien la apuntó y quien jugó; las amistades de su autor si es `friends`, y los miembros del grupo de la partida si es `group`. Un bloqueo con quien la apuntó corta el acceso.
33. Una partida `private` solo la ve quien la apuntó. Quien jugó no la recibe, no se le avisa y no afecta a su Elo, sus logros ni a las medias del grupo.
34. Un juego propio que ya no se comparte pierde su nombre en el historial de los demás.
35. El Elo de una persona lo ve quien puede ver su perfil.
36. Un préstamo solo lo ven quien pide y quien presta, o los miembros del grupo si la copia es de su estantería. Un bloqueo cancela lo pedido o aprobado, pero no hace perder de vista lo ya entregado.
37. Los logros conseguidos son personales. Los propios solo los ve su autor, y los de un grupo, sus miembros.
38. Cada persona lee solo su bandeja y sus dispositivos. Nadie recibe avisos de alguien con quien tiene un bloqueo, y repetir una acción no repite el aviso ese día.
39. El canal de Realtime `inbox:<perfil>` es privado: solo lo recibe su dueño, solo emite la base y dice que ha llegado algo, nunca qué.
40. Solo la Edge Function `push-dispatch`, con la clave de servicio de su entorno, puede leer las claves de los dispositivos.

`claim_ghost_profile` traslada partidas, Elo y logros. Si ambos jugaron la misma partida eran dos personas: el fantasma queda en ella como invitado. `admin_merge_games` conserva las partidas. `export_my_data` pasa a la versión 4 y no incluye direcciones ni claves de dispositivos.

La 0008 corrige además tres puntos de la auditoría de la Fase 3: una propuesta no se puede votar en una sala caducada y caduca con ella (M1), una expansión que necesita su juego base no entra en el mazo (M2) y las cuentas más los invitados no pasan de 20 (L1).

**Límites conocidos:** el nombre y la fecha de una partida los escribe quien la apunta y nadie los confirma, así que el Elo vale entre gente de confianza. Las medias del grupo incluyen partidas `friends` apuntadas en él aunque algún miembro no pueda ver la partida.

# Fase 5: correcciones de seguridad

41. Salir de un grupo quita de la vista los fantasmas creados allí, y con ellos su Elo. `profiles_select` y `get_activity` exigen haberlos creado **y** compartir grupo.
42. Borrar una cuenta o un fantasma no cambia el Elo de nadie más. `private.leave_history` convierte a esa persona en un invitado sin nombre y borra lo que opinó. Se conserva su `elo_before`, sin el que los puntos de sus rivales no cuadrarían.
43. Un invitado con `elo_before` es siempre alguien que borró su cuenta. Nadie puede crear uno desde la API, y editar la partida lo conserva mientras siga en ella.

Las partidas que apuntó la propia persona se borran con su cuenta, y el Elo de quienes jugaron en ellas se recalcula.

# Fase 6: mesa en vivo, party games y quedadas

Diez tablas nuevas. Ninguna acepta escrituras directas: todo pasa por las RPC.

## Tablas de la Fase 6

### Juegos de la app en `public.games`

Los ocho party games son filas del catálogo con `kind = 'party'` y `external_ids.builtin_slug`: `impostor`, `tabu`, `pictionary`, `mimica`, `quien_soy`, `espia`, `hombres_lobo` y `codenames`. Tienen identificadores fijos (`6a3eb0c5-0000-4000-8000-00000000000N`), los mismos que `BUILTIN_PARTY_GAMES` en `packages/core`. Nadie necesita una copia. El trigger `games_guard_builtin` impide que una sesión cree o cambie un `builtin_slug`.

### `public.party_word_packs`

| Columna | Definición |
|---|---|
| `id` | `uuid PK`. Lo genera el dispositivo |
| `game_type` | Uno de los ocho juegos |
| `title` | 1-60 caracteres |
| `age_tier` | `kids`, `family`, `adult` |
| `words_json` | De 1 a 500 cartas `{text, hint?, list?}` y 96 KB como máximo (`private.is_card_list`) |
| `owner_user_id` | FK `profiles ON DELETE CASCADE`; `NULL` solo si `is_builtin` |
| `owner_group_id` | FK `groups`; solo con `visibility = 'group'` |
| `visibility` | `friends`, `group`, `private` |
| `is_builtin`, `created_at`, `updated_at`, `deleted_at` | El borrado es lógico durante 30 días |

Los packs que trae la app no están aquí: van en el cliente, un archivo por juego, para que funcionen sin conexión. Al borrar un grupo, sus packs pasan a `private` y siguen siendo de quien los escribió.

### `public.live_table_rooms`

| Columna | Definición |
|---|---|
| `code` | 10 caracteres, `UNIQUE`. Cambia al expulsar a alguien |
| `host_profile_id` | FK `profiles ON DELETE CASCADE` |
| `group_id` | FK `groups ON DELETE CASCADE`, opcional: solo entran sus miembros |
| `game` | Uno de los ocho juegos, o `dice`, `score`, `counters`, `clock` |
| `round`, `is_revealed` | Ronda en curso y si ya se han enseñado las cartas |
| `channel_epoch` | Forma parte del nombre del canal. Sube cuando alguien sale |
| `public_state` | Lo que ve toda la mesa: `tier`, `starter_id`, tablero de Codenames, lugares del Espía |
| `secret_state` | Mazo por repartir y clave de Codenames. **Ningún rol de la API puede leerla** |
| `expires_at` | Un día |

### `public.live_table_members`

`id`, `room_id`, `profile_id` (`UNIQUE` por sala), `joined_at` y `secret`: el rol o la palabra de esa ronda. **`secret` no se puede leer desde la API**; solo `get_live_table` lo entrega, y solo a su dueño.

### Quedadas

Todas cuelgan de un grupo con `ON DELETE CASCADE`. Los importes son céntimos enteros.

| Tabla | Contenido |
|---|---|
| `hangout_expenses` | Gasto o pago (`kind`), categoría (`hangout`, `game`), importe, quién pagó (perfil o nombre) y fecha |
| `hangout_expense_shares` | Lo que toca a cada persona y cuándo lo pagó (`settled_at`). Una persona no se repite en un gasto |
| `hangout_tournaments` | `bracket_json`: eliminatoria o liga, de 2 a 64 participantes y hasta 190 partidos (`private.is_bracket`) |
| `hangout_polls` | Pregunta, tema (`date`, `food`, `place`, `other`), 2-12 opciones y `closed_at` |
| `hangout_poll_votes` | PK `(poll_id, profile_id)`, opciones elegidas |
| `hangout_bring_lists`, `hangout_bring_items` | Qué hay que llevar, quién lo lleva y si está hecho |

Los sorteos se hacen en el dispositivo y no se guardan en la base.

## RPC de la Fase 6

Todas son `SECURITY DEFINER` con `SET search_path = public` y `EXECUTE` solo para `authenticated`.

| RPC | Qué hace |
|---|---|
| `save_party_pack(payload)`, `delete_party_pack(pack_id)` | Guarda o borra un pack propio. Máximo 100 por persona |
| `list_party_packs()` | Los propios y los que se comparten con quien llama |
| `create_live_table(game, target_group_id)` | Abre una mesa. Máximo 20 por anfitrión |
| `join_live_table(code)` | Entra. Máximo 20 personas. Un bloqueo, una mesa de otro grupo o un código falso dan el mismo error, `room_not_available` |
| `remove_live_table_member(member_id)` | Salir, o que el anfitrión saque a alguien. Si sale el anfitrión, la mesa se cierra |
| `get_live_table(room_id)` | La mesa, sus miembros y **mi** secreto. Los de los demás, solo cuando `is_revealed` |
| `deal_table_round(room_id, setup)` | Solo el anfitrión. El servidor elige la carta y los roles: ni su móvil sabe qué le ha tocado a cada uno |
| `draw_table_card(room_id)` | Siguiente carta de Tabú, Pictionary o Mímica, solo para quien la pide |
| `reveal_table_card(room_id, card_index)` | Codenames: destapa una palabra. Quien conoce la clave no puede |
| `reveal_table_round(room_id)` | Solo el anfitrión: enseña todas las cartas |
| `get_hangouts(target_group_id)` | Todo lo del grupo |
| `push_hangout_changes(target_group_id, changes)` | Hasta 200 cambios. Cada uno se acepta o se rechaza por separado, así que la cola sin conexión no se atasca |
| `my_party_pack_ids()`, `my_live_table_ids()`, `my_live_table_topics()` | Helpers de las políticas |

Tipos de cambio de una quedada: `expense`, `settle`, `tournament`, `poll`, `vote`, `close_poll`, `list`, `item`, `assign`, `done` y `delete`. Por grupo caben 1.000 gastos, 100 torneos, 200 votaciones y 100 listas de 60 cosas.

**Funciones anteriores que cambian:** `check_tinder_filters` admite `includeBuiltinParty`; con ese filtro, `save_tinder_settings` no exige biblioteca y `get_tinder_room_pool` y `publish_tinder_deck` incluyen los ocho juegos. `claim_ghost_profile` traslada las quedadas del fantasma. `export_my_data` pasa a `schema_version` 5.

## Canales de Realtime

| Canal (privado) | Quién escucha | Quién habla | Qué viaja |
|---|---|---|---|
| `table:<sala>:<epoch>` | Miembros de la mesa | Miembros y la base | Marcador, dados, relojes y trazos de Pictionary (Broadcast), y quién está (Presence). La base solo avisa de que hay que releer |
| `hangouts:<grupo>` | Miembros del grupo | Solo la base | Solo que algo cambió |

- **Pictionary no escribe trazos ni imágenes en Postgres ni en Storage.** Los puntos viajan por Broadcast y viven en la memoria de cada móvil.
- **Ningún secreto viaja por un canal.** Cada móvil lee el suyo con `get_live_table`.
- **Por qué existe `channel_epoch`:** Realtime solo comprueba el permiso al entrar. Cuando alguien sale, la mesa se muda a un canal nuevo y a quien salió le queda uno en el que ya no habla nadie.

## RLS de la Fase 6

44. Un pack lo leen su autor, sus amistades si es `friends` y los miembros del grupo si es `group`. `private`, un bloqueo o salir del grupo cortan el acceso.
45. Un pack `adult` ajeno no se enseña a menores de 18. En una mesa con un menor no se puede repartir uno, y un menor no puede entrar mientras haya uno repartido. Sin año de nacimiento no se trata a nadie como menor: para eso está el filtro parental.
46. Una mesa solo la ven quienes están sentados en ella. Un bloqueo con el anfitrión o salir de su grupo levanta a esa persona al momento.
47. Nadie, ni el anfitrión, puede leer `secret` ni `secret_state` desde la API. El narrador de Hombres Lobo recibe los roles porque no juega.
48. Una quedada la ven y la escriben los miembros del grupo. Editar o borrar un gasto, cerrar una votación y borrar torneos o listas corresponde a quien los creó, o a `owner` y `admin`.
49. Un gasto solo puede nombrar a miembros del grupo o a invitados escritos a mano, y las partes suman exactamente el total. Marcar una deuda como pagada corresponde a quien debe, a quien cobra o a quien gestiona el gasto.
50. Si dos personas apuntan resultados del mismo torneo a la vez, la segunda recibe `stale_hangout` y no pisa nada. La lista de participantes no cambia después de crearlo.
51. Borrar una cuenta la sustituye por «Persona eliminada xxxx» en gastos y torneos, para que las cuentas del resto sigan cuadrando.
52. `export_my_data` incluye los packs propios, las mesas abiertas y solo la parte de cada quedada que es de quien exporta.

Verificada por `0008_phase6_rls_verify.sql`; la igualdad entre la base y `packages/core`, por `parity-phase6.test.ts`.

**Límites conocidos:** quien está sentado en una mesa puede mandar por el canal un marcador falso, porque eso no pasa por la base; los demás móviles comprueban la forma de cada mensaje, no que sea cierto. Los roles y las palabras sí los reparte el servidor.

---

# Fase 7: música de cada juego y cuota del escáner

## Tablas de la Fase 7

### `public.game_playlists`

Una lista viva por juego y dueño. El dueño es una persona, un grupo o nadie, si es la caché compartida.

| Columna | Tipo | Notas |
|---|---|---|
| `id` | uuid PK | |
| `game_id` | uuid FK `games` | `on delete cascade` |
| `owner_user_id`, `owner_group_id` | uuid FK | Exactamente uno, salvo en la caché, que no tiene ninguno |
| `is_default_cache` | boolean | Lista encontrada en YouTube y compartida por todos |
| `visibility` | text | `friends`, `group` o `private`. La de un grupo es siempre `group` |
| `title` | text | De 1 a 80 caracteres |
| `spotify_url`, `youtube_music_url` | text | Solo direcciones de `open.spotify.com`, `music.youtube.com` y listas de `www.youtube.com`, con su forma exacta |
| `melodice_slug` | text | Minúsculas, cifras y guiones |
| `created_at`, `updated_at`, `deleted_at` | timestamptz | Lo borrado se elimina a los 30 días, al volver a guardar una lista |

### `public.game_playlist_tracks`

| Columna | Tipo | Notas |
|---|---|---|
| `id` | uuid PK | |
| `playlist_id` | uuid FK `game_playlists` | `on delete cascade` |
| `position` | smallint | Única dentro de la lista |
| `provider` | text | `youtube`, `spotify` o `youtube_music` |
| `external_id` | text | 22 caracteres en Spotify y 11 en YouTube. Acaba en la dirección de un reproductor, así que la base comprueba su forma |
| `title`, `channel_or_artist` | text | Hasta 200 caracteres. Son textos ajenos: se pintan siempre como texto |
| `duration_sec` | int | De 1 segundo a 12 horas, o vacío |

### Contadores en `private`

| Tabla | Contenido |
|---|---|
| `private.daily_limits` | Límite suave y límite duro de cada uso: `shelf_scan`, 15 y 60; `playlist_cache`, sin suave y 40. Se cambian con un `update`, sin desplegar nada |
| `private.daily_usage` | Usos por persona, tipo y día (hora de Madrid). Se guardan 30 días |

Ningún rol de la API puede leerlas ni escribirlas.

## RPC de la Fase 7

Todas son `SECURITY DEFINER`, con `search_path` fijo y `EXECUTE` solo para `authenticated`.

| RPC | Qué hace |
|---|---|
| `register_shelf_scan(bypass_soft_limit)` | Apunta un escaneo y devuelve `allowed`, `used`, `limit` y `can_bypass`. La llama el Worker antes de gastar cuota. Un menor de 18 recibe `adults_only` |
| `get_game_playlists(target_game_id)` | Las listas que puedo oír de un juego: mías, de mis grupos, de amistades y la compartida |
| `save_game_playlist(payload)` | Crea o cambia mi lista, o la de un grupo mío. Hasta 100 canciones y 2.000 listas |
| `delete_game_playlist(playlist_id)` | Borra una lista mía o de mi grupo. La compartida, solo un admin |
| `cache_default_playlist(target_game_id, tracks)` | Guarda la lista encontrada en YouTube si el juego aún no tiene una |
| `my_game_playlist_ids()` | Helper de las políticas |

**Funciones anteriores que cambian:** `keepalive` borra además las listas compartidas caducadas y pasa a ser `SECURITY DEFINER`; sigue respondiendo solo `ok`. `admin_merge_games` y `claim_ghost_profile` trasladan las listas. `export_my_data` pasa a `schema_version` 6.

## RLS de la Fase 7

53. Las dos tablas solo se leen; se escriben por RPC. `anon` no accede a ninguna.
54. Una lista la oyen su dueño, sus amistades si es `friends`, y quienes comparten grupo si es `group`. `private` y los bloqueos cortan el acceso en ambas direcciones.
55. La lista de un grupo la ve y la edita cualquier miembro. Quien sale del grupo la pierde al momento.
56. Una lista no revela un juego que no se puede ver.
57. En la caché compartida, la primera lista se queda: nadie la pisa ni la borra, y no dice quién la encontró. Solo admite vídeos de YouTube.
58. La caché caduca a los 25 días, porque YouTube no permite guardar sus datos más de 30. Desde ese día nadie la ve, y `keepalive` la borra.
59. Pasado el límite suave hay que confirmar. El límite duro no se puede saltar.
60. `export_my_data` incluye las listas propias y los contadores, no las listas de grupo.

**Límites conocidos:** la lista que alguien guarda a mano conserva títulos de YouTube mientras exista. Un escaneo que falla después de apuntarse también cuenta.

Cuando una tabla futura referencie `profiles`, `claim_ghost_profile` y `export_my_data` deben ampliarse en la misma migración.
