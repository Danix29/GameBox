# PHASE STATUS

- **Fase actual:** 1 (catálogo, cross-play, bibliotecas, sincronización e importación)
- **Estado:** `READY_FOR_AUDIT` (2026-12-21). Migraciones 0001 a 0005 aplicadas y verificadas en la base viva.
- **BGG_TOKEN_STATUS:** `BGG_TOKEN_PENDING`. Solicitud no comercial "GameBox" enviada el 2026-12-21; estado en <https://boardgamegeek.com/applications>.
- **Rama:** `feat/phase-1-catalog-sync`. No se mergea a `main` sin `PASS` de la auditoría.
- **Fase 0:** cerrada. PR 1 mergeada el 2026-12-21 y `supabase-keepalive` ejecutado con éxito desde `main`.

## Alcance permitido

Lo descrito en `SCHEMA.md` como Fase 1. No hay recomendador, Tinder, historial, Elo, logros, APK, agente de PC ni utilitarios.

## Supabase

| Elemento | Estado |
|---|---|
| Migraciones 0001 a 0005 en Postgres embebido (PGlite) | `RLS_VERIFY_OK` en los tres ficheros de verificación |
| Migraciones en la BD viva | 0001 a 0005 (`phase1_custom_game_privacy`, 2026-12-21) |
| Test RLS en la BD viva | `RLS_VERIFY_OK` en `0002` y `0003` tras la 0005, y en `0001` tras la 0004 (la 0005 no toca la Fase 0); `rollback` comprobado, 0 filas salvo las 16 plataformas |
| Paridad con el repo | Mismo hash en 46 funciones, 18 políticas, 100 columnas con sus permisos, 89 restricciones, 36 índices, 9 triggers, las plataformas y el bucket |
| API con la clave anónima | Las 6 tablas nuevas y las RPC probadas, 401; `keepalive`, 200; el listado de portadas, vacío |

### Advisors en vivo (2026-12-21, tras la 0005)

| `name` | `level` | Entidades |
|---|---|---|
| `rls_enabled_no_policy` | INFO | `private.ghost_claim_codes` |
| `authenticated_security_definer_function_executable` | WARN | 28 funciones: las 19 de la Fase 0 y las 9 RPC nuevas (`admin_merge_games`, `admin_update_game`, `get_library_delta`, `list_profile_library`, `push_library_changes`, `save_game_translation`, `set_crossplay_matrix`, `upsert_canonical_game`, `upsert_canonical_games`) |
| `unused_index` | INFO (rendimiento) | 4 índices de la 0004: `games_normalized_title_idx`, `games_cover_idx`, `game_crossplay_platform_idx`, `user_library_items_platform_idx` |

- **WARN, aceptados:** son las RPC de `SCHEMA.md`. Cada una fija `search_path` y comprueba la identidad; las `admin_*` exigen además `is_admin`.
- **INFO de seguridad, aceptado:** ningún rol de la API accede a esa tabla.
- **INFO de rendimiento, esperados:** las tablas están vacías. Revisar cuando haya uso real.

El test RLS de la Fase 1 se validó con 26 mutaciones de la 0004. Detectó 24 a la primera; las otras dos (borrados visibles para amigos y `game_community_overrides` abierta) motivaron pruebas nuevas que ya las detectan.

## Correcciones de la autoauditoría (2026-12-21)

La hizo el mismo agente que escribió el código; no sustituye a la de Antigravity.

| Hallazgo | Causa raíz | Corrección |
|---|---|---|
| CRITICAL: un juego propio seguía visible tras ocultarlo o bloquear a alguien | Bastaba con *ver* un juego propio ajeno para añadirlo a una biblioteca o usarlo como juego base, y eso daba acceso permanente y lo extendía a terceros | Migración 0005: solo lo reutiliza quien lo creó. El importador y el editor aplican la misma regla (`canReuseGame`) |
| Relacionado: al retirar un juego de la estantería, el grupo seguía leyéndolo y podía recuperarlo | La política de `games` contaba los ítems borrados | Migración 0005 |
| HIGH: el importador no entendía varios textos de la propia app | Las etiquetas y las palabras del importador eran listas separadas, sin una prueba que las uniera | Listas completas y un test que recorre todas las etiquetas de `labels.ts` |

`0003_custom_game_privacy_verify.sql` se validó con 9 mutaciones de la 0005. Detecta 8; la novena, quitar el `revoke`, no cambia nada porque desde la 0002 las funciones nuevas nacen cerradas.

## Secretos del Worker

`gamebox-proxy` está desplegado en Cloudflare desde el 2026-12-21, con los secretos de Supabase y sin los de los proveedores. Probado en vivo: `/health`, 200; origen ajeno, 403; `/api/*` sin token o con uno mal formado, caducado o con firma falsa, 401. Falta probarlo con una sesión real. Wrangler se autorizó solo con `account:read`, `user:read` y `workers_scripts:write`.

Cada proveedor sin clave responde `503 PROVIDER_NOT_CONFIGURED` y la app lo explica.

| Secreto | Estado |
|---|---|
| `SUPABASE_URL`, `SUPABASE_ANON_KEY` | Cargados y aceptados por Supabase (2026-12-21) |
| `STEAM_API_KEY` | Pendiente |
| `IGDB_CLIENT_ID`, `IGDB_CLIENT_SECRET` | Pendientes |
| `DEEPL_API_KEY` | Pendiente |
| `BGG_BEARER_TOKEN` | `BGG_TOKEN_PENDING` |

Al publicar la web hay que añadir su dominio a `ALLOWED_ORIGINS` y definir `VITE_PROXY_URL` al compilar. En local ya está en `.env.local`.

## Comandos verificados (2026-12-21, Windows 11)

| Comando | Resultado |
|---|---|
| `pnpm typecheck` | OK, 0 errores y 0 avisos |
| `pnpm lint` | OK, 0 avisos |
| `pnpm test` | OK, 312 tests: core 114 (cobertura 100 %), worker-proxy 105, ui-web 90, RLS 3 |
| `pnpm build` | OK, incluido `wrangler deploy --dry-run` |
| `pnpm check:bundle` | OK, **26,27 KB gzip** de JS inicial (entrada 25,75 KB; límite 60 KB) |

### Chunks bajo demanda (gzip)

| Chunk | Tamaño | Se carga |
|---|---|---|
| `LibraryPage` | 1,11 KB | Al abrir Biblioteca |
| `LibraryShelves` | 7,69 KB | Con sesión iniciada |
| `GameDetail` | 6,16 KB | Al abrir un juego |
| `AddGames` | 5,99 KB | Al pulsar "Añadir juegos" |
| `GameEditor` (editor y compresor WebP) | 6,43 KB | Con "Añadir juegos" o al editar |
| `Modal` y proxy | 3,06 KB | Con cualquiera de los tres anteriores |
| `library-sync` | 2,33 KB | Con sesión iniciada |
| `library-api` (Dexie, Zod y supabase-js) | 112,21 KB | Al entrar en una cuenta |

## Prueba en navegador

Hecha antes de la 0005 y no repetida después. Chromium contra un backend local que ejecuta las migraciones 0001 a 0004 sobre PGlite, y el Worker real en `workerd`. Todas las comprobaciones correctas:

- Sin sesión no se descarga código del catálogo.
- Juego manual con portada: PNG de 2,1 MB reducido a un WebP de 55 KB.
- CSV con repetidos y filas vacías, JSON roto, Steam, BGG e IGDB; reimportar no duplica.
- Expansiones dentro de su juego base, búsqueda, filtros y filtro parental.
- Traducción bajo demanda una sola vez; se conserva al volver a abrir.
- Un amigo no ve los juegos privados ni las notas, y no puede editar. Otro miembro sí edita la estantería del grupo.
- Recarga sin conexión con portadas, alta sin conexión, aviso al cerrar sesión con cambios pendientes y envío automático al reconectar.
- Segundo dispositivo recibe altas y borrados. Cerrar sesión vacía el dispositivo.
- 1.500 juegos importados en 2,4 s; buscar entre 1.501 tarda unos 50 ms.
- Sin desbordamiento a 375 px, `oled`, modo avanzado, títulos con HTML mostrados como texto y ningún aviso de CSP.

**Con respuestas simuladas:** Steam, BGG, IGDB y DeepL, tanto en los tests como en el navegador. Ninguno se ha probado con su servicio real.

**No probado:** el registro y la subida de portadas contra Supabase Auth y Storage reales, Safari, Firefox y la instalación de la PWA.

## Limitaciones conocidas

- **Safari.** Puede no saber crear WebP desde un canvas. La app lo detecta y pide otro navegador; el resto funciona.
- **Límites del Worker.** El límite de peticiones se cuenta por ubicación de Cloudflare, y la caché y la cola de BGG, por instancia.
- **Expansiones que no se tienen.** Una expansión en «Lo quiero» o «Vendido o perdido» amplía los jugadores, la duración y la dificultad del juego base. Hay que decidirlo antes del recomendador (Fase 2).
- **Datos falsos en juegos compartidos.** Quien registra primero un identificador externo escribe la ficha; corregirla exige un admin.
- **Cuota de DeepL.** El límite es de 10 traducciones por minuto y persona, sin tope diario: una sola cuenta puede agotar la cuota mensual.
- **Portadas.** No hay máximo por persona. La app las borra antes de eliminar la cuenta; quien llame directamente a `delete_my_account` las deja en Storage.
- **Traducciones.** Gana la primera que se guarda. Cualquiera con sesión puede enviarla, y corregirla exige un admin.
- **Juegos compartidos incompletos.** Solo quien creó la ficha o un admin puede completarla. Si BGG falla al leer los detalles, quien importó puede repetir la importación.
- **Filtro parental.** Oculta PEGI 16 o más y edad mínima de 16 o más. Los juegos sin clasificar se muestran, y la interfaz lo dice.
- **Logo "Powered by BGG".** Hoy hay un enlace de texto. El logo oficial debe estar antes de activar el token (`CONTRACT.md`).
- **Portadas de BGG.** Su CDN no envía CORS, así que usan una caché aparte de 60 imágenes. Las de Steam e IGDB, 800.
- **Correos de confirmación.** El SMTP de serie de Supabase solo escribe a la organización. Hay que configurar otro o desactivar "Confirm email".
- **Site URL.** Sigue en `http://localhost:3000`; hay que cambiarla al desplegar.
- **Código de invitación.** No cambia cuando alguien sale por voluntad propia.
- **`frame-ancestors`.** Debe enviarla el hosting como cabecera.
- **GitHub** desactiva los workflows programados tras 60 días sin commits.

## Dependencias nuevas

`fast-xml-parser` (Worker, respuestas XML de BGG), `fake-indexeddb` y `@vitest/coverage-v8` (solo desarrollo).

## Archivos

| Ruta | Contenido |
|---|---|
| `packages/core/src` | Esquemas, visibilidad, cross-play, vista de biblioteca e importador |
| `packages/ui-web/src/lib` | Sesión, API, base local, sincronización, cliente del proxy |
| `packages/ui-web/src/modules/catalog` | Biblioteca, ficha, editor, importación y portadas |
| `packages/ui-web/build` | CSP y hosts de portadas |
| `services/worker-proxy/src` | Autenticación, límites, caché y proveedores |
| `supabase/migrations`, `supabase/tests` | Migraciones 0001 a 0005 y verificación RLS |
