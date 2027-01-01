<div align="center">

[![Español](https://img.shields.io/badge/Idioma-Espa%C3%B1ol-6424E0?style=flat-square&labelColor=161616)](README.md) [![English](https://img.shields.io/badge/Language-English-161616?style=flat-square)](README.en.md)

</div>

<div align="center">

<img src="packages/ui-web/public/icon.svg" alt="GameBox logo" width="88" height="88" />

# GameBox

**Organizador multiplataforma, 0 EUR y *local-first* para juegos de mesa, videojuegos y noches en grupo.**

Reúne toda tu estantería física y digital en un solo sitio, funciona sin conexión, respeta tu privacidad con RLS real y te explica exactamente **a qué jugar hoy y por qué**.

[![Probar Demo Web (PWA)](https://img.shields.io/badge/Probar_Demo_Web_(PWA)-6424E0?style=for-the-badge)](https://danix29.github.io/GameBox/) [![Última release](https://img.shields.io/github/v/release/Danix29/GameBox?style=for-the-badge&color=FFC22E&labelColor=1B1F4B)](https://github.com/Danix29/GameBox/releases/latest)

[![CI](https://github.com/Danix29/GameBox/actions/workflows/ci.yml/badge.svg)](https://github.com/Danix29/GameBox/actions/workflows/ci.yml)
![Svelte 5](https://img.shields.io/badge/Svelte_5-Runes-FF3E00?logo=svelte&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178C6?logo=typescript&logoColor=white)
![Tailwind CSS v4](https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?logo=tailwindcss&logoColor=white)
![Supabase RLS](https://img.shields.io/badge/Supabase-Postgres_%2B_RLS-3ECF8E?logo=supabase&logoColor=white)
![Cloudflare Workers](https://img.shields.io/badge/Cloudflare_Workers-Proxy-F38020?logo=cloudflare&logoColor=white)
![Local-first](https://img.shields.io/badge/Local--first-Dexie.js-6424E0)
![Bundle](https://img.shields.io/badge/JS_inicial-~33_KB_gzip-187C43)
![Coste](https://img.shields.io/badge/Coste-0_EUR-FFC22E?labelColor=1B1F4B)
[![License: MIT](https://img.shields.io/badge/License-MIT-green)](LICENSE)

[Por qué nace](#-por-qué-nace-gamebox) · [Demo visual](#-galería-de-la-demo) · [Funcionalidades](#-funcionalidades-actuales) · [Arquitectura](#%EF%B8%8F-arquitectura-del-monorepo) · [Instalación y uso](#-instalación-e-instrucciones-de-uso) · [Hoja de ruta](#%EF%B8%8F-hoja-de-ruta) · [Créditos](#-datos-de-juegos-de-mesa-y-créditos)

<br />

<img src="docs/screenshots/recommender-light.png" alt="Recomendador de GameBox en tema claro con 4 jugadores: portada del mejor juego, afinidad, datos y el resto de juegos que encajan" width="100%" />

<sub><em>Vista real de la demo en escritorio: recomendador explicable cruzando la biblioteca propia, estanterías de grupo y copias de amigos.</em></sub>

</div>

---

## 🎯 ¿Por qué nace GameBox?

Elegir a qué jugar en grupo suele terminar igual: **veinte minutos mirando cajas y listas sueltas** para acabar repitiendo el mismo juego de siempre. Los juegos físicos están en una estantería, los digitales repartidos entre Steam, Epic, Game Pass, PlayStation o Switch, y las herramientas actuales suelen depender de conexión constante, mostrar anuncios o cobrar suscripciones.

**GameBox** resuelve ese problema apoyándose en cinco pilares innegociables:

| Pilar | Qué significa en la práctica |
| :--- | :--- |
| **0 EUR para siempre** | Sin anuncios, sin pagos y sin suscripciones. Infraestructura pensada para los planes gratuitos de Supabase y Cloudflare Workers. |
| **Local-first real** | La biblioteca, los filtros, el recomendador y la ruleta abren y funcionan **sin conexión** gracias a IndexedDB (Dexie.js) y cola de sincronización *last-write-wins*. |
| **Recomendador explicable (< 5 ms)** | Ninguna caja negra: cada juego recibe una nota `0–100` con los motivos y avisos exactos en castellano, en menos de 5 ms para 2.000 juegos y 6 personas. |
| **Privacidad por diseño** | Postgres + RLS estricto, privilegios por columna, perfiles `friends / group / private`, cero `service_role` en el cliente y exportación/borrado real de cuenta. |
| **Rendimiento 120 Hz y OLED `#000000`** | Bundle inicial de **~37 KB gzip** (presupuesto `<= 60 KB`), animaciones solo con `transform`/`opacity`, `prefers-reduced-motion` y tema OLED aplicado antes del primer paint. |

---

## 📸 Galería de la demo

> *Capturas reales de la PWA corriendo con datos de ejemplo. Los juegos con ilustración son inventados y sus portadas, dibujos propios.*

### Tema claro (simple) y tema oscuro `#000000` (avanzado)

| Claro, modo simple | Oscuro `#000000`, modo avanzado |
| :---: | :---: |
| <img src="docs/screenshots/library-light.png" alt="Biblioteca de GameBox en tema claro y modo simple" width="100%" /> | <img src="docs/screenshots/library-oled.png" alt="Biblioteca de GameBox en tema OLED negro puro y modo avanzado con filtros desplegados" width="100%" /> |
| <sub>Las portadas mandan: la primera abre la estantería como en una revista.</sub> | <sub>Negro puro `#000000` sin destello claro al recargar, con plataforma, estado, duración, dificultad y filtros visibles.</sub> |

### Explora el resto de pantallas

<details>
<summary><b>🎡 Ruleta sin sesgo y descarte por turnos (Desempate)</b></summary>
<br />
<p>Cuando hay varios finalistas con buena afinidad, el modal <b>«¿No os decidís?»</b> ofrece dos modos de desempate sin conexión: <b>ruleta</b> con selección aleatoria sin sesgo de módulo (<i>rejection sampling</i> con <code>crypto.getRandomValues</code>) o <b>descarte por turnos</b> con opción de deshacer.</p>
<p align="center">
  <img src="docs/screenshots/tiebreak-roulette.png" alt="Ruleta de desempate de GameBox mostrando el juego ganador" width="88%" />
</p>
</details>

<details>
<summary><b>📦 Ficha detallada, expansiones, reglas en 30 segundos y atribución oficial BGG</b></summary>
<br />
<p>Combina automáticamente las expansiones que <b>sí están disponibles hoy</b> (excluye <code>wishlist</code>, <code>sold_lost</code> y <code>lent_out</code> en la partida), muestra reglas rápidas como texto plano (cero <code>{@html}</code>), descripción en español, enlaces a tutoriales, cross-play y el logotipo oficial <b>Powered by BGG</b>.</p>
<p align="center">
  <img src="docs/screenshots/game-detail.png" alt="Ficha de Catan con descripción en español, expansión Navegantes, gestión de copia y logo oficial Powered by BGG" width="88%" />
</p>
</details>

<details>
<summary><b>👥 Amigos, grupos y perfiles fantasma (para quien no tiene cuenta)</b></summary>
<br />
<p>Crea grupos con código de invitación de 50 bits (que se <b>rota automáticamente</b> si se expulsa a un miembro), gestiona bloqueos bilaterales y añade <b>perfiles fantasma</b> como <i>Abuela Rosa</i> para contar sus preferencias y partidas. Cuando esa persona se registre, podrá reclamarlo con un código de un solo uso hasheado en <code>private.ghost_claim_codes</code>.</p>
<p align="center">
  <img src="docs/screenshots/groups-social.png" alt="Panel de grupos y amigos mostrando Tardes en familia, código de invitación y perfil fantasma Abuela Rosa" width="88%" />
</p>
</details>

<details>
<summary><b>📱 Vista móvil PWA en OLED negro puro</b></summary>
<br />
<p>Diseñada primero para móvil: el mejor juego a sangre con su botón a la vista, los datos en bloques, tema automático según el dispositivo y soporte sin conexión como aplicación instalable (PWA).</p>
<p align="center">
  <img src="docs/screenshots/mobile-recommender-oled.png" alt="Vista móvil del recomendador de GameBox en tema OLED negro puro" width="320" />
</p>
</details>

<details>
<summary><b>🎲 Utilitarios, party games y quedadas</b></summary>
<br />
<p>Herramientas de mesa, ocho juegos de fiesta y las cuentas de la noche. Todo funciona en un solo móvil <b>sin conexión ni cuenta</b>, y con cuenta se comparte en directo.</p>
<p align="center">
  <img src="docs/screenshots/mobile-utilities.png" alt="Menú de utilitarios de GameBox con dados, marcador, vidas, quién empieza, reloj y equipos" width="30%" />
  <img src="docs/screenshots/mobile-pictionary-oled.png" alt="Pictionary en tema OLED con el lienzo negro puro, el reloj y la paleta de colores" width="30%" />
  <img src="docs/screenshots/mobile-expenses.png" alt="Gastos de una quedada con los pagos justos para saldar las cuentas" width="30%" />
</p>
</details>

---

## ✨ Funcionalidades actuales

- **Cuentas y capa social (Fase 0):** registro/login con PKCE, perfiles con privacidad granular (`friends`, `group`, `private`), amistades y bloqueos bilaterales, grupos con estantería compartida, perfiles fantasma reclamables, exportación JSON (`schema_version: 6`) y borrado real de cuenta en cascada.
- **Catálogo, bibliotecas y sincronización (Fase 1):** 16 plataformas oficiales (físico, PC, consolas, móvil, emuladores), 12 estados de copia, matriz de cross-play, importación desde **BoardGameGeek**, **Steam**, **IGDB** y archivos **CSV/JSON/Playnite** (con enriquecimiento BGG en lotes de 20 y defensa contra CSV injection), portadas manuales comprimidas a WebP `<= 60 KB` en Storage privado y sincronización delta *offline-first*.
- **Motor recomendador explicable y desempate (Fase 2):** evaluación pura y determinista (`O(n)` + ordenación final), metadatos por tramos de edad (`age_tier`, jamás expone `birth_year`), filtro parental automático con menores, detección de copias compatibles en `online_each_copy`, medias comunitarias (`sample_count >= 2`), ruleta y descarte por turnos.
- **Salas Tinder (Fase 3):** votar juegos deslizando cartas, **en vivo**, **durante varios días** o **pasando un solo móvil** sin conexión. Se eligen las bibliotecas que entran, el voto es secreto hasta el final, hay vetos limitados y los filtros se cambian por mayoría. Si no hay *match*: los tres más votados, relajar filtros o ruleta. Sonido opcional, apagado de serie.
- **Partidas, préstamos y logros (Fase 4):** apunta partidas **sin conexión** (se envían solas, sin duplicarse) y valora cómo fue cada una. El historial alimenta al recomendador y a Tinder. Vista **familiar** (horas, juegos favoritos, compañía) o **competitiva** (Elo por juego, rachas y tabla), préstamos entre amistades y grupos, 29 logros más los que crees tú, y avisos en directo. Web Push está preparado y opcional.
- **Apps para Android y Windows (Fase 5):** encuentran los juegos instalados (en PC: **Steam**, **Epic**, **Hydra**, **Playnite** y carpetas de **ROMs**), te enseñan la diferencia con tu biblioteca y guardan solo lo que marques. Se actualizan desde GitHub Releases comprobando una firma poscuántica (**ML-DSA-65, FIPS 204**) y el SHA-256.
- **Utilitarios de mesa (Fase 6):** dados de 4 a 100 caras, marcador con plantillas, vidas y recursos, reloj de turnos, reparto de equipos, notas de deducción y selector de quién empieza (un dedo cada uno). Dados, marcador, vidas y reloj se comparten en directo con un código.
- **Party games (Fase 6):** **Impostor**, **Tabú**, **Pictionary**, **Mímica**, **Quién soy**, **Espía**, **Hombres Lobo** y **Codenames**. En un solo móvil sin conexión, o cada persona con el suyo. Packs de palabras por edades y editor propio con importación y exportación. También aparecen en el recomendador y en Tinder.
- **Escáner por foto (Fase 7):** una foto a la estantería y GameBox reconoce las cajas, busca cada juego y te deja confirmar antes de guardar. La foto no se conserva.
- **Música para cada juego (Fase 7):** listas propias, de grupo o encontradas en YouTube, con mini-reproductor que sigue sonando mientras usas la app, y enlaces a Spotify, YouTube Music y Melodice.
- **Quedadas (Fase 6):** gastos con los pagos justos para quedar en paz, torneos y ligas, votaciones, listas de qué llevar y sorteos. Con un grupo, cada persona lo ve en su móvil.

<details>
<summary><b>🧮 Ver la fórmula exacta de puntuación del recomendador (0–100)</b></summary>
<br />

| Concepto | Puntos | Notas |
| :--- | :---: | :--- |
| Pasa los filtros duros | `+15` | Jugadores, tiempo, mesa, ruido, texto y filtro parental |
| Novedad (`0` partidas) | `+35` (`+5` rescate) | Prioriza estrenos y *pile of shame* |
| Segunda oportunidad (`1` partida) | `+25` | Incluso si la primera nota fue `< 3` |
| Repetido con nota `>= 3` (`2+` partidas) | `+10` a `+22` | Escalado lineal según la valoración media del grupo |
| Descartado (`2+` partidas y nota `< 3`) | `-50` | Sin tercera oportunidad; aviso `flopped` |
| Ánimos coincidentes | hasta `+20` | Proporcional a las etiquetas seleccionadas |
| Número ideal de jugadores (`best_players`) | `+10` | Incluye modo solitario |
| Aprovecha el tiempo disponible | hasta `+7` | Máximo desde la mitad del tiempo elegido |
| Preparación rápida (`<= 10 min`) | `+3` | Bono por despliegue ágil |
| Alguien se sabe las reglas | `+5` | Reduce fricción al abrir la caja |
| Enfriamiento reciente (`<= 48 h` / `<= 7 días`) | `-25` / `-10` | Evita repetir el mismo juego demasiado pronto |
| Asimetría edad / dificultad | `-5` / `-10` / `-30` | Dentro de la media, tolerancia (`+2 años` / `+0,5`) o fuera de rango |
| Falta copia compatible (`online_each_copy`) | `-10` (configurable) | Emite aviso nombrando a quien le falta y en qué plataformas |

<sub>Los positivos suman exactamente 100 y la puntuación final se acota siempre en <code>[0, 100]</code>. Las partidas salen de tu historial real, también sin conexión.</sub>

</details>

<details>
<summary><b>🔒 Ver garantías de seguridad y privacidad</b></summary>
<br />

| Capa | Medida aplicada |
| :--- | :--- |
| **Base de datos (Supabase)** | RLS activo en las 33 tablas de `public` y en `private.ghost_claim_codes`. Sin escritura directa desde el cliente en catálogo, bibliotecas, partidas ni préstamos. |
| **Datos sensibles** | `birth_year`, `auth_user_id`, `is_admin`, `notes` y `lent_to_*` excluidos de los `GRANT SELECT` de columna. El recomendador solo recibe `age_tier` discreto. |
| **Funciones SQL** | `alter default privileges revoke execute on functions from public;` + `SET search_path = public` en todas las funciones. `anon` solo puede ejecutar `keepalive()`. |
| **Privacidad de juegos propios** | Solo el creador puede añadir, reutilizar como juego base o restaurar un juego `is_custom`. Al ocultarlo, retirarlo o bloquear, terceros pierden acceso al instante (incluidas portadas). |
| **Grupos y fantasmas** | Expulsar a un miembro real rota `invite_code` y revoca inmediatamente el control y códigos previos de sus fantasmas. |
| **Salas Tinder** | Canal de Realtime privado por sala en el que solo emite la base, sin datos en los avisos. Nadie lee el voto de otra persona mientras se vota, y los juegos `private` nunca entran en el mazo. |
| **Mesas en vivo** | Roles y palabras los reparte el servidor y cada persona solo recibe lo suyo. Los trazos de Pictionary viajan por un canal privado y nunca se guardan. |
| **Menores** | Los packs para adultos no se enseñan ni se reparten a menores de 18. |
| **Partidas y Elo** | Una partida `private` solo la ve quien la apuntó y no deja rastro en Elo ni medias. El Elo lo calcula el servidor y nadie puede editarlo. |
| **Avisos y Web Push** | Canal privado por persona, sin contenido. Las claves de cada dispositivo no se pueden leer desde la API y el push va cifrado (RFC 8291). La clave de servicio solo existe en el entorno de la Edge Function. |
| **Proxy (Cloudflare Workers)** | Cero `SUPABASE_SERVICE_ROLE_KEY`. JWT verificado contra `/auth/v1/user`, CORS estricto (`403`), `redirect: 'manual'`, lectura acotada y parser XML protegido contra DTD/XXE. |
| **Apps nativas** | Cuatro permisos en Android y ninguna lectura libre de archivos en escritorio. Actualizaciones solo desde las releases de este repositorio, con un manifiesto firmado con **ML-DSA-65 (FIPS 204)**, SHA-256 y la misma firma de Android. TypeScript, Rust y Kotlin comprueban los mismos vectores. |
| **Cliente PWA** | CSP inyectada en build con `script-src 'self'`, cero `{@html}`/`innerHTML`/`eval`, validación Zod *jitless* de todo dato externo. |

</details>

---

## 🏗️ Arquitectura del monorepo

```mermaid
flowchart LR
  UI["packages/ui-web\n(Svelte 5 Runes + PWA + Dexie)"] --> CORE["packages/core\n(Dominio puro + Zod)"]
  UI -->|JWT de usuario + RLS| DB[("Supabase\nPostgres + Auth + Storage + Realtime")]
  UI -->|Bearer JWT| W["services/worker-proxy\n(Cloudflare Worker)"]
  W -->|Bearer secreto| BGG["BGG XML API2"]
  W -->|Claves secretas| EXT["Steam · IGDB · DeepL"]
  A["apps/android\n(Capacitor 7 + Kotlin)"] --> UI
  T["apps/desktop-agent\n(Tauri v2 + Rust)"] --> UI
  UI -->|Bearer JWT| P["supabase/functions/push-dispatch\n(Edge Function)"]
  P --> DB
  P -->|VAPID + cifrado| PUSH["Servicios push"]
```

| Ruta | Contenido |
| :--- | :--- |
| `packages/core` | Dominio 100 % puro (solo depende de `zod`; la firma de las actualizaciones, aparte, de `@noble/post-quantum`): esquemas, visibilidad, cross-play, vista de biblioteca, recomendador, salas Tinder, Elo, estadísticas, logros, party games, gastos, torneos e importador CSV/JSON. |
| `packages/ui-web` | PWA en Svelte 5 Runes, Vite, Tailwind CSS v4, Dexie.js y Workbox (caché separada para portadas con CORS y opacas de BGG). |
| `apps/android` | La PWA como app de Android, con el escáner y el actualizador en Kotlin. |
| `apps/desktop-agent` | La PWA como app de escritorio, con los escáneres en Rust. |
| `services/worker-proxy` | Proxy autenticado en Cloudflare Workers con CORS estricto, *rate limiting* y secretos aislados del cliente. |
| `supabase/` | Migraciones `0001..0012`, la Edge Function `push-dispatch` y 10 suites de verificación RLS ejecutables sobre PGlite y Postgres real con `ROLLBACK`. |
| `docs/` | [`CONTRACT.md`](docs/CONTRACT.md) · [`SCHEMA.md`](docs/SCHEMA.md) · [`AUDIT_CHECKLIST.md`](docs/AUDIT_CHECKLIST.md) · [`PHASE_STATUS.md`](docs/PHASE_STATUS.md) · [`NATIVE_RELEASES.md`](docs/NATIVE_RELEASES.md) |

---

## 🚀 Instalación e instrucciones de uso

### Requisitos

- **Node.js** `>= 22` y **pnpm** `>= 9`
- Un proyecto gratuito en [Supabase](https://supabase.com) (o Postgres compatible)
- *(Opcional)* Cuenta gratuita en [Cloudflare Workers](https://workers.cloudflare.com) para sincronizar APIs externas

### 1. Puesta en marcha local

```sh
git clone https://github.com/Danix29/GameBox.git
cd GameBox
pnpm install --frozen-lockfile

# Configura las variables públicas del cliente (nunca pongas service_role aquí)
cp packages/ui-web/.env.example packages/ui-web/.env.local
# Edita VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY

# Aplica en tu proyecto Supabase las migraciones en orden:
# supabase/migrations/0001_*.sql ... 0012_*.sql

# Arranca la PWA en http://localhost:3000
pnpm dev
```

<details>
<summary><b>⚙️ Configurar el proxy opcional (BGG, Steam, IGDB, DeepL, Gemini, YouTube y Spotify)</b></summary>
<br />

```sh
cd services/worker-proxy
cp .env.example .dev.vars   # para desarrollo local (ignorado por Git)

# Para producción en Cloudflare Workers (NO requiere SUPABASE_SERVICE_ROLE_KEY):
wrangler secret put SUPABASE_URL
wrangler secret put SUPABASE_ANON_KEY
wrangler secret put BGG_BEARER_TOKEN
wrangler secret put STEAM_API_KEY
wrangler secret put IGDB_CLIENT_ID
wrangler secret put IGDB_CLIENT_SECRET
wrangler secret put DEEPL_API_KEY
wrangler secret put GEMINI_API_KEY
wrangler secret put YOUTUBE_API_KEY
wrangler secret put SPOTIFY_CLIENT_ID
wrangler secret put SPOTIFY_CLIENT_SECRET
```

Añade la URL del Worker en `packages/ui-web/.env.local` como `VITE_PROXY_URL` y el origen de tu PWA (por ejemplo `https://usuario.github.io`, sin carpeta) en `ALLOWED_ORIGINS` dentro de `services/worker-proxy/wrangler.toml`. Cada proveedor sin clave responde `503 PROVIDER_NOT_CONFIGURED` y la app lo explica claramente.

</details>

<details>
<summary><b>🌍 Publicar la PWA en GitHub Pages (gratis)</b></summary>
<br />

`deploy-pwa.yml` la publica en `https://danix29.github.io/GameBox/` con cada cambio en `main`.

1. **Settings → Pages → Source: GitHub Actions**.
2. Guarda los secretos `SUPABASE_URL` y `SUPABASE_ANON_KEY` con `gh secret set`. `PROXY_URL` (la dirección del Worker) es opcional.
3. En Supabase, **Authentication → URL Configuration**, pon como Site URL la dirección completa de la PWA, con la carpeta y la barra final.

</details>

<details>
<summary><b>🔔 Activar Web Push (opcional)</b></summary>
<br />

Sin esto, los avisos siguen llegando dentro de la app. Requiere la [CLI de Supabase](https://supabase.com/docs/guides/local-development).

1. Genera un par de claves VAPID: `npx web-push generate-vapid-keys`.
2. En Supabase, **Edge Functions → Secrets**, guarda `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` y, si quieres, `VAPID_SUBJECT` (`mailto:` o `https://`). La clave de servicio ya la pone Supabase: no la copies.
3. En el mismo sitio, guarda `ALLOWED_ORIGINS`. El valor está en `supabase/functions/push-dispatch/.env.example`.
4. Despliega la función: `supabase functions deploy push-dispatch`.
5. Pon **solo la clave pública** en `packages/ui-web/.env.local` como `VITE_VAPID_PUBLIC_KEY` y vuelve a compilar.

Cada persona lo activa después en **Perfil → Notificaciones Push**. En iPhone hay que añadir antes la app a la pantalla de inicio.

</details>

<details>
<summary><b>🎮 Cómo usar GameBox paso a paso</b></summary>
<br />

1. **Crea tu cuenta y preferencias** en **Perfil**: elige tu nombre, usuario, año de nacimiento *(privado, nunca sale de la base)*, nivel de experiencia (`1–5`), uno de los once temas, `Claro`, `Oscuro` o `Automático`, y densidad (`Simple` o `Avanzado`).
2. **Importa tus juegos** desde **Biblioteca → Añadir juegos**:
   - Manualmente (con compresión automática de portada a WebP `<= 60 KB`).
   - Buscando un **juego de mesa** por su nombre en BoardGameGeek, con el año de cada edición.
   - Desde tu colección de **BoardGameGeek** (con detalles en lotes de 20).
   - Desde **Steam** o búsqueda en **IGDB**.
   - Desde un archivo **CSV / JSON / Playnite** (si incluye columna `BGG ID`, completa portada, edad, dificultad, ánimos y juego base).
3. **Crea tu grupo y añade amigos** en **Grupos**: comparte el código de invitación, añade *perfiles fantasma* para familiares sin cuenta o sube juegos comunes a la **Estantería de grupo**.
4. **Elige a qué jugar hoy** en **Recomendador**: marca cuántas personas sois, quién juega (grupos, amigos, fantasmas o invitados puntuales), cuánto tiempo tenéis y qué os apetece. Si queréis afinar más, pulsa **«Más opciones»**.
5. **Desempata en un toque** con **«¿No os decidís?»**: gira la **Ruleta** o haz un **Descarte** por turnos hasta elegir ganador.
6. **O votad entre todos** en **Tinder**: crea una sala y comparte el código, o pasaos un solo móvil si no hay conexión.
7. **Apunta la partida** en **Partidas**, desde la ficha del juego o al salir un *match*. Ahí están también tus estadísticas, los préstamos y los logros.
8. **Anima la noche** en **Utilitarios**: herramientas en **Mesa**, juegos en **Party Games**, y gastos, torneos o votaciones en **Quedadas**. Con **«Jugar con varios móviles»**, comparte el código y cada persona entra desde el suyo.

</details>

### Comandos útiles

| Comando | Propósito |
| :--- | :--- |
| `pnpm typecheck` | TypeScript estricto y `svelte-check` sin avisos |
| `pnpm lint` | ESLint con reglas de arquitectura y fronteras entre módulos |
| `pnpm test` | Tests unitarios, suite RLS en Postgres embebido (PGlite) y velocidad |
| `pnpm --filter @gamebox/core test:speed` | Benchmark `O(n)` del recomendador (2.000 juegos y 6 jugadores) |
| `pnpm build` | Build de producción de paquetes, PWA y `wrangler deploy --dry-run` |
| `pnpm check:bundle` | Falla si el JS inicial supera **60 KB gzip** |

---

## 🗺️ Hoja de ruta

- [x] **Fase 0 — Fundación:** monorepo, auth PKCE, perfiles, amigos, grupos, fantasmas, RLS endurecido, PWA OLED, CI y *keepalive*.
- [x] **Fase 1 — Catálogo y sincronización:** catálogo canónico, cross-play, bibliotecas personales y de grupo, Dexie *offline-first*, proxy autenticado, importadores BGG/Steam/IGDB/CSV y portadas WebP.
- [x] **Fase 2 — Recomendador:** motor explicable puro (`< 5 ms`), metadatos por `age_tier`, interfaz simple/avanzada, ruleta sin sesgo y descarte por turnos.
- [x] **Fase 3 — Salas Tinder:** en vivo con Supabase Realtime, en quedadas de varios días y en un solo móvil sin conexión, con votación de filtros y desempate.
- [x] **Fase 4 — Historial, Elo y logros:** partidas sin conexión e idempotentes, historial real en el recomendador y Tinder, Elo, préstamos, logros declarativos y avisos con Web Push.
- [x] **Fase 5 — Apps nativas:** Android (Capacitor 7 + Kotlin) y escritorio (Tauri v2 + Rust) que encuentran tus juegos instalados, con actualizaciones verificadas desde GitHub Releases.
- [x] **Fase 6 — Utilitarios, party games y quedadas:** siete herramientas de mesa, ocho juegos de fiesta en un móvil o en varios, y gastos, torneos, votaciones, listas y sorteos. Cada pieza se descarga solo al abrirla.
- [x] **Fase 7 — Escáner y música:** alta de juegos con una foto a la estantería, y banda sonora de cada juego con mini-reproductor.

---

## 🎲 Datos de juegos de mesa y créditos

<p>
  <a href="https://boardgamegeek.com">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="packages/ui-web/src/lib/assets/powered-by-bgg-reversed.svg" />
      <img alt="Powered by BGG" src="packages/ui-web/src/lib/assets/powered-by-bgg.svg" height="40" />
    </picture>
  </a>
</p>

Los datos de juegos de mesa proceden de la [XML API2 de BoardGameGeek](https://boardgamegeek.com), bajo licencia **no comercial**. Los logotipos «Powered by BGG» mostrados arriba son los archivos oficiales sin modificar. GameBox no está afiliado ni respaldado por BoardGameGeek.
