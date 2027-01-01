# PHASE STATUS

- **Estado:** Fases 0 a 7 `COMPLETED` (2026-12-23). Migraciones 0001 a 0012 aplicadas en la base viva.
- **Versión:** `1.3.0` (`versionCode` 10300). `minNativeVersion` sigue en 1.2.0: no hay cambios en Kotlin ni en Rust, así que Android solo descarga la interfaz.
- **RELEASE_STATUS:** `v1.3.0` publicada el 2027-01-01 con sus seis archivos (PR 26, `a5259fc`), firmada con la clave `05ff02e2c4aa5f53`. Comprobada en un S23 Ultra: **primera actualización completa con firma ML-DSA-65**, de la 1.2.0 a la 1.3.0, desde la propia aplicación y sin APK. Conserva la sesión y la biblioteca y sigue en la 1.3.0 después de cerrarla del todo. Las aplicaciones llevan dentro las claves públicas `05ff02e2c4aa5f53` y `90d2052a8bd4e261`. En Windows 11, la 1.2.0 acepta la firma, avisa y abre la descarga; el instalador de la 1.3.0 desinstala la anterior y conserva los datos del dispositivo (probado sin iniciar sesión).
- **PWA_STATUS:** `DEPLOYED` en https://danix29.github.io/GameBox/ (2026-12-22).
- **BGG_TOKEN_STATUS:** `BGG_TOKEN_LOADED` (2026-12-22). Probado con una sesión real: 92 copias importadas con sus datos de BGG.
- **WEB_PUSH_STATUS:** `NOT_DEPLOYED`. Hasta entonces los avisos llegan dentro de la app.

| Fase | Contenido | Estado | PR |
|---|---|---|---|
| 0 | Fundación | `COMPLETED` | 1 |
| 1 | Catálogo y sincronización | `COMPLETED` | 2 |
| 2 | Recomendador y activación de BGG | `COMPLETED` | 3 y 4 |
| 3 | Salas Tinder | `COMPLETED` | 6 |
| 4 | Historial, Elo y logros | `COMPLETED` | 7 |
| 5 | Apps de Android y Windows | `COMPLETED` | 8 (`8d66c3b`) |
| 6 | Utilitarios, party games y quedadas | `COMPLETED`, con `PASS` de la auditoría | 9 (`39bbfe5`) |
| Rediseño | «La caja G», morado y tres temas | Mergeado, pendiente de auditoría | 12 (`f71a44f`) |
| 7 | Escáner por foto y música de cada juego | `COMPLETED`, con `PASS` de la auditoría | 13 (`62d371f`) |
| 1.2.0 | Actualizaciones firmadas con ML-DSA-65 | Publicada, pendiente de auditoría | 21 (`15d512c`) |
| 1.3.0 | Diez temas nuevos y buscador de juegos de mesa | Publicada, pendiente de auditoría | 24 (`cdfee78`), 25 (`eda8ee3`) y 26 (`a5259fc`) |

## 1.2.0: actualizaciones con firma poscuántica

- `ota-manifest.sig` firma `ota-manifest.json` con **ML-DSA-65 (FIPS 204)** y el contexto `gamebox-ota-v1`. El manifiesto no cambia, para que las versiones anteriores puedan actualizarse.
- Lo comprueban Kotlin y Rust, y otra vez la página. Kotlin solo descarga lo que está en el manifiesto firmado.
- La clave privada nunca está en GitHub: `release.yml` deja un borrador y se firma y publica desde el ordenador de quien dirige el proyecto.
- Los tres lenguajes pasan los mismos 38 casos (`fixtures/pqc-ota-vectors.json`) y dan la misma firma byte a byte.

### Decisiones que conviene auditar

- **Firma en un archivo aparte.** Un campo nuevo en el manifiesto lo rechazarían las versiones 1.1.1 y anteriores, que se quedarían sin actualizar para siempre.
- **El salto a la 1.2.0 no va firmado para quien viene de antes.** Esas aplicaciones no conocen ninguna clave: se fían del SHA-256 y, en Android, de la firma del APK. La protección empieza con la 1.2.0 instalada.
- **Solo ML-DSA-65, sin Ed25519 al lado.** Una sola primitiva que mantener en tres lenguajes. El APK lleva además su firma clásica de Android.
- **R8 activado en Android.** Solo recorta BouncyCastle, que entero añadiría unos 7 MB; el resto se conserva sin tocar. El APK pasa de 4,8 a 5,4 MB.
- **`minNativeVersion` sube a 1.2.0.** Las aplicaciones anteriores no entregan la firma a la página, así que piden el APK.

## 1.3.0: diez temas y buscador de juegos de mesa

**Buscar juego de mesa** (Biblioteca > Añadir juegos). Hasta ahora solo se podía buscar por nombre un videojuego: IGDB no tiene juegos de mesa, y «Catan Big Box» no salía. Ahora se busca en BGG con la ruta que ya usaba el escáner.
- Cada resultado dice su año y si es una expansión, para distinguir las ediciones que se llaman igual.
- Los nombres salen primero y las portadas después, con una sola petición: BGG pide unos cinco segundos entre una y otra.
- Si BGG no da los detalles, el juego entra con su nombre y la app lo avisa.
- Al buscar, el teclado del móvil se cierra: antes tapaba los resultados, también en los videojuegos y en el escáner.
- Comprobado en un S23 Ultra con un APK firmado de esta rama: buscar, añadir, ver la ficha y quitar, con los datos de antes intactos. También el escáner de juegos instalados, que faltaba por ver en la 1.2.0.

**Once temas** (Perfil > Preferencias > Tema). Editorial sigue siendo el de serie; los otros diez son Estantería, Mano de cartas, Cartelera, Archipiélago, Piezas, Cristal, Vitrina, Risografía, Cartucho y Merienda. Todos se ven en claro, en oscuro con negro puro y en automático.
- Cada tema es una hoja que cambia variables, y seis traen además una vista propia de la biblioteca. Se descarga solo el elegido: el arranque pasa de 35,8 a 36,9 KB.
- El tema es de cada dispositivo. Sin conexión sigue puesto, con sus letras y su madera, y se puede cambiar a otro: uno nuevo sale con la letra de serie hasta que vuelva la red. Si no se puede abrir, la app lo dice y se queda como estaba.
- **Estantería** es un mueble con sus cajas: madera de roble de día y de nogal de noche, lomos con el borde de su propia portada, esquinas gastadas, pilas, cajas apoyadas y de frente, y placas de latón. El tamaño de cada caja sale de su duración, su dificultad y sus jugadores. Al abrir un juego, su caja gira y se puede arrastrar.
- La madera y el desgaste los genera un programa: no hay fotografías de terceros.
- `skins.test.ts` comprueba el contraste AA de cada tema y `check:bundle` que ninguno entre en la carga inicial.
- Comprobado en el Chrome de un S23 Ultra con la versión compilada: los once temas, el cambio de tema con el dedo, el modo oscuro, el desplazamiento y el arrastre de la caja. Ya con la 1.3.0, también dentro de la aplicación: los once temas, abrir una caja, el tema después de cerrarla del todo y el buscador de juegos de mesa.

## Fase 7

**Escáner de estanterías** (Biblioteca > Añadir juegos > Escanear con foto)
- De una a varias fotos, de la cámara o la galería. Se reducen en el dispositivo a WebP antes de salir.
- Gemini lee los títulos, `packages/core` los cruza con BGG o IGDB, y cada caja sale en una tarjeta para confirmar, corregir o descartar.
- Solo vienen marcadas las de confianza alta. Lo que ya se tiene se omite.

**Banda sonora de cada juego**
- Listas propias, de grupo y una compartida que se busca una vez en YouTube y sirve a todos.
- Mini-reproductor que sigue sonando al cambiar de pantalla. Se abre desde la ficha, los utilitarios, los party games y ¡Match!
- Enlaces a Spotify, YouTube Music y Melodice, y editor con orden, búsqueda y enlaces pegados.

**Biblioteca en el móvil:** cabecera, filtros y tarjetas ajustados para 375 px con la letra al 115 %.

### Decisiones que conviene auditar

- **YouTube sin su script.** La API oficial de iframe obligaría a abrir `script-src` a un tercero. Se usa `postMessage` directamente, con el mismo protocolo que ese script. No está documentado: si YouTube lo cambia, el vídeo se seguirá viendo con sus propios mandos, pero no los de GameBox ni el paso automático a la siguiente.
- **El reproductor cambia de sitio dentro del DOM.** Un diálogo modal deja inerte todo lo demás, así que tapaba el vídeo. `dock.ts` lo mueve al diálogo con `moveBefore`, que no recarga el iframe. En navegadores sin `moveBefore` se queda detrás hasta cerrar el diálogo.
- **La cuota se apunta antes de llamar a Gemini.** Si la llamada falla, el escaneo cuenta. Al revés, varias peticiones a la vez se saltarían el límite.
- **`keepalive` ahora borra.** Es `SECURITY DEFINER`, la ejecuta `anon` y solo elimina listas compartidas ya caducadas. No admite argumentos y responde siempre `ok`.
- **La primera lista compartida se queda.** Evita que alguien pise la de otra persona, pero también conserva una mala hasta que caduca o la borra un admin.
- **Mayores de 18.** Se aplica en la base con el año de nacimiento. Sin ese dato no se trata a nadie como menor, igual que en los packs de adultos. Una cuenta de menor no puede cambiar ese año (`0012`).

### Condiciones de los proveedores

| Proveedor | Qué exige | Efecto |
|---|---|---|
| Gemini | Nivel de pago si la app se ofrece a otras personas en el Espacio Económico Europeo, y 18 años o más | **Decisión pendiente** de quien dirige el proyecto antes de abrir el escáner a más gente con una clave gratuita |
| YouTube Data API | 100 búsquedas al día por proyecto. Datos guardados 30 días como máximo. Reproductor visible | Caché compartida de 25 días y límite de 10 búsquedas por minuto |
| Spotify | Sin sesión, 30 segundos por canción | El reproductor incrustado depende de la sesión del navegador; «Abrir en Spotify» usa la app |

## Versión 1.1.1

Solo optimización: [MEJORAS_1.1.1.md](MEJORAS_1.1.1.md). No toca la base. El Worker se desplegó el 2026-12-24, después del merge. Conviene auditar:

- **`auth-js` recortado al compilar** (`build/slim-auth.ts`): passkeys y carteras cripto se sustituyen por un módulo vacío. `test/build.test.ts` avisa si una versión nueva mueve esos archivos.
- **`lib/supabase.ts`** monta el cliente con las piezas de Supabase. Tiempo real y almacenamiento llegan con `import()`: sin conexión y sin haberlos usado antes, fallan y se reintentan.
- **Los `fields` de YouTube e IGDB** reducen la respuesta. Probados en producción con una búsqueda real en cada uno, y también la búsqueda y las fichas de BGG. Gemini, Steam y Spotify, solo con respuestas simuladas.
- **La CI prueba con Node 22**, la versión mínima. Un equipo con una más nueva no detecta funciones que ahí faltan: así se coló `Uint8Array.toBase64`, corregido antes del merge.
- **Índices de la base:** Supabase avisa de cuatro sin usar y de una clave foránea sin índice en `private.daily_usage`. Se dejan: con tan pocas filas, que no se usen no demuestra que sobren.

## Versión 1.1.0

La lista completa está en [MEJORAS_1.1.0.md](MEJORAS_1.1.0.md). No toca la base ni el Worker. Conviene auditar:

- **`connect-src` de la web** admite además `https://api.github.com/repos/Danix29/GameBox/releases/latest`, para saber cuál es la última versión. Solo se ofrecen archivos cuya dirección pasa la misma regla que las actualizaciones (`findDownloads`). Si GitHub no responde, el enlace lleva a la página de la versión.
- **La partida a medio apuntar** se guarda en `sessionStorage`, por cuenta, y se borra al guardarla o al cerrar la pestaña.
- **`check:bundle`** falla si una página de la web acaba en la carpeta de código nativo, porque no se podría abrir sin conexión.
- **Volver a la app** solo pide datos si hace más de un minuto de la última vez (`library-sync.svelte.ts`). Los avisos siguen llegando al momento por el canal en vivo. Lo cambiado en otro aparato propio puede no verse si se mira antes de ese minuto; «Sincronizar ahora» lo trae.
- **El enlace de amistad** (`#/grupos?amigo=usuario`) solo escribe el usuario en el campo, y solo si tiene forma de usuario. Enviar la solicitud sigue siendo cosa de quien lo abre.
- **«Borrar las portadas guardadas»** vacía las cachés de imágenes. No toca la base local ni la cuenta.
- **Los CSV** protegen las celdas que una hoja de cálculo leería como fórmula.

## Versión 1.0.1

- **La web ya no se queda a medias al actualizarse.** Una versión nueva borra los archivos de la anterior, y una página abierta los seguía pidiendo: las fichas no se abrían. Ahora se recarga sola si nadie la ha tocado, o cuando le falta un archivo, como mucho una vez por minuto (`service-worker.ts`).
- **«Atrás» en Android** cerraba la app desde cualquier pantalla. Ahora cierra lo que esté abierto encima, vuelve a la pantalla anterior o manda la app al fondo (`MainActivity.kt` y `back.ts`).
- **Música:** ya no elige tutoriales (PR 15). Va en el Worker y está desplegado.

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
4. **Hecho.** En Supabase, **Authentication > URL Configuration**: Site URL `https://danix29.github.io/GameBox/`.
5. **Hecho.** «Confirm email» desactivado en Supabase: el correo de serie solo escribe a la organización, y nadie más podría crear su cuenta.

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

## Decisiones de la Fase 6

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
| Migraciones 0001 a 0012 en Postgres embebido (PGlite) | `RLS_VERIFY_OK` en los diez ficheros de verificación |
| Migraciones en la BD viva | 0001 a 0012. La 0011 y la 0012 se aplicaron enteras el 2026-12-23 |
| Test RLS en la BD viva | `0009` con `RLS_VERIFY_OK` tras la 0011, con `rollback` y 0 filas después. `0010` con `RLS_VERIFY_OK` tras la 0012, igual. Los demás no se han repetido en vivo desde entonces; pasan en PGlite |
| Paridad con el repo | Mismo hash en 183 funciones (código y permisos), 43 políticas, 340 columnas con sus permisos, 273 restricciones, 126 índices, 41 triggers, 16 plataformas y el bucket. Las 3 políticas de `realtime.messages` no entran en ese hash; las comprueba el test `0008` |

**Ajuste hecho al probar en vivo:** `realtime.send` de Supabase añade un `id` aleatorio a cada mensaje. El test exigía un mensaje vacío y ahora exige que no lleve nada más que ese `id`.

### Advisors en vivo (2026-12-23, tras la 0012, que no añade ninguno)

| `name` | `level` | Entidades |
|---|---|---|
| `rls_enabled_no_policy` | INFO | 3, en `private`: `ghost_claim_codes`, `daily_limits` y `daily_usage` |
| `anon_security_definer_function_executable` | WARN | 1: `public.keepalive`. Nuevo |
| `authenticated_security_definer_function_executable` | WARN | 86: las 79 de antes, 6 RPC de esta fase y `keepalive` |
| `auth_leaked_password_protection` | WARN | 1: Auth |
| `unindexed_foreign_keys` | INFO (rendimiento) | 1: `daily_usage.kind`. Nuevo |
| `unused_index` | INFO (rendimiento) | 4, todos de la Fase 1 |

- **WARN de `keepalive`, aceptado:** `anon` ya la ejecutaba. Ahora necesita `SECURITY DEFINER` para borrar las listas caducadas; no recibe argumentos ni devuelve datos.
- **WARN del resto de funciones, aceptados:** cada una fija `search_path` y comprueba la identidad. Ninguna la puede ejecutar `anon`.
- **WARN de contraseñas:** ajuste de Auth que Supabase solo ofrece en planes de pago.
- **INFO, aceptados:** ningún rol de la API accede a esas tablas. `daily_limits` tiene dos filas que no se borran, así que un índice para esa clave foránea no aportaría nada.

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

`gamebox-proxy` está desplegado en Cloudflare desde el 2026-12-21. Wrangler se autorizó solo con `account:read`, `user:read` y `workers_scripts:write`.

Cada proveedor sin clave responde `503 PROVIDER_NOT_CONFIGURED` y la app lo explica.

| Secreto | Para qué | Estado |
|---|---|---|
| `SUPABASE_URL`, `SUPABASE_ANON_KEY` | Comprobar la sesión | Cargados |
| `BGG_BEARER_TOKEN` | Juegos de mesa | Cargado y probado |
| `GEMINI_API_KEY` | Escáner por foto | Pendiente |
| `YOUTUBE_API_KEY` | Buscar música | Pendiente |
| `IGDB_CLIENT_ID`, `IGDB_CLIENT_SECRET` | Videojuegos, también en el escáner | Pendientes |
| `STEAM_API_KEY` | Importar de Steam | Pendiente |
| `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET` | Sugerencias de Spotify | Pendientes, opcionales |
| `DEEPL_API_KEY` | Traducir descripciones | Pendiente |

**Redesplegado el 2026-12-23** (versión `af78fb6e-e4b7-4827-8cd0-0d072bc8f647`), sin leer ni tocar sus secretos. Comprobado en vivo: las cuatro rutas nuevas responden `401` sin sesión o con una falsa, y un origen ajeno recibe `403`, también en el *preflight*. El `503` de un proveedor sin clave se ha visto en vivo con YouTube.

En local, `VITE_PROXY_URL` está en `.env.local`.

## Comandos verificados (2026-12-23, Windows 11)

| Comando | Resultado |
|---|---|
| `pnpm typecheck` | OK, 0 errores y 0 avisos |
| `pnpm lint` | OK, 0 avisos |
| `pnpm test` | OK, **1.398 tests**: core 727 (cobertura 100 %) y 2 de velocidad, worker-proxy 188, ui-web 399, base de datos, paridad y `push-dispatch` 82 |
| `pnpm build` | OK, incluido `wrangler deploy --dry-run` |
| `pnpm check:bundle` | OK, **33,53 KB gzip** de JS inicial (entrada 33,08 KB; límite 60 KB) |

Se ejecutó cada paquete por separado, con los mismos comandos que lanza `pnpm`. Con los 28 de Kotlin y los 54 de Rust, **1.480 tests**.

**Velocidad del recomendador:** en la última pasada las 2 pruebas no cumplieron el límite en el portátil (5,2 y 11 ms, con límites de 5 y 10), que en ese momento iba lento con cualquier programa. `packages/core` no ha cambiado desde que daban 2,44 y 4,27 ms allí mismo. Valen las del CI.

### Chunks de la Fase 7 (KB gzip)

`ShelfScanner` 5,95 · `PlaylistEditor` 4,13 · `Soundtrack` 3,40 · `MiniPlayer` 2,79. `check:bundle` falla si alguno acaba en el arranque.

### Chunks de la Fase 6 (KB gzip)

Cada uno se descarga al abrir su pantalla. `check:bundle` falla si alguno acaba en el arranque.

| Grupo | Chunks |
|---|---|
| Menú | `UtilitiesPage` 4,73 |
| Utilitarios | `Dice` 3,55 · `Score` 3,14 · `Clock` 2,92 · `Teams` 2,61 · `StartingPlayer` 2,45 · `Counters` 2,22 · `Notes` 2,04 · `LiveTool` 0,35 |
| Party games | `Party` 10,78 · `PackManager` 4,71 · `LiveParty` 4,04 · `CardGame` 3,23 · `DrawPad` 3,23 · `SecretGame` 3,10 · `WerewolfGame` 3,10 · `CodenamesGame` 2,50 · `LiveWerewolf` 1,95 · `WhoAmIGame` 1,62 |
| Diccionarios | `tabu` 2,38 · `impostor` 2,03 · `espia` 1,78 · `quien_soy` 1,27 · `mimica` 1,11 · `hombres_lobo` 1,00 · `pictionary` 0,86 · `codenames` 0,82 |
| Quedadas | `Tournaments` 4,39 · `Expenses` 4,21 · `Hangout` 3,20 · `Polls` 2,87 · `BringLists` 2,09 · `Raffle` 1,27 |

## Correcciones tras la auditoría (2026-12-23)

| Hallazgo | Causa | Corrección |
|---|---|---|
| H1 | `authenticated` tiene `UPDATE` sobre `birth_year` y ningún trigger miraba el valor anterior, así que un menor podía escribir otro año y saltarse los límites por edad | Trigger `profiles_guard_birth_year` (`0012`). Perfil desactiva el campo y lo explica |
| L1 | El `README.md` conservaba cifras de fases anteriores | ~33 KB gzip, `schema_version: 6` y número de migraciones y suites |
| L2 | `youtube.video()` llamaba a `videos.list` cada vez | Caché de 1 hora por `videoId`, hasta 300. Los fallos no se guardan |

Sin el trigger, `0010` falla en su primer intento de cambiar el año. Al probar Perfil salió otro fallo, anterior a esta fase: al abrir la app en esa pantalla, el formulario se quedaba con la copia del dispositivo, y guardar podía devolver un año ya corregido. El campo sigue ahora al servidor. Comprobado en Chromium con respuestas simuladas: menor, adulto, sin año, admin y rechazo del servidor.

## Prueba en navegador de la Fase 7

Chrome a 375 px con la letra al 115 % y en escritorio, en Claro y en Oscuro OLED. Base real en PGlite, Gemini, BGG y Spotify simulados y vídeos reales de YouTube.

- **Escáner:** cuota suave y «Continuar igualmente», marcado solo lo de confianza alta, «Ya lo tienes», cambio de candidato, título hostil pintado como texto y guardado con su estado, plataforma y visibilidad.
- **Reproductor:** visible y tocable dentro y fuera de la ficha, sin recargar al pasar por seis pantallas. Pausa, siguiente, paso automático, lista, recoger y quitar.
- **Editor y Spotify:** en móvil y escritorio, con fondo `rgb(0, 0, 0)`.
- **Consola:** 0 errores de la app y 0 avisos de CSP. Quedan mensajes de red esperados (`429` y `503`) y avisos de los propios reproductores.

### En un móvil real

Galaxy S23 Ultra con la letra al 115 %, 2026-12-23. El APK es el de CI de esta rama con la web de producción dentro y firma de pruebas, instalado encima del anterior.

- La sesión y la biblioteca siguen ahí: 118 juegos y 3 expansiones.
- Cinco pantallas sin desplazamiento lateral ni nombres cortados en el menú, con fondo `rgb(0, 0, 0)`.
- El vídeo de YouTube se reproduce a 200×200 px, visible y tocable, en la ficha, en la Biblioteca y en Dados. Pausa, siguiente y quitar funcionan. La lista de prueba solo existía en la respuesta de red: no se guardó nada en la base.
- Sin clave de YouTube, el Worker responde `503` a una sesión real y la app dice que esa conexión todavía no está activada.
- «Hacer foto» abre la cámara del sistema y al volver no hay errores. No se hizo ninguna foto.

**No probado:** claves reales de Gemini, YouTube, IGDB y Spotify; una foto real de principio a fin; el reproductor de Spotify dentro de la app de Android; Safari y Firefox.

## Prueba en navegador de la Fase 6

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

- **Búsquedas de YouTube.** 100 al día entre todas las personas. Agotadas, la app lo explica y siguen valiendo las listas guardadas, los enlaces pegados y Melodice.
- **Año de nacimiento.** Es opcional y lo dice cada persona: el bloqueo impide cambiarlo, no detecta a quien no lo pone o abre otra cuenta. Quien se equivoque y ponga un año de menor necesita que lo corrijan desde el SQL Editor; ahora mismo ninguna cuenta tiene `is_admin`.
- **Títulos de YouTube en listas propias.** La caché caduca a los 25 días, pero una lista guardada a mano conserva sus títulos.
- **Escaneo lento con muchas cajas.** El Worker espera 5 segundos entre peticiones a BGG.
- **Spotify en la app de Android.** Su reproductor no comparte la sesión de la app de Spotify: suenan 30 segundos por canción. «Abrir en Spotify» la reproduce entera.
- **Bloquear el móvil para la música.** YouTube no permite seguir con la pantalla apagada desde un reproductor incrustado.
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
- **Correos.** «Confirm email» está desactivado, así que nadie comprueba que el correo sea de quien se registra. El SMTP de serie de Supabase solo escribe a la organización: recuperar la contraseña exige configurar otro.
- **Código de invitación.** No cambia cuando alguien sale por voluntad propia.
- **`frame-ancestors`.** Debe enviarla el hosting como cabecera.
- **GitHub** desactiva los workflows programados tras 60 días sin commits.

## Dependencias nuevas

| Dependencia | Dónde | Para qué |
|---|---|---|
| `@noble/post-quantum`, `@noble/hashes` (MIT) | `packages/core`, fuera del índice | ML-DSA-65 y SHA-256 |
| `ml-dsa`, `sha2`, `base64` (Apache-2.0 o MIT) | Escritorio | Lo mismo en Rust |
| `bcprov-jdk18on` (licencia de Bouncy Castle, tipo MIT) | Android | Lo mismo en Kotlin |
| `org.json` (dominio público) | Solo pruebas de Android | Leer los vectores |

## Archivos

| Ruta | Contenido |
|---|---|
| `packages/core/src/shelf-scan`, `packages/core/src/music` | Cruce de lo que lee la IA con el catálogo, y reglas de listas y enlaces |
| `services/worker-proxy/src/providers/{gemini,youtube,spotify}.ts` | Proveedores nuevos |
| `packages/ui-web/src/lib/music` | Reproductor, banda sonora y editor, cada uno en su chunk |
| `packages/ui-web/src/modules/catalog/{ShelfScanner,ScanCard}.svelte` | Escáner y sus tarjetas |
| `supabase/migrations/0011_phase7_playlists_and_scan_quota.sql`, `supabase/tests/0009_phase7_rls_verify.sql` | Tablas, RPC, políticas y su verificación |
| `supabase/migrations/0012_lock_minor_birth_year.sql`, `supabase/tests/0010_minor_birth_year_verify.sql` | Bloqueo del año de nacimiento de los menores y su verificación |
| `packages/core/src/table` | Dados, marcador, reloj, equipos, asientos y notas de deducción |
| `packages/core/src/party` | Reglas de los ocho juegos, packs y formato de los trazos |
| `packages/core/src/hangouts` | Gastos, torneos, votaciones, listas y sorteos |
| `packages/ui-web/src/lib/live` | Mesas en vivo: canal, réplica del estado y entrada por código |
| `packages/ui-web/src/modules/{utilities,party,hangouts}` | Pantallas, una por chunk |
| `supabase/migrations/0010_phase6_utilities_party_hangouts.sql` | Tablas, RPC, políticas y canales |
| `supabase/tests/0008_phase6_rls_verify.sql`, `parity-phase6.test.ts` | Verificación de permisos e igualdad con `core` |
