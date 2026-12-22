# PHASE STATUS

- **Fase actual:** 5 (apps nativas de Android y escritorio, escaneo local y actualizaciones)
- **Estado:** `READY_FOR_AUDIT` (2026-12-22). Migraciones 0001 a 0009 aplicadas en la base viva.
- **BGG_TOKEN_STATUS:** `BGG_TOKEN_LOADED` (2026-12-22). Falta comprobar con una sesión real que BGG lo acepta.
- **WEB_PUSH_STATUS:** `NOT_DEPLOYED`. Hasta entonces los avisos llegan dentro de la app.
- **RELEASE_STATUS:** `NOT_PUBLISHED`. El workflow está probado de principio a fin sin publicar. Falta la clave de firma de Android: ver `NATIVE_RELEASES.md`.
- **Rama:** `feat/phase-5-android-desktop` (PR 8). No se mergea a `main` sin `PASS` de la auditoría.
- **Fase 4:** cerrada. PR 7 mergeada (`55a7f82`). Los puntos `[M1]`, `[M2]`, `[L1]` y `[L2]` de su auditoría están corregidos en esta rama, con tests.
- **Fases 0 a 3:** cerradas (PR 1 a 6).

## Alcance permitido

Fase 5: apps nativas, escaneo local, centro de actualizaciones y publicación. No hay utilitarios ni party games.

## Hallazgos de la Fase 4 corregidos

| Hallazgo | Corrección | Test |
|---|---|---|
| M1: SSRF en `push-dispatch` | `buildPushRequest` solo acepta los servicios push de Google, Mozilla, Apple y Microsoft | `push-dispatch.test.ts` |
| L2: CORS abierto en `push-dispatch` | Solo responde a `ALLOWED_ORIGINS`; el resto recibe `403` | `push-dispatch.test.ts` |
| M2: fantasmas visibles tras salir del grupo | `profiles_select` y `get_activity` (0009) | `0007_phase5_hardening_verify.sql` |
| L1: borrar una cuenta cambiaba el Elo ajeno | `private.leave_history` (0009) | `0007_phase5_hardening_verify.sql` |

## Decisiones que conviene auditar

- **Cuarto permiso en Android.** `ACCESS_NETWORK_STATE` no estaba en el encargo. Es un permiso normal que exige WorkManager, con el que descarga `@capgo/capacitor-updater`. Los que esa librería añade de más se quitan en el manifiesto y CI compara la lista final del APK.
- **Un escaneo solo propone.** Lo dudoso sale desmarcado, y lo que falta en el dispositivo solo se enseña. Solo pasa a `installed` lo que constaba como `owned_digital`.
- **Apps dudosas.** Si alguien guarda una, queda como juego propio y su identificador no llega al catálogo compartido.
- **Desinstalados en Android.** Solo se señalan con «Mostrar también otras apps», cuando se ha leído la lista entera.
- **Rutas en escritorio.** Rust recuerda lo que se eligió en el diálogo del sistema y rechaza cualquier otra ruta, aunque la pida la página.
- **Hydra.** Se leen las versiones 3 a 5 (LevelDB, copiada antes a memoria) y las antiguas (SQLite, en solo lectura). Con Hydra abierto puede no dejar leerla, y la app lo dice.
- **Playnite.** Su base no se lee: hace falta exportarla a JSON o CSV.
- **Actualizaciones.** La interfaz se descarga sola en Android (capa 1) y el APK pasa por el instalador del sistema (capa 2). En escritorio se enlaza a la release y se enseña el SHA-256: el instalador no está firmado y no se ejecuta solo.
- **Arranque sano.** `notifyAppReady` se llama cuando ha cargado la primera pantalla, no antes. Si no llega en 10 segundos, vuelve la interfaz anterior.
- **Permiso de escritura en CI.** Solo el job `publish` de `release.yml` lo tiene.

## Qué se validó y dónde

En este ordenador hay JDK 17 y Android SDK, pero no JDK 21, Rust ni MSVC. Por eso Kotlin y Rust se compilan en GitHub Actions.

| Parte | Local | CI |
|---|---|---|
| Lógica pura, interfaz, base de datos y servicios | Sí | `verify` |
| Kotlin: 22 tests, Lint, APK y permisos | | `android-verify` |
| APK de CI en un emulador (Android 14) | Sí | |
| Rust: `fmt`, `clippy -D warnings` y tests (50 en Linux, 49 en Windows) | | `desktop-verify` |
| Publicación completa sin publicar: web, APK firmado con una clave de usar y tirar e instalador de Windows | Huellas comprobadas | `release.yml`, ejecución temporal |
| App de Windows abierta: interfaz, escáneres, comandos vetados y navegación (`scripts/smoke-desktop.mjs`) | Sí, compilada en CI | Sí, en `windows-latest` con los mismos comandos que `release.yml` |

**En el emulador:** la app abre en 1,1 s, confirma el arranque, distingue un juego de una app normal, y rechaza una dirección ajena y una huella mal formada.

**En un PC real:** la app compilada en CI lee las bibliotecas de Steam y Hydra que hay instaladas. No se ha guardado nada en ninguna cuenta.

## Rendimiento del motor

Media de 100 llamadas a `recommendGames` tras 100 de calentamiento, con 2.000 juegos (200 son expansiones), 6.000 copias y 6 personas. Portátil i7-14700HX.

| Caso | Sin carga | Con toda la batería en paralelo | Límite del test |
|---|---|---|---|
| Biblioteca mixta (1.800 candidatos, 1.100 resultados) | **2,38 ms** | 2,80 ms | 5 ms |
| Todo en línea, una copia por persona y sin filtros (1.800 resultados) | 4,21 ms | 4,62 ms | 10 ms |
| Unir bibliotecas (`buildRecommenderCandidates`) | 0,72-0,79 ms | 0,74-0,80 ms | sin límite |

- **El motor no ha cambiado en la Fase 5.** Son las cifras de la Fase 4; el test de velocidad sigue pasando.
- **Medición aparte.** `vitest.speed.config.ts` no mide cobertura y reintenta hasta 2 veces.

## Reglas del motor

| Regla | Puntos |
|---|---|
| Pasa los filtros | 15 |
| Sin partidas / una sola / repetido según nota | 35 (+5 en modo rescate) / 25 / de 10 a 22 |
| Nota media menor de 3 con dos partidas o más | -50 |
| Ánimo / número ideal / aprovecha el tiempo / se prepara rápido / alguien sabe las reglas | hasta 20 / 10 / hasta 7 / 3 / 5 |
| Jugado hace 48 h o menos / 7 días o menos | -25 / -10 |
| Edad o dificultad: reto dentro de la media / hasta la tolerancia / fuera de rango | -5 / -10 / -30 |
| Falta una copia compatible | -10, configurable |

Los positivos suman 100 y el resultado se limita a 0-100. Decisiones que conviene auditar:

- **Base de 15 puntos.** No venía en el encargo; sin ella el máximo sería 85.
- **Tolerancias.** 2 años y 0,5 de dificultad por encima de la media del grupo.
- **Datos desconocidos.** El juego pasa el filtro con un aviso (jugadores y duración). Un juego de un jugador sin máximo cuenta como de 1.
- **Copias.** Las estanterías de grupo no cubren la copia de nadie. Una biblioteca vacía o privada no genera aviso.
- **Privacidad en pantalla.** Mis juegos «Solo yo» solo entran si juego a solas.
- **Menores.** El filtro parental se activa si juega alguien de menos de 16 años y se puede quitar, con aviso. Añadir otro menor lo reactiva.

Desde la Fase 4 estas reglas usan el historial real: el recomendador lo lee del dispositivo, también sin conexión, y las salas Tinder lo reciben con lo que cada persona puede ver.

## Supabase

| Elemento | Estado |
|---|---|
| Migraciones 0001 a 0009 en Postgres embebido (PGlite) | `RLS_VERIFY_OK` en los siete ficheros de verificación |
| Migraciones en la BD viva | 0001 a 0009 (`phase5_hardening`, versión `20261222192513`) |
| Test RLS en la BD viva | `0007` con `RLS_VERIFY_OK` tras la 0009, con `rollback` y 0 filas después. `0001` a `0006` no se han repetido en vivo tras la 0009; pasan en PGlite |
| Paridad con el repo | Mismo hash en 129 funciones (código y permisos), 31 políticas, 225 columnas con sus permisos, 178 restricciones, 80 índices, 27 triggers y los 29 logros integrados |

### Advisors en vivo (2026-12-22, tras la 0009)

Los mismos que en la Fase 4: la 0009 no añade ninguno.

| `name` | `level` | Entidades |
|---|---|---|
| `rls_enabled_no_policy` | INFO | 1: `private.ghost_claim_codes` |
| `authenticated_security_definer_function_executable` | WARN | 63: las RPC de `SCHEMA.md` |
| `auth_leaked_password_protection` | WARN | 1: Auth |
| `unused_index` | INFO (rendimiento) | 4 (`games_normalized_title_idx`, `games_cover_idx`, `game_crossplay_platform_idx`, `user_library_items_platform_idx`) |

- **WARN de funciones, aceptados:** cada una fija `search_path` y comprueba la identidad.
- **WARN de contraseñas:** ajuste de Auth que Supabase solo ofrece en planes de pago.
- **INFO, aceptados:** ningún rol de la API accede a esa tabla, y los índices no se usan porque las tablas están vacías.

## Web Push: qué falta para activarlo

| Valor | Dónde va | Estado |
|---|---|---|
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (opcional) | Secretos de Edge Functions en Supabase | Pendientes |
| `PUSH_DISPATCH_SECRET` (32 caracteres o más) | Igual. Solo si se programa un envío periódico | Pendiente |
| `VITE_VAPID_PUBLIC_KEY` | `.env.local` y el build. Es pública | Pendiente |
| `ALLOWED_ORIGINS` (direcciones de la web, `https://localhost` y `https://tauri.localhost`, separadas por comas) | Igual | Pendiente |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | Los inyecta Supabase | No hay que hacer nada |

Sin las claves, la función responde `VAPID_NOT_CONFIGURED` y el panel de Perfil lo explica. Sin envío periódico, los avisos salen cuando alguien usa la app, incluidos los recordatorios de devolución.

## Secretos del Worker

`gamebox-proxy` está desplegado en Cloudflare desde el 2026-12-21, con los secretos de Supabase y, desde el 2026-12-22, el token de BGG. Probado en vivo: `/health`, 200; origen ajeno, 403; `/api/*` sin token o con uno mal formado, caducado o con firma falsa, 401. Falta probarlo con una sesión real. Wrangler se autorizó solo con `account:read`, `user:read` y `workers_scripts:write`.

Cada proveedor sin clave responde `503 PROVIDER_NOT_CONFIGURED` y la app lo explica.

| Secreto | Estado |
|---|---|
| `SUPABASE_URL`, `SUPABASE_ANON_KEY` | Cargados y aceptados por Supabase (2026-12-21) |
| `STEAM_API_KEY` | Pendiente |
| `IGDB_CLIENT_ID`, `IGDB_CLIENT_SECRET` | Pendientes |
| `DEEPL_API_KEY` | Pendiente |
| `BGG_BEARER_TOKEN` | Cargado (2026-12-22), sin probar contra BGG |

**Pendiente de desplegar:** `ALLOWED_ORIGINS` incluye ya las direcciones de las apps (`https://localhost` y `https://tauri.localhost`), pero el Worker en marcha es anterior. Hasta volver a desplegarlo, las importaciones y la traducción solo funcionan en la web.

Al publicar la web hay que añadir su dominio a `ALLOWED_ORIGINS` y definir `VITE_PROXY_URL` al compilar. En local ya está en `.env.local`.

## Comandos verificados (2026-12-22, Windows 11)

| Comando | Resultado |
|---|---|
| `pnpm typecheck` | OK, 0 errores y 0 avisos |
| `pnpm lint` | OK, 0 avisos |
| `pnpm test` | OK, **947 tests**: core 496 (cobertura 100 %) y 2 de velocidad, worker-proxy 105, ui-web 272, base de datos y `push-dispatch` 72 |
| `pnpm build` | OK, incluido `wrangler deploy --dry-run` |
| `pnpm check:bundle` | OK, **29,29 KB gzip** de JS inicial (entrada 28,89 KB; límite 60 KB) |

Con los 22 de Kotlin y los 50 de Rust, 1.019 tests.

### Chunks de la Fase 5 (bytes gzip)

| Chunk | JS | Se carga |
|---|---|---|
| `DevicesPage` | 1.476 | Al abrir Dispositivos |
| `importer` (antes dentro de Biblioteca) | 2.302 | Al importar o escanear |
| `native/NativeDevices` (escaneo y actualizaciones) | 9.417 | Solo en las apps |
| `native/dist` (`@capacitor/core`) | 2.964 | Solo en Android |
| `native/updates` | 2.529 | Solo en las apps |
| `native/shell` | 904 | Solo en las apps |
| `native/core` (`@tauri-apps/api`) | 124 | Solo en escritorio |

## Prueba en navegador

Chromium a 384×824 y 1280×800, con la base real en PGlite y los puentes de Capacitor y Tauri simulados. **45 comprobaciones, todas correctas:**

- **Web:** 0 peticiones a `assets/native/`, 0 archivos nativos guardados sin conexión, service worker activo, y la página abre sin red.
- **Android:** escanear, desmarcar, ver otras apps, guardar y comprobar en el servidor. Actualización con progreso, aplicada al terminar. Sin service worker.
- **Escritorio:** cada estado de una fuente, carpeta de ROMs, guardar tres cambios y volver a escanear sin que proponga nada. Los ajustes sobreviven a la recarga.
- **Consola:** 0 errores de la app y 0 avisos de CSP.

**No probado:** un Samsung S23 Ultra real, 120 Hz, una actualización real de principio a fin (no hay ninguna release publicada), las bibliotecas reales de Epic y Playnite, iniciar sesión dentro de las apps contra el Supabase real, y lo pendiente de la Fase 4 (Web Push real, Safari y Firefox).

## Limitaciones conocidas

- **Instalador de Windows sin firmar.** SmartScreen avisa la primera vez. Una firma de confianza es de pago.
- **Perder la clave de Android.** Obligaría a desinstalar la app para actualizarla.
- **Exportar los datos en Android.** El WebView no descarga archivos generados en la página; la app pide hacerlo desde un navegador.
- **Notificaciones en las apps.** No hay Web Push dentro de ellas: los avisos llegan a la campana.
- **Escritorio en macOS y Linux.** El código se prueba en Linux, pero solo se publica para Windows.
- **Web Push en iPhone.** Solo funciona con la app añadida a la pantalla de inicio (iOS 16.4 o posterior). El panel lo explica.
- **Las partidas no se confirman.** Quien apunta escribe el resultado de todos. El Elo vale entre gente de confianza.
- **Medias del grupo.** Incluyen partidas `friends` apuntadas en el grupo aunque algún miembro no pueda verlas. Solo muestra la media, no la partida.
- **Límite diario.** 300 partidas al día por persona. Las que sobren esperan en la cola.
- **Primera vez con conexión.** Sin red, las bibliotecas de amigos salen de la última copia guardada en el dispositivo.
- **Tramos de edad.** Límite descrito en `SCHEMA.md`: consultados durante años, delatan cuándo cambia alguien de tramo.
- **Safari.** Puede no saber crear WebP desde un canvas. La app lo detecta y pide otro navegador; el resto funciona.
- **Límites del Worker.** El límite de peticiones se cuenta por ubicación de Cloudflare, y la caché y la cola de BGG, por instancia.
- **Datos falsos en juegos compartidos.** Quien registra primero un identificador externo escribe la ficha; corregirla exige un admin.
- **Cuota de DeepL.** El límite es de 10 traducciones por minuto y persona, sin tope diario: una sola cuenta puede agotar la cuota mensual.
- **Portadas.** No hay máximo por persona. La app las borra antes de eliminar la cuenta; quien llame directamente a `delete_my_account` las deja en Storage.
- **Traducciones.** Gana la primera que se guarda. Cualquiera con sesión puede enviarla, y corregirla exige un admin.
- **Juegos compartidos incompletos.** Solo quien creó la ficha o un admin puede completarla. Si BGG falla al leer los detalles, quien importó puede repetir la importación.
- **Filtro parental.** Oculta PEGI 16 o más y edad mínima de 16 o más. Los juegos sin clasificar se muestran, y la interfaz lo dice.
- **Datos de BGG.** El logo oficial está en la ficha y en la importación. Sus condiciones prohíben modificar los datos: falta aclarar con BGG si traducir las descripciones cuenta como modificarlas.
- **Portadas de BGG.** Su CDN no envía CORS, así que usan una caché aparte de 60 imágenes. Las de Steam e IGDB, 800.
- **Correos de confirmación.** El SMTP de serie de Supabase solo escribe a la organización. Hay que configurar otro o desactivar "Confirm email".
- **Site URL.** Sigue en `http://localhost:3000`; hay que cambiarla al desplegar.
- **Código de invitación.** No cambia cuando alguien sale por voluntad propia.
- **`frame-ancestors`.** Debe enviarla el hosting como cabecera.
- **GitHub** desactiva los workflows programados tras 60 días sin commits.

## Dependencias nuevas

| Dependencia | Dónde | Para qué |
|---|---|---|
| `@capacitor/core`, `@capacitor/android`, `@capacitor/cli` 7 | `apps/android`, `ui-web` (solo el núcleo) | App de Android |
| `@capgo/capacitor-updater` 7 | `apps/android`; en `ui-web`, solo los tipos | Actualizar la interfaz, sin sus servidores |
| `@tauri-apps/api`, `@tauri-apps/cli` 2 | `ui-web`, `apps/desktop-agent` | App de escritorio |
| Crates de `Cargo.toml` | `apps/desktop-agent` | Tauri, diálogos, lectura de LevelDB, SQLite y CSV, y descarga del manifest |

## Archivos

| Ruta | Contenido |
|---|---|
| `packages/core/src/{local-scan,rom-names,updates}.ts` | Comparar un escaneo, limpiar nombres de ROMs y decidir actualizaciones |
| `packages/ui-web/src/lib/native` | Puente con Capacitor y Tauri |
| `packages/ui-web/src/modules/devices` | Pantalla Dispositivos |
| `apps/android` | Proyecto de Capacitor 7: `AppScanner`, `AppUpdater` y barras del sistema en Kotlin |
| `apps/desktop-agent/src-tauri/src/scanners` | Steam, Epic, Hydra, Playnite y ROMs en Rust |
| `.github/workflows/{android,desktop,release}.yml` | CI nativa y publicación |
| `scripts/{release-manifest,smoke-desktop}.mjs` | Manifest con huellas y prueba de la app de Windows |
| `supabase/migrations/0009_phase5_hardening.sql` | Correcciones M2 y L1 |
