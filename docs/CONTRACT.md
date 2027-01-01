# CONTRACT: GameBox

Fuente de verdad del producto y la arquitectura. Si el código y este documento discrepan, hay un bug en uno de los dos.

## Producto

Organizador multiplataforma, **0 EUR** y **local-first**, de juegos de mesa, videojuegos y utilitarios. Incluye escáner de estanterías por foto, música para cada juego, recomendador ponderado, salas Tinder en tiempo real, historial/Elo/logros y una suite modular *lazy-loaded* de utilitarios y party games.

| Cliente | Tecnología | Fase |
|---|---|---|
| Web, iOS, macOS | PWA | 0 |
| Android APK | Capacitor 7 + plugin Kotlin `AppScanner` + actualización en dos capas | 5 |
| PC | Tauri v2 en Rust (Steam, Epic, Hydra, Playnite y carpetas de ROMs) | 5 |

## Stack innegociable

- **Monorepo `pnpm`** con TypeScript estricto (`strict`, `noUncheckedIndexedAccess: true`).
- **`packages/core`**: dominio puro. TS + Zod + Vitest. Cero DOM, Svelte o Supabase.
- **`packages/ui-web`**: Svelte 5 **solo Runes** (`$state`, `$derived`, `$effect`, `$props`), Vite, Tailwind CSS v4, Dexie.js, `vite-plugin-pwa`.
- **`apps/android`** y **`apps/desktop-agent`**: envoltorios nativos de `packages/ui-web/dist`. No tienen interfaz propia.
- **`supabase/`**: Postgres + Auth + RLS + Realtime Broadcast/Presence, y la Edge Function `push-dispatch` para Web Push.
- **`services/worker-proxy`**: Cloudflare Workers TS. CORS y secretos de terceros desde la Fase 1.

Prohibido: stores de Svelte 4, `export let`, `$:`, `on:evento`, `any`, `{@html}` y dependencias redundantes.

## Dependencias entre capas

```mermaid
flowchart LR
  UI[packages/ui-web] --> CORE[packages/core]
  UI -->|JWT de usuario + RLS| DB[(Supabase)]
  UI -->|Fase 1+| W[services/worker-proxy]
  W -->|Bearer secreto| BGG[BGG XML API2]
  W -->|claves secretas| EXT[Steam, IGDB y DeepL]
  W -->|Fase 7, claves secretas| AI[Gemini, YouTube Data API y Spotify]
  UI -->|iframe| EMB[youtube-nocookie.com y open.spotify.com]
  UI -->|Fase 4, JWT| P[supabase/functions/push-dispatch]
  AND[apps/android] -->|empaqueta dist| UI
  PC[apps/desktop-agent] -->|empaqueta dist| UI
  AND -->|manifest y archivos con SHA-256| REL[GitHub Releases]
  PC -->|manifest| REL
  P -->|clave de servicio de su entorno| DB
  P -->|VAPID, cuerpo cifrado| PUSH[Servicios push de los navegadores]
```

- `core` no importa de ningún otro paquete.
- Módulos de dominio en `packages/ui-web/src/modules/`: `catalog`, `recommender`, `tinder`, `stats`, `utilities`, `party` y `hangouts`, más los transversales `account`, `social` y `devices`. **Ningún módulo importa de otro**; lo compartido vive en `src/lib`. ESLint lo hace cumplir.
- `utilities`, `party` y `hangouts` comparten la sección Utilitarios. **Cada herramienta, cada juego y cada diccionario es un chunk propio** que se descarga al abrirlo.
- Las reglas de los juegos, el reparto de roles, las cuentas y los cuadros de torneo son funciones puras de `packages/core` que reciben el azar y la hora como argumento.
- `src/lib/native` es el único puente con lo nativo. `@capacitor/*` y `@tauri-apps/*` solo se cargan con `import()` y caen en `assets/native/`. La web no pide esa carpeta ni la guarda sin conexión; lo comprueba `pnpm check:bundle`.
- El service worker solo se registra en la web. Dentro de las apps se elimina.

## Seguridad (repositorio público)

1. Cero secretos en el repo, su historial o el bundle cliente. La `anon key` es pública por diseño, pero solo vive en `.env.local` y GitHub Secrets.
2. `SUPABASE_SERVICE_ROLE_KEY` no se escribe en ningún sitio: ni en el repo, ni en `.env*`, ni en GitHub Secrets, ni en el cliente, ni en el Worker. **Única excepción de uso:** `supabase/functions/push-dispatch` la lee del entorno que Supabase inyecta en sus Edge Functions, y solo para llamar a `claim_push_notifications` y `settle_push_notifications`. Ninguna sesión de usuario puede leer las claves de los dispositivos de otra persona, y sin ellas no hay Web Push.
3. `VAPID_PRIVATE_KEY` y `PUSH_DISPATCH_SECRET` son secretos de esa función. En el cliente solo está la clave pública VAPID.
4. RLS obligatorio en toda tabla. Los privilegios se conceden por columna y operación; nada se hereda por defecto.
5. Privacidad granular `friends | group | private`. **`private` invalida cualquier acceso** de amigos y grupos.
6. El usuario puede exportar todos sus datos en JSON y borrar su cuenta en cascada.
7. Todo dato externo (RPC, `localStorage`, Dexie) se valida con Zod antes de usarse.
8. El build inyecta una CSP con `script-src 'self'` y `frame-src` limitado a `https://www.youtube-nocookie.com` y `https://open.spotify.com`. La app de escritorio usa el mismo `frame-src`. Fuera de Supabase y el Worker, la web solo consulta `https://api.github.com/repos/Danix29/GameBox/releases/latest`.
9. Las apps nativas solo se actualizan desde las releases de `Danix29/GameBox` y con un manifiesto firmado con ML-DSA-65 (FIPS 204) por una clave que llevan dentro. La dirección tiene que ser de esa misma versión y el SHA-256 coincidir. Sin eso no se instala nada.
10. La clave de firma de Android vive solo en GitHub Secrets y en la copia de quien dirige el proyecto. La que firma las actualizaciones, solo en su ordenador y en sus copias: nunca en GitHub.

## Permisos de las apps nativas

- **Android:** `INTERNET`, `QUERY_ALL_PACKAGES`, `REQUEST_INSTALL_PACKAGES` y `ACCESS_NETWORK_STATE`. El último es un permiso normal: lo exige WorkManager, con el que `@capgo/capacitor-updater` descarga. CI falla si una librería añade otro.
- **Cámara:** sin permiso nuevo. La foto la hace la app de cámara del sistema y la deja en la carpeta privada de GameBox, que se vacía al arrancar.
- **Lista de apps:** se queda en el móvil hasta que la persona guarda. Una app que quizá no sea un juego sale desmarcada, y su identificador nunca llega al catálogo compartido.
- **Escritorio:** los escáneres solo leen. JavaScript no puede dar rutas: elige una carpeta el diálogo del sistema, y Rust rechaza cualquier otra. La ventana no navega fuera de GameBox; los enlaces abren el navegador.
- **`@capgo/capacitor-updater`** funciona en modo manual, sin llamar a los servidores de Capgo.

## BoardGameGeek

- Uso exclusivo de la **XML API2**, no comercial, siempre a través de `worker-proxy` y con caché.
- El Bearer token es un secreto del Worker. Nunca llega al cliente.
- Los términos de BGG obligan a mostrar el logo **"Powered by BGG"** con enlace a `https://boardgamegeek.com` en cuanto la app use sus datos (Fase 1).
- Las peticiones van a `boardgamegeek.com`, sin `www`.
- Añadir anuncios, pagos o donaciones convierte el uso en comercial y exige otra licencia.

## Mesas en vivo, party games y quedadas

- **Todo funciona con un solo móvil y sin conexión.** Varios móviles es un extra que pide cuenta y red.
- **Los trazos de Pictionary solo viajan por Broadcast.** Nunca se escriben en Postgres ni en Storage.
- **Los secretos los reparte el servidor.** Roles, palabras y la clave de Codenames llegan a cada persona por RPC, nunca por un canal.
- **Todo canal nuevo se cierra con `removeChannel`** al salir de la pantalla.
- **Todo mensaje de un canal se valida con Zod** antes de usarse: lo ha escrito otra persona.
- **Los textos de otras personas** (palabras, encuestas, torneos y nombres) se pintan siempre como texto.
- **Packs `adult`:** ocultos con el filtro parental o si hay un menor en la mesa.
- **Dinero en céntimos enteros.** Los gastos no mueven dinero: solo llevan la cuenta.

## Escáner de estanterías

- **La foto no se guarda.** Se reduce en el dispositivo, pasa por el Worker hacia Gemini (`store: false`) y se descarta. Ni Supabase ni el Worker la conservan.
- **Nada entra en la biblioteca sin confirmar.** Solo vienen marcadas las cajas de confianza alta, y lo que ya se tiene se omite.
- **Lo que lee la IA es texto ajeno.** Se valida con Zod y se pinta como texto. Los datos del juego salen de BGG o IGDB, no de la IA.
- **Solo mayores de 18 años,** por las condiciones de Gemini. Lo comprueba la base.
- **El modelo está en `GEMINI_MODEL`** (`wrangler.toml`).
- **Las condiciones de Gemini exigen el nivel de pago** si la app se ofrece a otras personas en el Espacio Económico Europeo.

## Música

- **El reproductor de YouTube siempre se ve,** con 200×200 px como mínimo y sin nada encima. No hay reproducción oculta ni solo de audio.
- **No se carga ningún script de terceros.** YouTube se maneja con `postMessage`, comprobando el origen y la forma de cada mensaje.
- **Solo suena música.** Se busca en la categoría Música de YouTube. Un vídeo vale para un juego si su título lo nombra, dice que es música y no es un tutorial, una reseña ni una partida. Si no hay ninguno, suena la de su ambiente.
- **Los datos de YouTube compartidos caducan a los 25 días.** El máximo permitido es 30.
- **Spotify suena en su propio reproductor.** Sin sesión de Spotify solo da 30 segundos por canción. GameBox no pide acceso a la cuenta de nadie.
- **Melodice solo se enlaza.** No se copian sus datos.

## Rendimiento

- JS inicial **<= 60 KB gzip**: entrada + imports estáticos + scripts bloqueantes de `index.html`. Lo comprueba `pnpm check:bundle`.
- `supabase-js`, Zod y Dexie se cargan bajo demanda.
- Gráficas en CSS o SVG propio, sin librerías.
- Recomendador: < 5 ms de media para 2.000 juegos y 6 personas, O(n) más la ordenación final. Lo comprueba `pnpm --filter @gamebox/core test:speed`.
- Animaciones a 120 Hz solo con `transform` y `opacity`, respetando `prefers-reduced-motion`.
- La interfaz y las apps comparten versión: `version` del `package.json` de la raíz.

## UX

- Castellano (`es`) por defecto.
- Once temas, para 12-50 años. De serie, `Editorial`: sobrio, con portadas grandes, bloques planos, esquinas de 2 px y un solo acento, morado.
- Los otros diez son `Estantería`, `Mano de cartas`, `Cartelera`, `Archipiélago`, `Piezas`, `Cristal`, `Vitrina`, `Risografía`, `Cartucho` y `Merienda`. Cada uno es una hoja de `src/skins/` que solo cambia variables y detalles; la biblioteca puede tener además una vista propia en `modules/catalog/looks/`.
- El tema es de cada dispositivo y no sube a la cuenta. Nada suyo está en la carga inicial. Sus letras e imágenes tampoco se precargan: se piden al elegirlo y quedan guardadas para usarlas sin conexión.
- Rojo, azul, verde, amarillo, morado y naranja son solo de jugadores y equipos.
- Familjen Grotesk para el texto y Red Hat Mono para las cifras que se leen en columna (`.data`), salvo que el tema traiga su letra. Todas OFL y servidas por la propia web.
- Todo texto cumple AA sobre los fondos de su tema, en claro y en oscuro. Lo comprueba `skins.test.ts`.
- Cada tema se ve en `Claro`, `Oscuro` (`#000000` puro) o `Automático`, que sigue al dispositivo. Se aplica antes del primer paint.
- `Automático` es de cada dispositivo y no sube a la cuenta. El valor `dark` de cuentas antiguas se ve como `oled`.
- Lo que depende de claro u oscuro mira `preferences.shownTheme`, nunca el guardado; lo que depende de si el fondo es oscuro, `preferences.isDark`.
- Densidad `simple` o `advanced`.
- Filtro parental activable.

## Fases

| Fase | Alcance |
|---|---|
| 0 | Monorepo, auth, perfil, amigos, grupos, shell PWA, proxy esqueleto, CI |
| 1 | Catálogo, cross-play, bibliotecas, sincronización sin conexión e importación (BGG, Steam, IGDB, CSV) |
| 2 | Recomendador ponderado |
| 3 | Tinder en tiempo real |
| 4 | Historial sin conexión, Elo, préstamos, logros y avisos (en la app y Web Push) |
| 5 | Android y PC Agent |
| 6 | Utilitarios de mesa, party games (un móvil o varios) y quedadas: gastos, torneos, votaciones, listas y sorteos |
| 7 | Escáner de estanterías por foto y música de cada juego, con mini-reproductor |

Cada fase se cierra con un `PASS` de `docs/AUDIT_CHECKLIST.md` antes de mergear a `main`.
