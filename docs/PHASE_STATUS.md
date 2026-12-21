# PHASE STATUS

- **Fase actual:** 0 (fundación)
- **Estado:** `READY_FOR_AUDIT` (2026-12-21), segunda ronda con los hallazgos H1, H2, M1 y M2 corregidos.
- **BGG_TOKEN_STATUS:** `REQUESTED` (2026-12-21). Solicitud no comercial "GameBox", en estado *pending* en <https://boardgamegeek.com/applications>. BGG avisa de una semana o más de espera.
- **Rama:** `feat/phase-0-foundation`. No se mergea a `main` sin `PASS` de la auditoría.

## Alcance permitido

Monorepo, dominio puro, auth, perfil, amigos, grupos, perfiles fantasma, shell PWA, esqueleto del proxy, CI y keepalive. No se crean tablas ni lógica de las Fases 1-6.

## Supabase

| Elemento | Estado |
|---|---|
| Proyecto | `GameBox`, `eu-west-1`, Free Tier, activo |
| Claves | `.env.local` (ignorado) y GitHub Secrets `SUPABASE_URL` y `SUPABASE_ANON_KEY` |
| Migraciones en Postgres embebido (PGlite) | Aplicadas en orden lexicográfico; `RLS_VERIFY_OK` en cada `pnpm test` |
| Migraciones en la BD viva | `phase0_core_auth_social`, `phase0_audit_fixes` y `phase0_rotate_invite_code` (2026-12-21) |
| Test RLS en la BD viva | `RLS_VERIFY_OK`; `rollback` comprobado, 0 filas en todas las tablas |
| Paridad con el repo | Mismo hash en las 27 funciones (con sus permisos), las 9 políticas y el trigger de la 0003 |
| API con la clave anónima | `keepalive` responde `"ok"`; tablas y demás RPC, 401 |
| Avisos de rendimiento | 0 |
| Avisos de seguridad | 19 WARN y 1 INFO, todos esperados |

### Security Advisors en vivo (H2, 2026-12-21, tras la 0003)

| `name` | `level` | Entidades |
|---|---|---|
| `rls_enabled_no_policy` | INFO | `private.ghost_claim_codes` |
| `authenticated_security_definer_function_executable` | WARN | 19 funciones de `public`: `accept_friendship`, `are_friends`, `block_profile`, `can_view_resource`, `claim_ghost_profile`, `create_ghost_claim_code`, `create_ghost_profile`, `create_group`, `current_profile_id`, `delete_my_account`, `export_my_data`, `find_profile_by_username`, `get_my_profile`, `is_group_member`, `join_group_by_code`, `list_group_members`, `list_my_connections`, `request_friendship`, `share_group` |

- **WARN, aceptados:** son las RPC y helpers de `SCHEMA.md`. Cada una fija `search_path` y comprueba la identidad de quien llama; `anon` no puede ejecutarlas.
- **INFO, aceptado:** ningún rol de la API accede a esa tabla, así que no necesita políticas.

## Correcciones de la auditoría (migraciones 0002 y 0003)

| Hallazgo | Corrección |
|---|---|
| H1 | Generar o canjear un código, editar y borrar un fantasma exigen que quien lo creó siga en el grupo |
| H2 | Listado exacto de avisos, arriba |
| M1 | `alter default privileges revoke execute on functions from public`, **sin** `in schema public` |
| M2 | `list_group_members` enmascara nombre y avatar si hay bloqueo en cualquier sentido |
| Derivado de H1 | Expulsar a una persona cambia el `invite_code`, así que el código que conocía deja de servir (0003) |

En M1, la variante `in schema public` no tiene efecto: Postgres concede `EXECUTE` a `PUBLIC` de forma global y un `REVOKE` por esquema no lo anula. Comprobado: con ella, `anon` puede ejecutar una función recién creada.

Tras el merge, lanzar `supabase-keepalive.yml` a mano una vez: los `schedule` solo corren desde `main`.

## Comandos verificados (2026-12-21, Windows 11, Node 26.8.1, pnpm 12.30.1)

| Comando | Resultado |
|---|---|
| `pnpm install --frozen-lockfile` | OK |
| `pnpm typecheck` | OK, 0 errores y 0 avisos |
| `pnpm lint` | OK, 0 avisos |
| `pnpm test` | OK, 89 tests: core 44, ui-web 32, worker-proxy 12, RLS 1 |
| `pnpm build` | OK, incluido `wrangler deploy --dry-run` |
| `pnpm check:bundle` | OK, **24,94 KB gzip** de JS inicial (límite 60 KB) |

El test RLS se validó con cinco mutaciones de la 0001, siete de la 0002 y tres de la 0003; detectó todas.

## Prueba en navegador

Chromium contra un backend local que ejecuta las tres migraciones sobre PGlite. 34 comprobaciones correctas: registro, entrada y salida, persistencia de sesión, amistad, bloqueo, grupos, expulsión con cambio de código, perfil fantasma y reclamación, privacidad, exportación, borrado en cascada, lectura sin conexión, `oled` en `rgb(0, 0, 0)`, tema aplicado antes de `<body>`, sin scroll horizontal a 375 px y sin avisos de CSP.

No probado: Supabase Auth real, envío de correos, instalación de la PWA y el service worker.

## Limitaciones conocidas

- **Código de invitación.** No cambia cuando alguien sale por voluntad propia, y no hay botón para renovarlo a mano.
- **Fantasmas sin grupo.** Si se expulsa a un fantasma o se borra su grupo, quien lo creó ya no puede editarlo ni borrarlo; se elimina al borrar su cuenta.
- **Correos de confirmación.** El SMTP de serie de Supabase solo escribe a miembros de la organización y con un límite por hora muy bajo. Antes de invitar a nadie hay que configurar un SMTP propio o desactivar "Confirm email". Es una decisión del propietario.
- **Site URL.** El valor de serie, `http://localhost:3000`, coincide con `pnpm dev`. Al desplegar hay que cambiarlo en Auth.
- **Filtro parental.** Se guarda y sincroniza, pero aún no hay contenido que filtrar.
- **`frame-ancestors`.** No se puede fijar desde un `<meta>`; el hosting debe enviar esa cabecera.
- **GitHub** desactiva los workflows programados tras 60 días sin commits.

## Archivos

| Ruta | Contenido |
|---|---|
| `packages/core/src` | Constantes, esquemas Zod y regla de visibilidad |
| `packages/ui-web/src/lib` | Sesión, API, caché Dexie, preferencias, rutas y componentes |
| `packages/ui-web/src/modules` | `account`, `social`, `catalog`, `tinder`, `utilities` |
| `packages/ui-web/public/theme-init.js` | Tema previo al primer paint |
| `services/worker-proxy/src` | `/health`, CORS estricto y tipo `Env` |
| `supabase/migrations`, `supabase/tests` | Migraciones 0001 a 0003 y verificación RLS |
| `scripts/check-bundle.mjs` | Presupuesto de JS inicial |
| `.github/workflows` | `ci.yml` y `supabase-keepalive.yml` |
