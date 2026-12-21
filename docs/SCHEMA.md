# SCHEMA: Fase 0

Implementado en `supabase/migrations/0001_phase0_core_auth_social.sql`, `0002_phase0_audit_fixes.sql` y `0003_phase0_rotate_invite_code.sql`, y verificado por `supabase/tests/0001_rls_verify.sql`.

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

## Reserved Future Tables (Do NOT create in Phase 0)

| Fase | Tablas previstas |
|---|---|
| 1 | `games`, `game_editions`, `user_games`, `external_accounts`, `metadata_cache` |
| 3 | `tinder_rooms`, `tinder_room_members`, `tinder_votes` |
| 4 | `matches`, `match_players`, `elo_ratings`, `achievements`, `profile_achievements` |
| 6 | `utility_presets`, `party_packs`, `party_sessions` |

Cuando una tabla futura referencie `profiles`, `claim_ghost_profile` y `export_my_data` deben ampliarse en la misma migración.
