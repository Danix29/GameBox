# SCHEMA

Fase 0: implementada en `supabase/migrations/0001_phase0_core_auth_social.sql`, `0002_phase0_audit_fixes.sql` y `0003_phase0_rotate_invite_code.sql`, y verificada por `supabase/tests/0001_rls_verify.sql`.

Fase 1: implementada en `0004_phase1_catalog_library.sql` y verificada por `0002_phase1_rls_verify.sql`; `0005_phase1_custom_game_privacy.sql` la corrige y la verifica `0003_custom_game_privacy_verify.sql`.

Fase 2: implementada en `0006_phase2_recommender_helpers.sql` y verificada por `0004_phase2_rls_verify.sql`. No añade tablas.

Fase 3: implementada en `0007_phase3_tinder_rooms.sql` y verificada por `0005_phase3_rls_verify.sql`.

## Tablas

### `public.profiles`

| Columna | Definición |
|---|---|
| `id` | `uuid PK DEFAULT gen_random_uuid()` |
| `auth_user_id` | `uuid UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE`; `NULL` en perfiles fantasma |
| `username` | `text UNIQUE NOT NULL`, `^[a-z0-9_]{3,24}$` |
| `display_name` | `text NOT NULL`, 1-40 chars |
| `avatar_url` | `text`, solo `https://` |
| `birth_year` | `smallint CHECK (1920..2025)` |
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
| `delete_my_account()` | Borra `auth.users` y cascada |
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

PK `(group_id, game_id)`, `avg_duration_min`, `avg_weight`, `sample_count`, `updated_at`. Solo lectura para miembros; la rellenará el historial de la Fase 4.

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

## Reserved Future Tables (no crear todavía)

| Fase | Tablas previstas |
|---|---|
| 4 | `matches`, `match_players`, `elo_ratings`, `achievements`, `profile_achievements` |
| 6 | `utility_presets`, `party_packs`, `party_sessions` |

Cuando una tabla futura referencie `profiles`, `claim_ghost_profile` y `export_my_data` deben ampliarse en la misma migración.
