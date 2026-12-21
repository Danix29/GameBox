# PHASE STATUS

- **Fase actual:** 0 (fundación)
- **Estado:** `READY_FOR_AUDIT` (2026-12-21).
- **BGG_TOKEN_STATUS:** `REQUESTED` (2026-12-21). Solicitud no comercial "GameBox", en estado *pending* en <https://boardgamegeek.com/applications>. BGG avisa de una semana o más de espera.
- **Rama:** `feat/phase-0-foundation`. No se mergea a `main` sin `PASS` de la auditoría.

## Alcance permitido

Monorepo, dominio puro, auth, perfil, amigos, grupos, perfiles fantasma, shell PWA, esqueleto del proxy, CI y keepalive. No se crean tablas ni lógica de las Fases 1-6.

## Supabase

| Elemento | Estado |
|---|---|
| Proyecto | `GameBox`, `eu-west-1`, Free Tier, activo |
| Claves | `.env.local` (ignorado) y GitHub Secrets `SUPABASE_URL` y `SUPABASE_ANON_KEY` |
| Migración en Postgres embebido (PGlite) | Aplicada; `RLS_VERIFY_OK` en cada `pnpm test` |
| Migración en la BD viva | Aplicada (`phase0_core_auth_social`, 2026-12-21) |
| Test RLS en la BD viva | `RLS_VERIFY_OK`; `rollback` comprobado, 0 usuarios y 0 perfiles |
| Paridad con el repo | Mismo hash en las 25 funciones y en todas las políticas |
| API con la clave anónima | `keepalive` responde `"ok"`; tablas y demás RPC, 401 |
| Avisos de rendimiento | 0 |
| Avisos de seguridad | 19 WARN y 1 INFO, todos esperados |

- **19 WARN:** funciones `SECURITY DEFINER` ejecutables por `authenticated`. Son las RPC y helpers de `SCHEMA.md`.
- **1 INFO:** `private.ghost_claim_codes` tiene RLS sin políticas. Es deliberado: ningún rol de la API accede a ella.

Tras el merge, lanzar `supabase-keepalive.yml` a mano una vez: los `schedule` solo corren desde `main`.

## Comandos verificados (2026-12-21, Windows 11, Node 26.8.1, pnpm 12.30.1)

| Comando | Resultado |
|---|---|
| `pnpm install --frozen-lockfile` | OK |
| `pnpm typecheck` | OK, 0 errores y 0 avisos |
| `pnpm lint` | OK, 0 avisos |
| `pnpm test` | OK, 89 tests: core 44, ui-web 32, worker-proxy 12, RLS 1 |
| `pnpm build` | OK, incluido `wrangler deploy --dry-run` |
| `pnpm check:bundle` | OK, **24,95 KB gzip** de JS inicial (límite 60 KB) |

El test RLS se validó con cinco mutaciones de la migración; detectó las cinco.

## Prueba en navegador

Chromium contra un backend local que ejecuta la migración real sobre PGlite. 28 comprobaciones correctas: registro, entrada y salida, persistencia de sesión, amistad, bloqueo, grupos, perfil fantasma y reclamación, privacidad, exportación, borrado en cascada, lectura sin conexión, `oled` en `rgb(0, 0, 0)`, tema aplicado antes de `<body>`, sin scroll horizontal a 375 px y sin avisos de CSP.

No probado: Supabase Auth real, envío de correos, instalación de la PWA y el service worker.

## Limitaciones conocidas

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
| `supabase/migrations`, `supabase/tests` | Migración 0001 y verificación RLS |
| `scripts/check-bundle.mjs` | Presupuesto de JS inicial |
| `.github/workflows` | `ci.yml` y `supabase-keepalive.yml` |
