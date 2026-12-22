# PHASE STATUS

- **Fase actual:** 4 (partidas sin conexión, Elo, préstamos, logros y avisos)
- **Estado:** `READY_FOR_AUDIT` (2026-12-22). Migraciones 0001 a 0008 aplicadas en la base viva.
- **BGG_TOKEN_STATUS:** `BGG_TOKEN_LOADED` (2026-12-22). Solicitud no comercial "GameBox" aprobada y token cargado en el Worker. Falta comprobar con una sesión real que BGG lo acepta.
- **WEB_PUSH_STATUS:** `NOT_DEPLOYED`. El código está completo y probado, pero la función no está desplegada ni tiene claves VAPID. Hasta entonces los avisos llegan dentro de la app.
- **Rama:** `feat/phase-4-stats-loans-achievements`. No se mergea a `main` sin `PASS` de la auditoría.
- **Fase 3:** cerrada. PR 6 mergeada (`2a308e1`). Los puntos `[M1]`, `[M2]`, `[L1]` y `[L2]` de su auditoría están corregidos en esta rama, con tests.
- **Fase 2:** cerrada. PR 3 y 4 mergeadas. La PR 5 solo renovó el README.
- **Fase 1:** cerrada. PR 2 mergeada el 2026-12-21 (`3fe178a`) por orden de quien dirige el proyecto; el repositorio no guarda un `PASS` escrito.
- **Fase 0:** cerrada. PR 1 mergeada el 2026-12-21.

## Alcance permitido

Lo descrito en `SCHEMA.md` como Fase 4. No hay APK, agente de PC, utilitarios ni party games.

## Decisiones de la Fase 4 que conviene auditar

- **Excepción de la clave de servicio.** `push-dispatch` usa `SUPABASE_SERVICE_ROLE_KEY`, que Supabase inyecta en su entorno. No se escribe en el repo, en `.env*` ni en GitHub Secrets. Solo llama a dos RPC. Motivo: leer las claves de los dispositivos de otras personas no puede estar al alcance de ninguna sesión. Está recogida en `CONTRACT.md`.
- **Quién puede llamar a `push-dispatch`.** Una sesión válida o un secreto de servidor de 32 caracteres o más. Una sesión solo pide que se envíe lo pendiente: no elige destinatarios ni texto, y la respuesta no da cifras.
- **Idempotencia.** `client_id` nace en el dispositivo y es único por autor. Si se pierde la respuesta, la repetición devuelve la misma partida sin duplicar Elo, logros ni avisos.
- **El Elo lo decide el servidor.** El cliente muestra el que recibe; una partida en cola aparece sin Elo.
- **Elo entre varios.** Por parejas, K = 32, repartido entre los rivales. Los invitados sin perfil no puntúan ni restan.
- **Privacidad de las partidas.** `private` es solo de quien la apuntó, aunque jugaran más personas. No deja rastro en Elo, medias ni avisos.
- **Quién puede aparecer.** Solo amistades y gente de grupos comunes. El resto entra como invitado con nombre.
- **Medias del grupo.** Sustituyen a los datos del catálogo a partir de 2 partidas y solo al elegir el grupo en el recomendador.
- **Vista familiar o competitiva.** Se abre según la densidad `simple` o `advanced` del perfil y se puede cambiar.
- **Logros.** 29 integrados y propios con reglas de datos cerradas, sin código. Editar o borrar partidas no los quita.
- **Préstamos.** Aprobar no mueve nada; entregar cambia la copia a `lent_out` y devolver restaura el estado anterior. El recomendador deja de proponerla mientras está fuera.
- **Avisos.** El canal en vivo solo dice que hay algo nuevo; el contenido se lee con RLS. El push va cifrado de extremo a extremo (RFC 8291).

## Rendimiento del motor

Media de 100 llamadas a `recommendGames` tras 100 de calentamiento, con 2.000 juegos (200 son expansiones), 6.000 copias y 6 personas. Portátil i7-14700HX.

| Caso | Sin carga | Con toda la batería en paralelo | Límite del test |
|---|---|---|---|
| Biblioteca mixta (1.800 candidatos, 1.100 resultados) | **2,38 ms** | 2,80 ms | 5 ms |
| Todo en línea, una copia por persona y sin filtros (1.800 resultados) | 4,21 ms | 4,62 ms | 10 ms |
| Unir bibliotecas (`buildRecommenderCandidates`) | 0,72-0,79 ms | 0,74-0,80 ms | sin límite |

- **Respecto a la Fase 3** (1,87-2,05 ms) la medición sube unas décimas. La máquina varía: en la Fase 3 el mismo código dio también 4,56-5,32 ms con el procesador a menos velocidad.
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
| Migraciones 0001 a 0008 en Postgres embebido (PGlite) | `RLS_VERIFY_OK` en los seis ficheros de verificación |
| Migraciones en la BD viva | 0001 a 0008 (`phase4_history_elo_loans_achievements`, versión `20261222150158`) |
| Test RLS en la BD viva | `0006` con `RLS_VERIFY_OK` tras la 0008, con `rollback` y 0 filas después. Los tres casos que añadió la prueba por mutación se ejecutaron en vivo aparte, con el mismo resultado. `0001` a `0005` no se han repetido en vivo tras la 0008; pasan en PGlite |
| Paridad con el repo | Mismo hash en 127 funciones (código y permisos), 31 políticas (3 en `realtime.messages`), 225 columnas con sus permisos, 178 restricciones, 80 índices, 26 triggers y los 29 logros integrados |
| Realtime en vivo | Un cliente sin sesión recibe `Unauthorized` al entrar a un canal privado |

**Particiones de Realtime.** Supabase crea cada día las particiones de `realtime.messages` cuando se conecta un cliente. Tras días sin uso, el primer aviso en vivo se pierde, sin que falle la operación. La bandeja no depende de él: se lee al abrir la app.

### Advisors en vivo (2026-12-22, tras la 0008)

| `name` | `level` | Entidades |
|---|---|---|
| `rls_enabled_no_policy` | INFO | 1: `private.ghost_claim_codes` |
| `authenticated_security_definer_function_executable` | WARN | 63: las 47 de las Fases 0 a 3 y las 16 RPC nuevas |
| `auth_leaked_password_protection` | WARN | 1: Auth |
| `unused_index` | INFO (rendimiento) | 20 al aplicar la 0008; 4 después de los tests RLS (`games_normalized_title_idx`, `games_cover_idx`, `game_crossplay_platform_idx`, `user_library_items_platform_idx`) |

- **WARN de funciones, aceptados:** son las RPC de `SCHEMA.md`. Cada una fija `search_path` y comprueba la identidad. `claim_push_notifications` y `settle_push_notifications` no salen porque ninguna sesión puede ejecutarlas.
- **WARN de contraseñas:** ajuste de Auth que Supabase solo ofrece en planes de pago.
- **INFO de seguridad, aceptado:** ningún rol de la API accede a esa tabla.
- **INFO de rendimiento, esperados:** las tablas están vacías.

## Pruebas por mutación

- `0006_phase4_rls_verify.sql`: de 53 mutaciones de la 0008 detectó 49 a la primera. Tres mostraron huecos del test, ya cubiertos: amistad pendiente, partida `friends` apuntada en un grupo y recordatorio repetido días después. La cuarta es equivalente: `rebuild_ratings` ya descarta las partidas privadas.
- Las de las Fases 2 y 3 están en el historial de este documento.

## Web Push: qué falta para activarlo

| Valor | Dónde va | Estado |
|---|---|---|
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (opcional) | Secretos de Edge Functions en Supabase | Pendientes |
| `PUSH_DISPATCH_SECRET` (32 caracteres o más) | Igual. Solo si se programa un envío periódico | Pendiente |
| `VITE_VAPID_PUBLIC_KEY` | `.env.local` y el build. Es pública | Pendiente |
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

Al publicar la web hay que añadir su dominio a `ALLOWED_ORIGINS` y definir `VITE_PROXY_URL` al compilar. En local ya está en `.env.local`.

## Comandos verificados (2026-12-22, Windows 11)

| Comando | Resultado |
|---|---|
| `pnpm typecheck` | OK, 0 errores y 0 avisos |
| `pnpm lint` | OK, 0 avisos |
| `pnpm test` | OK, **741 tests**: core 348 (cobertura 100 %) y 2 de velocidad, worker-proxy 105, ui-web 248, base de datos 38 (RLS 6, paridad con `core` 6, `push-dispatch` 26) |
| `pnpm build` | OK, incluido `wrangler deploy --dry-run` |
| `pnpm check:bundle` | OK, **28,91 KB gzip** de JS inicial (entrada 28,39 KB; límite 60 KB) |

### Chunks de la Fase 4 (bytes gzip)

| Chunk | JS | CSS | Se carga |
|---|---|---|---|
| `StatsPage` | 1.341 | | Al abrir Partidas |
| `Stats` | 2.736 | | Con sesión iniciada |
| `Overview` (resumen, gráficas y Elo) | 5.856 | 449 | Pestaña Resumen |
| `History` | 4.347 | 365 | Pestaña Historial |
| `PlayForm` | 5.748 | 288 | Al apuntar o editar una partida |
| `Loans` | 2.441 | | Pestaña Préstamos |
| `Achievements` | 3.415 | 241 | Pestaña Logros |
| `AchievementBuilder` | 2.751 | 213 | Al crear un logro |
| `Inbox` | 2.654 | 675 | Con sesión iniciada |
| `plays-db` (cola, réplica y Dexie de partidas) | 3.193 | | Con sesión iniciada |
| `activity` y `activity.svelte` | 1.683 y 576 | | Con sesión iniciada |
| `form`, `play-sessions`, `summary`, `play-draft` | 1.383, 1.269, 725 y 409 | | Con lo anterior |
| `Tabs`, `Rating`, `Medal` | 1.235, 755 y 352 | 314, 326 y 307 | Con lo anterior |
| `push` | 1.150 | | Al abrir Perfil o cerrar sesión |

`push-sw.js` ocupa 821 bytes y solo lo carga el service worker. Las gráficas son CSS y SVG propios.

## Prueba en navegador

Chromium a 375×667 y 1280×800, con dos cuentas en dos navegadores, contra un backend local: las migraciones 0001 a 0008 sobre PGlite y un servidor Realtime simulado que aplica las políticas reales. **60 comprobaciones, todas correctas:**

- **Sin conexión:** una partida apuntada sin red sobrevive a la recarga, se envía al volver y se puede editar antes. Con la respuesta perdida se envía dos veces y se escribe una; el Elo queda en 1016/984.
- **Historial conectado:** el recomendador baja lo recién jugado, también sin red, y la media del grupo (70 min) sustituye a la del catálogo.
- **Dos personas:** aviso en directo, opinión propia en una partida ajena, editar recalcula el Elo y borrar lo devuelve.
- **Préstamo completo:** pedir, aprobar, entregar (sale del recomendador), devolver (vuelve).
- **Logros:** saltan una vez. Uno propio se crea y se gana sin repetirse.
- **Avisos:** bandeja, marcar como leído, un canal por persona y ninguno abierto al salir.
- **Pantalla:** vistas familiar y competitiva, sin desplazamiento lateral a 375 px, temas `dark` y `oled`.
- **Consola:** 0 errores de la app y 0 avisos de CSP. Los de red los provoca la prueba al cortar la conexión.

Tras esa prueba solo ha cambiado la lista de llamadas que piden el envío push (`push-nudge.ts`): nombraba una RPC inexistente y el desempate de Tinder no pedía el envío. Lo cubre un test que la contrasta con las migraciones.

**No probado:** envío push real y activación en un navegador real, la Edge Function desplegada, dos cuentas contra el Supabase real, escrituras simultáneas en un Postgres con varias conexiones (PGlite solo tiene una), Safari, Firefox y la instalación de la PWA.

## Limitaciones conocidas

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

- `@types/node` (solo desarrollo, en la raíz): tipos para los tests de base de datos y de `push-dispatch`. No llega al bundle.

Web Push usa Web Crypto, sin librerías.

## Archivos

| Ruta | Contenido |
|---|---|
| `packages/core/src/{play-sessions,elo,profile-stats,achievements,loans,activity}.ts` | Dominio de la Fase 4 |
| `packages/core/src/recommender*.ts`, `tinder*.ts` | Motor y salas |
| `packages/ui-web/src/modules/stats` | Sección Partidas: resumen, historial, formulario, préstamos y logros |
| `packages/ui-web/src/modules/{catalog,account,tinder}` | Pedir prestado, panel de avisos y «Apuntar partida» |
| `packages/ui-web/src/lib` | Lo que comparten los módulos: réplica local, cola de partidas, avisos y push |
| `packages/ui-web/public/push-sw.js` | Muestra los avisos push |
| `supabase/functions/push-dispatch` | Envío de Web Push |
| `supabase/migrations`, `supabase/tests` | Migraciones 0001 a 0008, verificación RLS, paridad y tests de la función |
