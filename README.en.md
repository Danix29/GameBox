<p align="center"><a href="README.md">🇪🇸 Español</a> · 🇬🇧 <b>English</b></p>

<div align="center">

<img src="packages/ui-web/public/icon.svg" alt="GameBox logo" width="88" height="88" />

# GameBox

**Cross-platform, €0, *local-first* organizer for board games, video games, and group game nights.**<br />
Keep your physical shelf and digital library together, work fully offline, protect group data with real Supabase Row-Level Security (RLS), and figure out **what to play tonight** in seconds.

[![Try Web Demo (PWA)](https://img.shields.io/badge/Try_Web_Demo_(PWA)-6424E0?style=for-the-badge)](https://danix29.github.io/GameBox/) [![Latest release](https://img.shields.io/github/v/release/Danix29/GameBox?style=for-the-badge&color=FFC22E&labelColor=1B1F4B)](https://github.com/Danix29/GameBox/releases/latest)

[![CI](https://github.com/Danix29/GameBox/actions/workflows/ci.yml/badge.svg)](https://github.com/Danix29/GameBox/actions/workflows/ci.yml)
![Svelte 5](https://img.shields.io/badge/Svelte_5-Runes-FF3E00?logo=svelte&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178C6?logo=typescript&logoColor=white)
![Tailwind CSS v4](https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?logo=tailwindcss&logoColor=white)
![Supabase RLS](https://img.shields.io/badge/Supabase-Postgres_%2B_RLS-3ECF8E?logo=supabase&logoColor=white)
![Cloudflare Workers](https://img.shields.io/badge/Cloudflare_Workers-Proxy-F38020?logo=cloudflare&logoColor=white)
![Local-first](https://img.shields.io/badge/Local--first-Dexie.js-6424E0)
![Bundle](https://img.shields.io/badge/Initial_JS-~33_KB_gzip-187C43)
![Cost](https://img.shields.io/badge/Cost-0_EUR-FFC22E?labelColor=1B1F4B)
[![License: MIT](https://img.shields.io/badge/License-MIT-green)](LICENSE)

</div>

---

## Demo gallery

### Light (simple) and `#000000` AMOLED dark (advanced) themes

| Recommender (light) | Library (light) | Library (OLED dark) |
|:---:|:---:|:---:|
| <img src="docs/screenshots/recommender-light.png" alt="Recommender light theme" width="280" /> | <img src="docs/screenshots/library-light.png" alt="Library light theme" width="280" /> | <img src="docs/screenshots/library-oled.png" alt="Library OLED dark theme" width="280" /> |

### Explore more screens

| Tiebreak roulette | Game detail | Groups & social |
|:---:|:---:|:---:|
| <img src="docs/screenshots/tiebreak-roulette.png" alt="Tiebreak roulette" width="280" /> | <img src="docs/screenshots/game-detail.png" alt="Game detail" width="280" /> | <img src="docs/screenshots/groups-social.png" alt="Groups and social" width="280" /> |

### Mobile utilities

| Recommender (mobile) | Party utilities | Pictionary (mobile) | Shared expenses |
|:---:|:---:|:---:|:---:|
| <img src="docs/screenshots/mobile-recommender-oled.png" alt="Mobile recommender" width="180" /> | <img src="docs/screenshots/mobile-utilities.png" alt="Mobile utilities" width="180" /> | <img src="docs/screenshots/mobile-pictionary-oled.png" alt="Mobile Pictionary" width="180" /> | <img src="docs/screenshots/mobile-expenses.png" alt="Mobile expenses" width="180" /> |

---

## Key features

- **Unified catalog & sync:** tracks physical board games and video games across 16 platforms with offline-first storage via Dexie.js.
- **Smart recommender & tiebreak roulette:** pick what to play based on player count, duration, mood, and group ratings.
- **Tinder-style voting rooms:** private Supabase Realtime rooms where only database triggers broadcast updates with zero leaked payloads.
- **Live party games & utilities:** server-dealt secret roles, collaborative Pictionary, turn timers, scorekeepers, and group expense splitting.
- **Lightweight performance:** ~33 KB gzipped initial JS bundle built with Svelte 5 Runes, Tailwind CSS v4, and strict TypeScript.
- **Multi-platform delivery:** Web PWA on GitHub Pages (`https://danix29.github.io/GameBox/`), plus Android and desktop builds via CI workflows.

---

## Monorepo architecture

```mermaid
flowchart TB
    Web["packages/ui-web<br/>Svelte 5 + Tailwind v4 PWA"] --> Core["packages/core<br/>Domain logic & party engines"]
    Web --> Local["Dexie.js (IndexedDB)<br/>Offline-first store"]
    Web -. sync .-> Supa["Supabase Postgres + RLS<br/>Private Realtime rooms"]
    Web -. metadata .-> Worker["Cloudflare Worker Proxy"]
```

### Documentation (in Spanish)
- [`docs/CONTRACT.md`](docs/CONTRACT.md) · [`docs/SCHEMA.md`](docs/SCHEMA.md) · [`docs/PHASE_STATUS.md`](docs/PHASE_STATUS.md) · [`docs/NATIVE_RELEASES.md`](docs/NATIVE_RELEASES.md) · [`docs/AUDIT_CHECKLIST.md`](docs/AUDIT_CHECKLIST.md)

---

## Local setup

```bash
pnpm install
pnpm dev      # Run web app locally
pnpm test     # Run unit tests
pnpm build    # Build all packages
```

## Credits & license

Board game metadata support powered by BoardGameGeek:

<img src="packages/ui-web/src/lib/assets/powered-by-bgg.svg" alt="Powered by BGG" width="160" />

Licensed under the [MIT License](LICENSE).
