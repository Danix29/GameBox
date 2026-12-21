# PHASE STATUS

- **Fase actual:** 2 (motor recomendador explicable y su interfaz)
- **Estado:** `READY_FOR_AUDIT` (2026-12-21). Migraciones 0001 a 0006 aplicadas en la base viva.
- **BGG_TOKEN_STATUS:** `BGG_TOKEN_LOADED` (2026-12-22). Solicitud no comercial "GameBox" aprobada y token cargado en el Worker. Falta comprobar con una sesión real que BGG lo acepta.
- **Rama:** `feat/phase-2-recommender`. No se mergea a `main` sin `PASS` de la auditoría.
- **Fase 1:** cerrada. PR 2 mergeada el 2026-12-21 (`3fe178a`) por orden de quien dirige el proyecto; el repositorio no guarda un `PASS` escrito.
- **Fase 0:** cerrada. PR 1 mergeada el 2026-12-21.

## Alcance permitido

Lo descrito en `SCHEMA.md` como Fase 2. No hay salas Tinder, historial de partidas, Elo, logros, APK, agente de PC, utilitarios ni party games.

## Rendimiento del motor

Media de 100 llamadas a `recommendGames` tras 100 de calentamiento, con 2.000 juegos (200 son expansiones), 6.000 copias y 6 personas. Portátil i7-14700HX.

| Caso | Media | Límite del test |
|---|---|---|
| Biblioteca mixta (1.800 candidatos, 1.100 resultados) | **2,04 ms** | 5 ms |
| Todo en línea, una copia por persona y sin filtros (1.800 resultados) | 3,58 ms | 10 ms |
| Unir bibliotecas (`buildRecommenderCandidates`) | 0,56-0,62 ms | sin límite |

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
| Migraciones 0001 a 0006 en Postgres embebido (PGlite) | `RLS_VERIFY_OK` en los cuatro ficheros de verificación |
| Migraciones en la BD viva | 0001 a 0006 (`phase2_recommender_helpers`, 2026-12-21) |
| Test RLS en la BD viva | `RLS_VERIFY_OK` en `0004` tras la 0006, con `rollback` y 0 filas después. `0001` a `0003` no se han repetido: la 0006 solo añade tres funciones |
| Paridad con el repo | Mismo hash en las 49 funciones (código y permisos) y en las 15 políticas de `public` |

### Advisors en vivo (2026-12-21, tras la 0006)

| `name` | `level` | Entidades |
|---|---|---|
| `rls_enabled_no_policy` | INFO | `private.ghost_claim_codes` |
| `authenticated_security_definer_function_executable` | WARN | 30 funciones: las 28 de las Fases 0 y 1, más `get_participants_recommender_meta` y `get_recommender_pool` |
| `unused_index` | INFO (rendimiento) | 4 índices de la 0004: `games_normalized_title_idx`, `games_cover_idx`, `game_crossplay_platform_idx`, `user_library_items_platform_idx` |

- **WARN, aceptados:** son las RPC de `SCHEMA.md`. Cada una fija `search_path` y comprueba la identidad.
- **INFO de seguridad, aceptado:** ningún rol de la API accede a esa tabla.
- **INFO de rendimiento, esperados:** las tablas están vacías.

## Pruebas por mutación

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

## Comandos verificados (2026-12-21, Windows 11)

| Comando | Resultado |
|---|---|
| `pnpm typecheck` | OK, 0 errores y 0 avisos |
| `pnpm lint` | OK, 0 avisos |
| `pnpm test` | OK, 441 tests: core 223 (cobertura 100 %) y 2 de velocidad, worker-proxy 105, ui-web 107, RLS 4 |
| `pnpm build` | OK, incluido `wrangler deploy --dry-run` |
| `pnpm check:bundle` | OK, **27,07 KB gzip** de JS inicial (entrada 26,55 KB; límite 60 KB) |

### Chunks del recomendador (gzip)

| Chunk | JS | CSS | Se carga |
|---|---|---|---|
| `RecommenderPage` | 1,17 KB | | Al abrir Recomendador |
| `Recommender` (incluye el motor) | 14,43 KB | 0,71 KB | Con sesión iniciada |
| `Tiebreak` (ruleta y descarte) | 2,96 KB | 0,58 KB | Al abrir «¿No os decidís?» |

Comparte con la biblioteca `library-api` (112,48 KB), `people` (3,11 KB) y `library-sync` (2,18 KB).

## Prueba en navegador

Chromium a 375 px y 1440 px, contra un backend local que ejecuta las migraciones 0001 a 0006 sobre PGlite. Todas las comprobaciones correctas:

- **Simple:** quién juega, invitados, tiempo y ánimo. Se conserva al recargar.
- **Avanzado:** filtro de mesa, fuera de rango al final, copias completas, modo rescate y desglose de puntos.
- **Privacidad:** los juegos privados o prestados no salen y ningún año de nacimiento llega a la pantalla.
- **Cross-play:** el aviso nombra a quien le falta la copia y la plataforma.
- **Sin conexión:** misma respuesta, otra combinación de personas y ruleta.
- **Desempate:** el puntero acaba sobre el ganador en cada giro, no repite el anterior, y el descarte se puede deshacer.
- **Consola:** 0 errores de la app y 0 avisos de CSP. Los únicos mensajes son los 7 fallos de red del paso sin conexión.
- **Animación:** solo `transform`. Mediana de 16,7 ms por fotograma en una pantalla de 60 Hz; 120 Hz no se ha podido medir. Con `prefers-reduced-motion` no gira.

**No probado:** la app contra Supabase real con dos cuentas, Safari, Firefox y la instalación de la PWA.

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

Ninguna en la Fase 2.

## Archivos

| Ruta | Contenido |
|---|---|
| `packages/core/src/recommender*.ts` | Motor, contratos y unión de bibliotecas |
| `packages/core/bench` | Prueba de velocidad |
| `packages/ui-web/src/modules/recommender` | Interfaz, desempate y carga de bibliotecas ajenas |
| `packages/ui-web/src/lib` | Lo que comparten catálogo y recomendador: portadas, ventanas, etiquetas, réplica local y personas |
| `supabase/migrations`, `supabase/tests` | Migraciones 0001 a 0006 y verificación RLS |
