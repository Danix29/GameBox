# PHASE STATUS

- **Fase actual:** 3 (salas Tinder en vivo, en quedada y en un solo móvil)
- **Estado:** `READY_FOR_AUDIT` (2026-12-22). Migraciones 0001 a 0007 aplicadas en la base viva.
- **BGG_TOKEN_STATUS:** `BGG_TOKEN_LOADED` (2026-12-22). Solicitud no comercial "GameBox" aprobada y token cargado en el Worker. Falta comprobar con una sesión real que BGG lo acepta.
- **Rama:** `feat/phase-3-tinder-rooms`. No se mergea a `main` sin `PASS` de la auditoría.
- **Fase 2:** cerrada. PR 3 y 4 mergeadas en `main`. La PR 5 solo renovó el README.
- **Fase 1:** cerrada. PR 2 mergeada el 2026-12-21 (`3fe178a`) por orden de quien dirige el proyecto; el repositorio no guarda un `PASS` escrito.
- **Fase 0:** cerrada. PR 1 mergeada el 2026-12-21.

## Alcance permitido

Lo descrito en `SCHEMA.md` como Fase 3. No hay historial de partidas, Elo, logros, préstamos, avisos push, APK, agente de PC, utilitarios ni party games.

## Decisiones de las salas que conviene auditar

- **Bibliotecas.** Se eligen siempre a mano, en los tres modos, y no se recuerdan. El resto de la preparación sí.
- **Enlace para invitar.** Trae el código escrito, pero no entra solo: hay que pulsar «Entrar en la sala».
- **Mazo compartido.** Lo calcula el primer móvil que llega y lo valida el servidor. Todos ven el mismo orden.
- **Mayorías.** Match: el porcentaje elegido de las cuentas, redondeado hacia arriba. Filtros: más de la mitad de las cuentas; con la mitad en contra se rechaza.
- **Empate de matches.** Gana el de más puntos (sí 1, súper 2) y, si siguen empatados, el mejor situado en el mazo.
- **Desempate.** Las tres salidas las ve toda la sala; decide quien la creó.
- **Relajar filtros.** Afloja por orden (reglas, preparación, ánimo, tiempo de 30 en 30 min y copias), para en cuanto entra un juego y devuelve lo que no hacía falta. El ánimo solo puntúa, así que siempre vuelve. Nunca toca el filtro parental.
- **«Match» o «Hoy toca».** Lo primero solo si los votos llegan a la mayoría; lo segundo si lo elige el desempate.
- **Descripción de las propuestas.** La escribe cada móvil a partir del cambio real, no quien propone.
- **Sin conexión.** En una sala, los votos esperan en memoria y se envían al volver la red; si se cierra la app antes, se pierden. Un solo móvil no usa la red y guarda la partida en Dexie.
- **Sin canal en vivo.** La sala se relee cada 10 s hasta recuperarlo.

## Rendimiento del motor

Media de 100 llamadas a `recommendGames` tras 100 de calentamiento, con 2.000 juegos (200 son expansiones), 6.000 copias y 6 personas. Portátil i7-14700HX.

| Caso | Media | Límite del test |
|---|---|---|
| Biblioteca mixta (1.800 candidatos, 1.100 resultados) | **1,87-2,05 ms** | 5 ms |
| Todo en línea, una copia por persona y sin filtros (1.800 resultados) | 3,43-3,88 ms | 10 ms |
| Unir bibliotecas (`buildRecommenderCandidates`) | 0,77-0,88 ms | sin límite |

- **Cambio respecto a la Fase 2.** La fecha de la última partida se convierte una sola vez al unir bibliotecas (`lastPlayedMs`), no en cada cálculo.
- **Depende de la máquina.** El mismo código dio entre 4,56 y 5,32 ms en ese portátil mientras el procesador iba a menos velocidad. El test lo reintenta hasta 2 veces.
- **Medición aparte.** `vitest.speed.config.ts` no mide cobertura y carga los módulos sin la envoltura de Vitest, que multiplicaban el tiempo.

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

Las reglas de partidas están probadas, pero en la app todos los juegos figuran «Sin partidas apuntadas» hasta que exista el historial (Fase 4).

## Supabase

| Elemento | Estado |
|---|---|
| Migraciones 0001 a 0007 en Postgres embebido (PGlite) | `RLS_VERIFY_OK` en los cinco ficheros de verificación |
| Migraciones en la BD viva | 0001 a 0007 (`phase3_tinder_rooms`, 2026-12-22) |
| Test RLS en la BD viva | `RLS_VERIFY_OK` en `0005` y `0001` tras la 0007, con `rollback` y 0 filas después. `0002` a `0004` no se han repetido en vivo; pasan en PGlite con la 0007 aplicada |
| Paridad con el repo | Mismo hash en 88 funciones (código y permisos), 22 políticas (2 en `realtime.messages`), 141 columnas con sus permisos, 121 restricciones, 51 índices y 15 triggers |
| Realtime en vivo | Un cliente sin sesión recibe `Unauthorized` al entrar al canal privado de una sala |

**Particiones de Realtime.** `realtime.messages` está partida por días y Supabase crea las particiones cuando se conecta un cliente. Tras días sin uso, el primer intento da `MissingPartition` y los avisos no se guardan (`realtime.send` solo avisa, no falla). La app se recupera sola: el cliente reintenta a los pocos segundos y mientras tanto relee la sala. La primera pasada de `0005` en vivo falló por esto, porque nunca se había conectado nadie; ahora el test lo comprueba al empezar.

### Advisors en vivo (2026-12-22, tras la 0007)

| `name` | `level` | Entidades |
|---|---|---|
| `rls_enabled_no_policy` | INFO | `private.ghost_claim_codes` |
| `authenticated_security_definer_function_executable` | WARN | 47 funciones: las 30 de las Fases 0 a 2 y las 17 de la 0007 |
| `auth_leaked_password_protection` | WARN | Auth |
| `unused_index` | INFO (rendimiento) | 14 índices: los 4 de la 0004 y 10 de la 0007 |

- **WARN de funciones, aceptados:** son las RPC de `SCHEMA.md`. Cada una fija `search_path` y comprueba la identidad.
- **WARN de contraseñas, nuevo:** no viene de la migración. Es un ajuste de Auth que compara las contraseñas con filtraciones conocidas y Supabase solo lo ofrece en planes de pago.
- **INFO de seguridad, aceptado:** ningún rol de la API accede a esa tabla.
- **INFO de rendimiento, esperados:** las tablas están vacías.

## Pruebas por mutación

- `0005_phase3_rls_verify.sql`: de 34 mutaciones válidas de la 0007 detecta 32. Las otras dos no se pueden alcanzar: una carta vetada nunca vuelve al mazo, y salir del grupo ya borra a la persona de la sala.
- Lógica de las salas en `core`: 33 mutaciones, 32 detectadas. La restante es equivalente.
- `0004_phase2_rls_verify.sql`: detecta las 17 mutaciones válidas de la 0006.
- Motor: 25 mutaciones. Detectó 24 a la primera; la otra (el desempate por número de partidas) mostró un test flojo, ya corregido.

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
| `pnpm test` | OK, 581 tests: core 285 (cobertura 100 %) y 2 de velocidad, worker-proxy 105, ui-web 184, RLS 5 |
| `pnpm build` | OK, incluido `wrangler deploy --dry-run` |
| `pnpm check:bundle` | OK, **27,64 KB gzip** de JS inicial (entrada 27,11 KB; límite 60 KB) |

### Chunks de Tinder (gzip)

| Chunk | JS | CSS | Se carga |
|---|---|---|---|
| `TinderPage` | 1,20 KB | | Al abrir Tinder |
| `Tinder` (inicio y RPC de las salas) | 8,42 KB | 0,44 KB | Con sesión iniciada |
| `Setup` | 5,86 KB | | Al preparar una partida |
| `Room` (sala en línea y canal en vivo) | 8,39 KB | 0,51 KB | Al entrar en una sala |
| `PassAndPlay` | 2,55 KB | 0,12 KB | Al jugar en un solo móvil |
| `SoundButton` (cartas, gestos, audio y desempate) | 6,83 KB | 1,39 KB | Con cualquiera de los dos anteriores |

Comparte con el recomendador `shelf` (4,93 KB), `GuestForm` (3,12 KB) y `Roulette` (1,78 KB). `supabase` (115,92 KB, incluye Realtime) ya se cargaba con la sesión. El recomendador queda en `RecommenderPage` 1,34 KB, `Recommender` 7,48 KB y `Tiebreak` 1,73 KB.

## Prueba en navegador

Chromium a 375×667 y 1280×800, con dos cuentas en dos navegadores, contra un backend local: las migraciones 0001 a 0007 sobre PGlite y un servidor Realtime simulado que aplica las políticas reales al entrar al canal. Todas las comprobaciones correctas:

- **En vivo:** código y enlace, presencia, mismo mazo, gesto, teclado, propuesta aprobada que cambia el mazo, progreso y match en las dos pantallas. El progreso llegó en 61 ms y el veto en 140 ms, en local.
- **Quedada:** plazo, votos sin conexión que se envían al volver, recarga a medias y cambio del último voto.
- **Desempate:** las tres salidas. Relajar dice qué cede y solo saca la carta nueva; la ruleta termina la sala para todos.
- **Canal caído:** la sala sigue por relectura (9,7 s) y se reconecta sola.
- **Un solo móvil:** toda la partida sin red, incluidas la preparación, la recarga y las tres salidas.
- **Acceso:** una persona ajena no recibe el canal ni la presencia, y a quien se expulsa se le avisa. Al salir no queda ningún canal abierto.
- **Consola:** 0 errores de la app y 0 avisos de CSP. Los mensajes restantes los provoca la prueba: red cortada, canal caído y sala de la que se expulsa a alguien.
- **Animación:** el arrastre solo cambia `transform` y `opacity`. Con `prefers-reduced-motion` las cartas no vuelan. No se ha medido en una pantalla de 120 Hz ni en un móvil real.

La prueba destapó dos fallos, ya corregidos: una carta duplicada al deshacer y votar deprisa, y lecturas que seguían tras cerrar la sala.

**No probado:** la app con dos cuentas contra el Supabase real, dos votos simultáneos sobre un Postgres con varias conexiones (PGlite solo tiene una; el bloqueo de la sala se comprueba en el código), vibración en un móvil, Safari, Firefox y la instalación de la PWA.

## Limitaciones conocidas

- **Primera vez con conexión.** Sin red, las bibliotecas de amigos salen de la última copia guardada en el dispositivo.
- **Tramos de edad.** Límite descrito en `SCHEMA.md`: consultados durante años, delatan cuándo cambia alguien de tramo.
- **Medias del grupo.** `game_community_overrides` sigue vacía hasta la Fase 4; el motor ya la usa a partir de 2 partidas.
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

Ninguna en la Fase 3.

## Archivos

| Ruta | Contenido |
|---|---|
| `packages/core/src/recommender*.ts` | Motor, contratos y unión de bibliotecas |
| `packages/core/src/tinder*.ts` | Votos, mayorías, mazo, relajar filtros y partida en un solo móvil |
| `packages/core/bench` | Prueba de velocidad |
| `packages/ui-web/src/modules/recommender` | Interfaz del recomendador |
| `packages/ui-web/src/modules/tinder` | Salas, votación, desempate y un solo móvil |
| `packages/ui-web/src/lib` | Lo que comparten los módulos: portadas, filtros, ruleta, réplica local, personas y bibliotecas ajenas |
| `supabase/migrations`, `supabase/tests` | Migraciones 0001 a 0007 y verificación RLS |
