# AUDIT CHECKLIST

Lista para el agente auditor (Antigravity). Un fallo **BLOQUEANTE** impide el `PASS`; uno **ALTO** exige corrección o una excepción escrita en `PHASE_STATUS.md`.

## Gate 1: Security & Public Repo Hygiene (BLOQUEANTE)

- [ ] `git ls-files` no contiene `.env*` salvo `.env.example`.
- [ ] El historial está limpio: `git log --all -p | grep -nE "eyJ[A-Za-z0-9_-]{20,}|sb_secret_|service_role.*eyJ|gho_|ghp_|-----BEGIN"` no devuelve secretos.
- [ ] `.gitignore` bloquea `.env*`, `*.jks`, `*.keystore`, `*.pem`, `*.key`, `dist/`, `node_modules/`, `.wrangler/`, `.svelte-kit/`, `*.sqlite*` y `.supabase/`.
- [ ] El valor de `SUPABASE_SERVICE_ROLE_KEY` no aparece en el repo, `.env.example`, workflows ni GitHub Secrets (`gh secret list`). Su nombre solo sale en documentación, comentarios y `supabase/functions/push-dispatch` (y sus tests), que lo lee del entorno de Supabase.
- [ ] `VAPID_PRIVATE_KEY` y `PUSH_DISPATCH_SECRET` no tienen valor en el repo ni aparecen en `packages/ui-web/dist`.
- [ ] `push-dispatch` responde `401` sin sesión válida ni secreto, también con la `anon key`, y quien la llama no elige destinatarios ni texto.
- [ ] `push-dispatch` solo envía a los servicios push conocidos (`buildPushRequest`) y rechaza con `403` los `Origin` fuera de `ALLOWED_ORIGINS`, sin responder `*`.
- [ ] El Worker rechaza con `403` los `Origin` fuera de `ALLOWED_ORIGINS` y nunca responde `*`.
- [ ] `wrangler.toml` no contiene secretos.
- [ ] Las rutas `/api/*` del Worker exigen una sesión válida de Supabase y tienen límite de peticiones.
- [ ] Cero `{@html}`, `innerHTML` y `eval`.
- [ ] El `index.html` del build lleva CSP con `script-src 'self'` y `frame-src` solo con `www.youtube-nocookie.com` y `open.spotify.com`; `tauri.conf.json` lleva el mismo `frame-src`.
- [ ] `GEMINI_API_KEY`, `YOUTUBE_API_KEY` y las de Spotify solo están en el Worker: ni en el repo ni en `packages/ui-web/dist`.
- [ ] Los títulos que devuelven Gemini, YouTube y Spotify se validan con Zod y se pintan como texto.
- [ ] La foto de una estantería no se guarda en Supabase ni en el Worker, y Gemini la recibe con `store: false`.
- [ ] Los mensajes del reproductor de YouTube se aceptan solo de su origen y de su propio iframe.
- [ ] Los workflows declaran `permissions` mínimos. Solo el job `publish` de `release.yml` tiene `contents: write`.
- [ ] `git ls-files | grep -iE "\.(jks|keystore|apk|aab|exe|msi)$|/target/"` no devuelve nada, y tampoco lo hay en el historial.
- [ ] El APK solo pide los cuatro permisos de `CONTRACT.md` (`apps/android/check-permissions.sh`).
- [ ] El `FileProvider` solo comparte `cache/updates/` y la carpeta `Pictures/` privada de la app, donde deja la foto la cámara. Se vacía al arrancar.
- [ ] Ninguna clave privada de firma de actualizaciones está en el repo, en GitHub Secrets ni en los workflows, y las de `fixtures/pqc-ota-vectors.json` no están en `ota-public-keys.json`.
- [ ] Sin una firma ML-DSA-65 válida de `ota-manifest.json`, ni Kotlin ni Rust entregan el manifiesto, y Kotlin no descarga ni instala nada que no esté en él.
- [ ] El APK se instala solo desde una release de `Danix29/GameBox`, con su SHA-256, el mismo paquete, la misma firma y más nuevo.
- [ ] La app de escritorio solo expone los comandos de `capabilities/main.json`; ninguno lee un archivo elegido por JavaScript.
- [ ] Los escáneres de Rust no escriben fuera de la carpeta de configuración de GameBox.

## Gate 2: Supabase RLS & Data Integrity (BLOQUEANTE)

Comprobar en la migración **y** en la base de datos viva.

- [ ] RLS activo en toda tabla: `select relname, relrowsecurity from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r';`
- [ ] En `public` solo existen las tablas de `SCHEMA.md`: 4 de la Fase 0, 6 de la Fase 1, 5 de la Fase 3, 8 de la Fase 4, 10 de la Fase 6 y 2 de la Fase 7 (35).
- [ ] Todos los `supabase/tests/*_verify.sql` terminan con `RLS_VERIFY_OK` y no dejan datos.
- [ ] La persona extraña no ve perfiles, amistades ni grupos ajenos.
- [ ] `private` oculta el perfil a amigos y miembros de grupo.
- [ ] `is_admin` y `auth_user_id` no se pueden modificar desde el cliente.
- [ ] `invite_code` no se puede enumerar; `join_group_by_code` es la única entrada.
- [ ] `claim_ghost_profile` exige un código válido, sin caducar y de un solo uso.
- [ ] `export_my_data` no incluye datos de terceros más allá de la tarjeta mínima.
- [ ] Toda función `SECURITY DEFINER` fija `search_path`, y `anon` solo ejecuta `keepalive`.
- [ ] Sin recursión infinita al leer `group_members`.
- [ ] Un ítem `private` no aparece para amigos ni grupos, ni directamente ni por `list_profile_library`.
- [ ] `notes`, `lent_to_*` y la autoría de un juego no se pueden leer desde la API.
- [ ] Ninguna tabla de catálogo o biblioteca acepta `INSERT`, `UPDATE` o `DELETE` directo.
- [ ] Un juego compartido no se puede reescribir sin ser admin.
- [ ] El bucket `manual-covers` es privado y solo se escribe en la carpeta propia.
- [ ] `get_participants_recommender_meta` devuelve solo `profile_id`, `experience_level` y `age_tier`, nunca `birth_year` ni la edad, tampoco al preguntar por una sola persona.
- [ ] `get_recommender_pool` da por persona lo mismo que `list_profile_library`, y nada a quien no pertenece al grupo.
- [ ] Quien no participa en una sala no la ve, ni recibe su canal de Realtime, ni puede votar.
- [ ] Mientras se vota, nadie lee el voto de otra persona: ni en `tinder_votes` ni en `get_tinder_room_progress`.
- [ ] Un cliente no puede emitir en el canal `tinder:<id>`; solo la base.
- [ ] Las tablas de salas no aceptan escrituras directas y las bibliotecas elegidas no se pueden leer.
- [ ] Con un menor en la sala, solo quien la creó, y si es mayor, puede quitar el filtro parental.
- [ ] Los ítems `private` nunca entran en el mazo.
- [ ] Enviar dos veces la misma partida (`client_id`) crea una sola, sin repetir Elo, logros ni avisos.
- [ ] Una partida `private` solo la ve quien la apuntó y no cambia Elo, medias ni avisos de nadie.
- [ ] Un bloqueo, una amistad pendiente o salir del grupo cortan el acceso al historial.
- [ ] Solo quien apuntó una partida la edita o la borra, y el Elo se recalcula desde esa fecha.
- [ ] Ninguna tabla de la Fase 4 acepta escrituras directas, y `player_ratings` no se puede editar por ninguna vía.
- [ ] Quien pide un préstamo no puede aprobarlo ni entregarlo, y una copia no se entrega a dos personas.
- [ ] `rule_json` solo admite las reglas de `SCHEMA.md`: ni claves de más ni métricas desconocidas.
- [ ] Cada persona lee solo su bandeja y sus dispositivos, y nadie puede emitir en `inbox:<perfil>`.
- [ ] `p256dh` y `auth` no se pueden leer desde la API, y `endpoint` solo admite servicios push conocidos.
- [ ] Quien sale de un grupo deja de ver los fantasmas que creó allí y su Elo.
- [ ] Borrar una cuenta no cambia el Elo de quienes jugaron con ella en partidas ajenas.
- [ ] `claim_push_notifications` y `settle_push_notifications` solo las ejecuta `service_role`.
- [ ] `live_table_members.secret` y `live_table_rooms.secret_state` no se pueden leer desde la API, tampoco siendo anfitrión.
- [ ] `get_live_table` da a cada persona solo su secreto hasta que la ronda se destapa.
- [ ] Solo los miembros de una mesa escuchan y hablan en `table:<sala>:<epoch>`, y quien sale pierde el canal.
- [ ] En `hangouts:<grupo>` solo emite la base, y ningún aviso lleva contenido.
- [ ] Un trazo de Pictionary no crea ninguna fila ni archivo.
- [ ] Un menor no recibe packs `adult` ajenos, no puede estar en la mesa cuando se reparte uno ni entrar después.
- [ ] Un pack `private` no lo ve nadie más, y un bloqueo o salir del grupo cortan el acceso.
- [ ] Quien no es del grupo no lee ni escribe sus gastos, torneos, votaciones o listas.
- [ ] Un gasto cuyas partes no suman el total se rechaza, y un torneo desfasado da `stale_hangout`.
- [ ] Borrar una cuenta no descuadra los gastos del resto.
- [ ] `game_playlists` y `game_playlist_tracks` no aceptan escrituras directas, y nadie de la API lee `private.daily_usage` ni `private.daily_limits`.
- [ ] Una lista `private` solo la oye su dueño; un bloqueo o salir del grupo cortan el acceso.
- [ ] Nadie puede pisar ni borrar la lista compartida de un juego, y deja de verse a los 25 días.
- [ ] La base rechaza direcciones que no sean de Spotify o YouTube y los `external_id` con otra forma.
- [ ] `register_shelf_scan` rechaza a menores de 18, y nadie pasa del límite duro.
- [ ] Una cuenta de menor de 18 no puede cambiar ni borrar su `birth_year`: `birth_year_locked`.

Aviso esperado del linter: "SECURITY DEFINER function executable by authenticated". Es intencionado en las RPC de `SCHEMA.md`.

## Gate 3: Architecture & Code Quality (ALTO)

- [ ] `packages/core` solo depende de `zod` y no usa DOM. Única excepción: `ota-signature.ts` y `ota-signing.ts` usan `@noble/post-quantum` y `@noble/hashes`, y no se exportan desde el índice.
- [ ] La firma de las actualizaciones da lo mismo en TypeScript, Rust y Kotlin: los tres pasan `fixtures/pqc-ota-vectors.json` completo.
- [ ] Svelte 5 Runes en todos los componentes (`runes: true` en el compilador).
- [ ] Cero `any`, `@ts-ignore` y stores de Svelte 4.
- [ ] Los módulos de `src/modules/` no se importan entre sí.
- [ ] Las rutas usan `import()` y generan chunks separados.
- [ ] Las reglas de los party games, el reparto, los gastos y los torneos están en `packages/core`, sin red ni azar propio.
- [ ] Los roles de Hombres Lobo, la validez de los packs y los torneos dan lo mismo en `core` y en la base (`parity-phase6.test.ts`).
- [ ] Los canales de mesas y quedadas se cierran con `removeChannel` al salir, y al volver la red se relee todo.
- [ ] Los mensajes recibidos por un canal se validan antes de usarse.
- [ ] El motor recomendador es puro: sin red, reloj propio ni azar, y cada punto y aviso sale explicado en el resultado.
- [ ] El canal de una sala se cierra con `removeChannel` al salir, y al volver la red o la pestaña se relee todo.
- [ ] El Elo, las rachas, los resúmenes y los logros dan lo mismo en `core` y en la base (`supabase/tests/parity.test.ts`).
- [ ] La sincronización guarda primero en local, envía la cola al reconectar y aplica *last-write-wins*.
- [ ] Los imports de `@capacitor/*`, `@tauri-apps/*` y `@capgo/*` en `ui-web` son dinámicos o solo de tipos; ESLint lo exige.
- [ ] La lógica de comparación del escaneo y de las actualizaciones está en `packages/core`, sin nada nativo.
- [ ] Un escaneo nunca borra ni cambia nada por su cuenta: solo guarda lo marcado.
- [ ] Cada fallo de un proveedor externo da un mensaje claro, incluido BGG sin token.
- [ ] El Worker comprueba la foto (tipo y tamaño) y apunta el escaneo antes de llamar a Gemini.
- [ ] El cruce entre lo que lee la IA y el catálogo, y las reglas de las listas, están en `packages/core`, sin red.
- [ ] El escáner solo guarda lo marcado y no duplica lo que ya se tiene.

## Gate 4: Performance & UX (ALTO)

- [ ] `pnpm check:bundle` pasa: JS inicial <= 60 KB gzip, sin Dexie, Zod, supabase-js ni vistas de catálogo.
- [ ] Ningún tema está en la carga inicial, ni sus letras e imágenes en la precarga, y el elegido sigue ahí sin conexión.
- [ ] Los once temas cumplen AA en claro y en oscuro (`skins.test.ts`).
- [ ] La biblioteca abre y se edita sin conexión, con sus portadas.
- [ ] El recomendador responde en menos de 5 ms de media con 2.000 juegos y 6 personas (`pnpm --filter @gamebox/core test:speed`).
- [ ] El recomendador y el desempate funcionan sin conexión, y su código no está en el JS inicial.
- [ ] Pass-and-play funciona de principio a fin sin conexión.
- [ ] Votar se puede con gestos, botones y teclado, y el sonido está apagado de serie.
- [ ] El código de Tinder, Realtime, los gestos y el audio no están en el JS inicial.
- [ ] Se puede apuntar una partida sin conexión, cerrar la app y recuperarla; al volver la red se envía sola.
- [ ] Las partidas sin conexión cuentan en el recomendador.
- [ ] Las gráficas son CSS o SVG propio, sin librerías, y el código de la Fase 4 no está en el JS inicial.
- [ ] Cada utilitario, juego, diccionario y herramienta de quedada está en su propio chunk, y ninguno en el JS inicial.
- [ ] Los utilitarios, los ocho juegos en un móvil y las quedadas del dispositivo funcionan sin conexión ni cuenta.
- [ ] Una partida, un marcador o un reloj siguen ahí al recargar.
- [ ] El rol secreto solo se ve mientras se mantiene pulsado.
- [ ] El escáner, la banda sonora, el editor y el mini-reproductor están cada uno en su chunk, y ninguno en el JS inicial.
- [ ] La música sigue sonando, sin recargar, al cambiar de pantalla y al abrir una ficha.
- [ ] El vídeo de YouTube mide 200×200 px o más, no lo tapa nada y se puede tocar, también con un diálogo abierto.
- [ ] Con la letra del sistema al 130 %, los nombres del menú de abajo se leen enteros en 360 px.
- [ ] La web compilada con `--base=/GameBox/` se instala y abre sin conexión, y el manifiesto, `sw.js`, los avisos y los enlaces se quedan en esa carpeta.
- [ ] En `oled`, el lienzo de Pictionary y el selector de dedos también son `rgb(0, 0, 0)`.
- [ ] La web no pide ni guarda sin conexión nada de `assets/native/`, y en ella no se ofrece escanear.
- [ ] La comprobación de firmas está en un único archivo de `assets/native/`, que se carga con `import()`; `check:bundle` falla si llega al JS inicial, a la web o a `sw.js`.
- [ ] El service worker funciona en la web y no existe dentro de las apps.
- [ ] Sin conexión, el centro de actualizaciones lo dice y no rompe nada.
- [ ] Las animaciones y transiciones solo tocan `transform` y `opacity`.
- [ ] `prefers-reduced-motion` respetado.
- [ ] En `oled` el fondo calculado es `rgb(0, 0, 0)`.
- [ ] Recargar con `dark` u `oled` no muestra un destello claro.
- [ ] En `Automático`, cambiar el tema del dispositivo cambia la app abierta, también el logo de BGG y el lienzo.
- [ ] Con el móvil en oscuro, la app de Android abre en negro, sin destello blanco.
- [ ] Usable a 375 px y en escritorio horizontal, con foco de teclado visible.

## Gate 5: CI & Reproducibility (BLOQUEANTE)

- [ ] `pnpm install --frozen-lockfile` en un clon limpio.
- [ ] `pnpm typecheck`, `pnpm test`, `pnpm lint`, `pnpm build` y `pnpm check:bundle` pasan.
- [ ] `verify`, `android-verify` y `desktop-verify` (Linux y Windows) en verde en el PR.
- [ ] `release.yml` para si la etiqueta no coincide con `version`, si se pide un APK firmado sin clave y si no hay claves públicas de actualizaciones. Deja un borrador: solo publica `scripts/ota-release.mjs`, desde el ordenador que tiene la clave.
- [ ] `android-verify` compila también la versión de publicación, que es la que pasa por R8.
- [ ] `supabase-keepalive.yml` válido, cada 4 días, con las claves leídas de GitHub Secrets.

## Nota técnica: por qué Web Push no es poscuántico

`supabase/functions/push-dispatch/web-push.ts` mantiene **ECDH P-256** y **VAPID con ECDSA P-256** a propósito. No es un olvido ni algo que GameBox pueda cambiar:

- **RFC 8291** fija ECDH sobre P-256 para cifrar cada mensaje, y **RFC 8292** fija ES256 para que el servidor se identifique. Ninguna de las dos permite negociar otro algoritmo.
- El otro extremo no es nuestro. La clave `p256dh` la crea el navegador, y la firma la comprueban los servicios de Google, Mozilla, Apple y Microsoft. Con ML-KEM o ML-DSA rechazarían el envío o el navegador no podría descifrarlo.
- **Riesgo que queda:** quien guarde hoy el tráfico cifrado podría leerlo con un ordenador cuántico en el futuro. Los avisos solo deben llevar textos cortos, y nunca secretos. Falsificar VAPID exigiría ese ordenador hoy.
- **Cuándo revisarlo:** cuando el IETF publique un sucesor de RFC 8291 y los navegadores lo admitan.

Las actualizaciones son distintas: GameBox controla los dos extremos, y una firma tiene que seguir siendo fiable mientras la aplicación siga instalada. Por eso ahí sí se usa ML-DSA-65.

## Resultado

| Gate | Resultado | Evidencia |
|---|---|---|
| 1 | | |
| 2 | | |
| 3 | | |
| 4 | | |
| 5 | | |

Veredicto final: `PASS` o `FAIL`.
