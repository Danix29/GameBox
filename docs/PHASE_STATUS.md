# PHASE STATUS

- **Estado:** Fases 0 a 6 `COMPLETED` (2026-12-22). Migraciones 0001 a 0010 aplicadas en la base viva.
- **Versión:** `1.0.0` (`versionCode` 10000).
- **RELEASE_STATUS:** `NOT_PUBLISHED`. Faltan los secretos de firma de Android y la etiqueta `v1.0.0`: ver `NATIVE_RELEASES.md`.
- **PWA_STATUS:** `DEPLOYED` en https://danix29.github.io/GameBox/ (2026-12-22). Falta que se pueda registrar gente de fuera: pasos 4 y 5 de «Publicar la PWA».
- **BGG_TOKEN_STATUS:** `BGG_TOKEN_LOADED` (2026-12-22). Falta comprobar con una sesión real que BGG lo acepta.
- **WEB_PUSH_STATUS:** `NOT_DEPLOYED`. Hasta entonces los avisos llegan dentro de la app.

| Fase | Contenido | Estado | PR |
|---|---|---|---|
| 0 | Fundación | `COMPLETED` | 1 |
| 1 | Catálogo y sincronización | `COMPLETED` | 2 |
| 2 | Recomendador y activación de BGG | `COMPLETED` | 3 y 4 |
| 3 | Salas Tinder | `COMPLETED` | 6 |
| 4 | Historial, Elo y logros | `COMPLETED` | 7 |
| 5 | Apps de Android y Windows | `COMPLETED` | 8 (`aa0b2a9`) |
| 6 | Utilitarios, party games y quedadas | `COMPLETED`, con `PASS` de la auditoría | 9 (`ae92e7c`) |

## Preparación de la 1.0.0

PR 10 (`0ed7d16`) y rama `fix/large-text-navigation`. No añade funciones ni toca la base.

- **L2 de la auditoría de la Fase 6:** si falta la lista de plugins, o está rota, Android ya no se cierra al abrir. Lo anota y arranca solo con `GuardedUpdaterPlugin`, así que todavía puede recibir la versión que lo arregle (`PluginListTest.kt`).
- **La web funciona dentro de una carpeta.** `sw.js`, el manifiesto, los avisos y el correo de confirmación daban por hecho que estaba en la raíz del dominio.
- **`deploy-pwa.yml`** publica en GitHub Pages con cada cambio en `main`. Solo el trabajo que publica tiene permiso para hacerlo, y no ejecuta código del repo.
- **Orígenes:** `https://danix29.github.io` está en la lista del Worker y en el ejemplo de `push-dispatch`.
- **Menú con letra grande.** Android agranda el texto pero no las cajas, y «Biblioteca» salía cortada en un móvil real con la letra al 115 %. Los nombres se encogen juntos lo justo para caber (`fit-labels.ts`). Comprobado de 320 a 384 px y hasta el 200 %.

### Publicar la PWA

1. **Hecho.** En GitHub, **Settings > Pages > Source: GitHub Actions**.
2. **Hecho.** Secreto `PROXY_URL` en GitHub con la dirección del Worker. Es el mismo que usa `release.yml`. Sin él, la web funciona sin importaciones ni traducción.
3. **Hecho.** Volver a desplegar `gamebox-proxy` para que acepte el origen nuevo.
4. **Pendiente.** En Supabase, **Authentication > URL Configuration**: Site URL `https://danix29.github.io/GameBox/`.
5. **Pendiente.** En Supabase, un SMTP propio o desactivar «Confirm email»: el de serie solo escribe a la organización, y nadie más podría crear su cuenta.

Comprobado en la web publicada con Chromium: abre siete pantallas sin conexión, no da errores y llega al Worker. Sin probar en Safari de iPhone y Mac, ni con una sesión iniciada.

Probado también en un Galaxy S23 Ultra con Android 17, con un APK de pruebas: se instala, abre y llega a Supabase y al Worker.

**Lo que conviene saber:**
- **La dirección del Worker se ve en la web publicada y en las apps.** No está en el repositorio, pero el navegador la necesita. El Worker se protege con la sesión, el origen y los límites de uso, no por ser secreta.
- **Todas las webs de `danix29.github.io` comparten almacenamiento.** Otra página publicada en esa cuenta podría leer la sesión de GameBox: no hay que publicar ahí código ajeno. Un dominio propio lo evita.
- **GitHub Pages no permite cabeceras propias.** La CSP va en la página, y `frame-ancestors` no funciona desde ahí.

## Hallazgos de la Fase 5 corregidos en la Fase 6

| Hallazgo | Corrección | Test |
|---|---|---|
| L1: un enlace en `PS3_GAME` podía salir de la carpeta elegida | El escáner no sigue enlaces (`roms.rs`) | Rust, solo en Linux |
| L2: la biblioteca antigua de Hydra no tenía límites | Los mismos que la nueva (`hydra.rs`) | Rust |
| L3: la clave de WebView2 quedaba puesta tras la prueba de Windows | `release.yml` la quita al terminar | Revisión del workflow |
| M1: el plugin de actualización aceptaba cualquier dirección | `GuardedUpdaterPlugin` solo descarga de las releases de `Danix29/GameBox` | `ReleaseSourceTest.kt` |

## Decisiones que conviene auditar

- **El servidor reparte.** En una mesa con varios móviles, `deal_table_round` elige palabra y roles. Ni el anfitrión puede verlos, y nunca viajan por el canal.
- **El canal cambia cuando alguien sale.** Realtime solo comprueba el permiso al entrar. `channel_epoch` muda a los demás a un canal nuevo.
- **Pictionary no guarda nada.** Los trazos van por Broadcast y viven en memoria. En la prueba, el mensaje mayor ocupó 1.134 bytes y dibujar no hizo ninguna llamada a la base.
- **Hombres Lobo con varios móviles.** El anfitrión es el narrador, recibe los roles y no juega.
- **Packs de adultos.** Se bloquean con menores de 18, y el filtro parental los oculta. Sin año de nacimiento no se trata a nadie como menor.
- **Los juegos de la app están en el catálogo.** Así sirven en el recomendador, Tinder y Partidas sin que nadie tenga una copia. Solo una migración puede crearlos.
- **Tinder sin biblioteca.** Con los juegos de la app activados ya no hace falta tener ninguna. Cambia `save_tinder_settings`, de la Fase 4.
- **Dinero en céntimos enteros.** El céntimo que sobra se reparte y el total siempre cuadra. GameBox no mueve dinero.
- **Torneos.** Cualquier miembro apunta resultados. Si dos lo hacen a la vez, la segunda persona recibe un aviso y no pisa nada.
- **Quedadas sin grupo.** Se guardan solo en el dispositivo, sin cuenta.
- **0010 en vivo en dos partes.** Por su tamaño consta como `phase6_utilities_party_hangouts` y `phase6_utilities_party_hangouts_2`. El resultado es idéntico al del archivo del repo (ver Supabase).

## Qué se validó y dónde

En este ordenador no hay JDK 21, Rust ni MSVC: Kotlin y Rust se compilan en GitHub Actions.

| Parte | Local | CI |
|---|---|---|
| Lógica pura, interfaz, base de datos y servicios | Sí | `verify` |
| Kotlin: 28 tests, Lint, APK y permisos | | `android-verify` |
| Rust: `fmt`, `clippy -D warnings` y tests (54 en Linux, 51 en Windows) | | `desktop-verify` |

## Rendimiento del motor

Media de 100 llamadas a `recommendGames` tras 100 de calentamiento, con 2.000 juegos (200 son expansiones), 6.000 copias y 6 personas. Portátil i7-14700HX.

| Caso | Sin carga | Con toda la batería en paralelo | Límite del test |
|---|---|---|---|
| Biblioteca mixta (1.800 candidatos, 1.100 resultados) | **2,40 ms** | 2,52 ms | 5 ms |
| Todo en línea, una copia por persona y sin filtros (1.800 resultados) | 4,25 ms | 5,25 ms | 10 ms |
| Unir bibliotecas (`buildRecommenderCandidates`) | 0,74-0,76 ms | 0,72-0,80 ms | sin límite |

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
| Migraciones 0001 a 0010 en Postgres embebido (PGlite) | `RLS_VERIFY_OK` en los ocho ficheros de verificación |
| Migraciones en la BD viva | 0001 a 0010 |
| Test RLS en la BD viva | `0008` con `RLS_VERIFY_OK` tras la 0010, con `rollback` y 0 filas después. `0001` a `0007` no se han repetido en vivo tras la 0010; pasan en PGlite |
| Paridad con el repo | Mismo hash en 168 funciones (código y permisos), 41 políticas, 311 columnas con sus permisos, 244 restricciones, 115 índices, 39 triggers, 16 plataformas y el bucket. Las 3 políticas nuevas de `realtime.messages` no entran en ese hash: están en vivo y las comprueba el test `0008` |

**Ajuste hecho al probar en vivo:** `realtime.send` de Supabase añade un `id` aleatorio a cada mensaje. El test exigía un mensaje vacío y ahora exige que no lleve nada más que ese `id`.

### Advisors en vivo (2026-12-22, tras la 0010)

| `name` | `level` | Entidades |
|---|---|---|
| `rls_enabled_no_policy` | INFO | 1: `private.ghost_claim_codes` |
| `authenticated_security_definer_function_executable` | WARN | 79: las RPC de `SCHEMA.md` (63 antes; las 16 nuevas son de esta fase) |
| `auth_leaked_password_protection` | WARN | 1: Auth |
| `unused_index` | INFO (rendimiento) | 22: los 4 de antes y 18 de las tablas nuevas |

- **WARN de funciones, aceptados:** cada una fija `search_path` y comprueba la identidad. Ninguna la puede ejecutar `anon`.
- **WARN de contraseñas:** ajuste de Auth que Supabase solo ofrece en planes de pago.
- **INFO, aceptados:** ningún rol de la API accede a esa tabla, y los índices no se usan porque las tablas están vacías. Cubren claves foráneas.

## Web Push: qué falta para activarlo

| Valor | Dónde va | Estado |
|---|---|---|
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (opcional) | Secretos de Edge Functions en Supabase | Pendientes |
| `PUSH_DISPATCH_SECRET` (32 caracteres o más) | Igual. Solo si se programa un envío periódico | Pendiente |
| `VITE_VAPID_PUBLIC_KEY` | `.env.local` y el build. Es pública | Pendiente |
| `ALLOWED_ORIGINS`: el valor está en `supabase/functions/push-dispatch/.env.example` | Secretos de Edge Functions en Supabase | Pendiente |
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

**Redesplegado el 2026-12-22** (versión `294ee8f2-8451-43fb-b20d-ab49dbb7acd7`), sin leer ni tocar sus secretos. Comprobado en vivo: acepta `https://danix29.github.io`, `https://localhost`, `https://tauri.localhost` y `http://localhost:3000`; tres orígenes ajenos reciben `403`; `/api/*` sin sesión, `401`.

En local, `VITE_PROXY_URL` está en `.env.local`.

## Comandos verificados (2026-12-22, Windows 11)

| Comando | Resultado |
|---|---|
| `pnpm typecheck` | OK, 0 errores y 0 avisos |
| `pnpm lint` | OK, 0 avisos |
| `pnpm test` | OK, **1.179 tests**: core 653 (cobertura 100 %) y 2 de velocidad, worker-proxy 105, ui-web 339, base de datos, paridad y `push-dispatch` 80 |
| `pnpm build` | OK, incluido `wrangler deploy --dry-run` |
| `pnpm check:bundle` | OK, **30,07 KB gzip** de JS inicial (entrada 29,67 KB; límite 60 KB) |

Con los 28 de Kotlin y los 54 de Rust, **1.261 tests**.

### Chunks de la Fase 6 (KB gzip)

Cada uno se descarga al abrir su pantalla. `check:bundle` falla si alguno acaba en el arranque.

| Grupo | Chunks |
|---|---|
| Menú | `UtilitiesPage` 4,73 |
| Utilitarios | `Dice` 3,55 · `Score` 3,14 · `Clock` 2,92 · `Teams` 2,61 · `StartingPlayer` 2,45 · `Counters` 2,22 · `Notes` 2,04 · `LiveTool` 0,35 |
| Party games | `Party` 10,78 · `PackManager` 4,71 · `LiveParty` 4,04 · `CardGame` 3,23 · `DrawPad` 3,23 · `SecretGame` 3,10 · `WerewolfGame` 3,10 · `CodenamesGame` 2,50 · `LiveWerewolf` 1,95 · `WhoAmIGame` 1,62 |
| Diccionarios | `tabu` 2,38 · `impostor` 2,03 · `espia` 1,78 · `quien_soy` 1,27 · `mimica` 1,11 · `hombres_lobo` 1,00 · `pictionary` 0,86 · `codenames` 0,82 |
| Quedadas | `Tournaments` 4,39 · `Expenses` 4,21 · `Hangout` 3,20 · `Polls` 2,87 · `BringLists` 2,09 · `Raffle` 1,27 |

## Prueba en navegador

Chromium a 375×667 y 1280×800, con la base real en PGlite y un Realtime simulado que aplica las mismas políticas. Todas las comprobaciones finales, correctas:

- **Sin conexión ni cuenta:** las 24 pantallas, sin desplazamiento lateral. Los ocho juegos y los siete utilitarios en un móvil, y todo sigue ahí al recargar.
- **Selector de quién empieza:** tres dedos a la vez y un solo ganador.
- **Packs:** importar y exportar, un archivo roto explicado, y HTML escrito como texto en palabras, gastos y notas.
- **En vivo, de 2 a 4 navegadores:** marcador en ambos sentidos, recargas, reconexión y cierre de la mesa. Pictionary en cuatro pantallas a la vez.
- **Quedadas en grupo:** un pago hecho sin conexión sale al volver la red.
- **Recomendador y Tinder:** los juegos de la app salen elegidos y «Jugar ahora» los abre.
- **Al salir:** 0 canales abiertos.
- **OLED:** fondo, lienzo de Pictionary y selector de dedos en `rgb(0, 0, 0)`.
- **Consola:** 0 errores de la app y 0 avisos de CSP.

**Fallos encontrados jugando y corregidos (`7a234f8`):** el lienzo quedaba vacío al recargar a mitad de turno, el menú de escritorio no se quedaba fijo y Pictionary no cabía en un móvil pequeño.

**No probado:** mesas en vivo contra el Realtime real con dos cuentas reales; el APK de esta rama en un emulador, así que el bloqueo de M1 solo tiene sus tests; un móvil real (varios dedos, 120 Hz); Safari y Firefox; y lo pendiente de las Fases 4 y 5 (Web Push real, una actualización real y el inicio de sesión dentro de las apps).

## Limitaciones conocidas

- **Instalador de Windows sin firmar.** SmartScreen avisa la primera vez. Una firma de confianza es de pago.
- **Perder la clave de Android.** Obligaría a desinstalar la app para actualizarla.
- **Exportar los datos en Android.** El WebView no descarga archivos generados en la página; la app pide hacerlo desde un navegador.
- **Notificaciones en las apps.** No hay Web Push dentro de ellas: los avisos llegan a la campana.
- **Escritorio en macOS y Linux.** El código se prueba en Linux, pero solo se publica para Windows.
- **Web Push en iPhone.** Solo funciona con la app añadida a la pantalla de inicio (iOS 16.4 o posterior). El panel lo explica.
- **Marcadores en vivo.** Van por el canal, sin pasar por la base: quien está en la mesa podría enviar uno falso. Los roles y las palabras los reparte el servidor.
- **Reparto en un solo móvil.** Lo hace el propio dispositivo, como en cualquier juego de pasar el móvil.
- **Dibujo a medias.** Solo vive en memoria. Quien entra a mitad de turno lo recibe del móvil que dibuja; si ese móvil recarga la página, su dibujo empieza en blanco.
- **Mesa cerrada.** Al cerrarla el anfitrión, los invitados ven un aviso, y en su consola queda un error 400 de red: es la respuesta esperada de `get_live_table`.
- **Sorteos.** Se hacen en un dispositivo y no se guardan en la base.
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
- **Site URL.** Sigue en `http://localhost:3000`; hay que cambiarla al publicar la PWA.
- **Código de invitación.** No cambia cuando alguien sale por voluntad propia.
- **`frame-ancestors`.** Debe enviarla el hosting como cabecera.
- **GitHub** desactiva los workflows programados tras 60 días sin commits.

## Dependencias nuevas

Ninguna.

## Archivos

| Ruta | Contenido |
|---|---|
| `packages/core/src/table` | Dados, marcador, reloj, equipos, asientos y notas de deducción |
| `packages/core/src/party` | Reglas de los ocho juegos, packs y formato de los trazos |
| `packages/core/src/hangouts` | Gastos, torneos, votaciones, listas y sorteos |
| `packages/ui-web/src/lib/live` | Mesas en vivo: canal, réplica del estado y entrada por código |
| `packages/ui-web/src/modules/{utilities,party,hangouts}` | Pantallas, una por chunk |
| `supabase/migrations/0010_phase6_utilities_party_hangouts.sql` | Tablas, RPC, políticas y canales |
| `supabase/tests/0008_phase6_rls_verify.sql`, `parity-phase6.test.ts` | Verificación de permisos e igualdad con `core` |
