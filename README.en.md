<div align="center">

[![Español](https://img.shields.io/badge/Idioma-Espa%C3%B1ol-161616?style=flat-square)](README.md) [![English](https://img.shields.io/badge/Language-English-6424E0?style=flat-square&labelColor=161616)](README.en.md)

</div>

<div align="center">

<img src="packages/ui-web/public/icon.svg" alt="GameBox logo" width="88" height="88" />

# GameBox

**Cross-platform, €0, *local-first* organizer for board games, video games, and group game nights.**

Bring your physical shelf and digital library together, stay 100% functional offline, protect group data with real Supabase Row-Level Security (RLS), and know **what to play tonight and why**.

[![Try Web Demo (PWA)](https://img.shields.io/badge/Try_Web_Demo_(PWA)-6424E0?style=for-the-badge)](https://danix29.github.io/GameBox/) [![Latest release](https://img.shields.io/github/v/release/Danix29/GameBox?style=for-the-badge&color=FFC22E&labelColor=1B1F4B)](https://github.com/Danix29/GameBox/releases/latest)

[![CI](https://github.com/Danix29/GameBox/actions/workflows/ci.yml/badge.svg)](https://github.com/Danix29/GameBox/actions/workflows/ci.yml)
![Svelte 5](https://img.shields.io/badge/Svelte_5-Runes-FF3E00?style=flat-square&logo=svelte&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Tailwind CSS v4](https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)
![Supabase RLS](https://img.shields.io/badge/Supabase-Postgres_%2B_RLS-3ECF8E?style=flat-square&logo=supabase&logoColor=white)
![Cloudflare Workers](https://img.shields.io/badge/Cloudflare_Workers-Proxy-F38020?style=flat-square&logo=cloudflare&logoColor=white)
![Local-first](https://img.shields.io/badge/Local--first-Dexie.js-6424E0?style=flat-square)
![Bundle](https://img.shields.io/badge/Initial_JS-~33_KB_gzip-187C43?style=flat-square)
![Cost](https://img.shields.io/badge/Cost-0_EUR-FFC22E?style=flat-square&labelColor=1B1F4B)
[![License: MIT](https://img.shields.io/badge/License-MIT-green?style=flat-square)](LICENSE)

[Why GameBox](#-why-gamebox) · [Demo Gallery](#-demo-gallery) · [Features](#-key-features) · [Architecture](#%EF%B8%8F-monorepo-architecture) · [Local Setup](#-local-setup) · [Credits](#-credits--license)

<br />

<img src="docs/screenshots/recommender-light.png" alt="GameBox recommender in light theme for 4 players: top game cover, affinity score, details, and matching runners-up" width="100%" />

<sub><em>Real desktop demo capture: explainable recommender crossing personal library, group shelves, and friends' copies.</em></sub>

</div>

---

## 🎯 Why GameBox?

Picking a game for the group usually ends the same way: **twenty minutes staring at boxes and scattered lists** only to replay the same safe pick. **GameBox** fixes that around five non-negotiable pillars:

| Pillar | What it means in practice |
| :--- | :--- |
| **€0 forever** | Zero ads, zero paywalls, zero subscriptions—engineered for Supabase and Cloudflare Workers free tiers. |
| **True local-first** | Your library, filters, recommender, and tiebreak roulette open and run **offline** via IndexedDB (Dexie.js) with delta *last-write-wins* sync. |
| **Explainable recommender (< 5 ms)** | No black boxes: every game receives a `0–100` score with exact reasons and warnings in under 5 ms for 2,000 games and 6 players. |
| **Privacy by design** | Postgres + strict RLS across 33 tables, column-level `GRANT SELECT` filtering, `friends / group / private` scopes, zero client-side `service_role`, JSON export, and cascading account deletion. |
| **120 Hz & OLED `#000000`** | **~33 KB gzipped** initial JS bundle (`<= 60 KB` budget), `transform`/`opacity`-only animations, `prefers-reduced-motion`, and zero white flash before first paint. |

---

## 📸 Demo gallery

> *Real PWA captures running with sample data. Illustrated demo covers are original artwork.*

### Light (simple) and `#000000` OLED dark (advanced) themes

| Light, simple mode | OLED `#000000`, advanced mode |
| :---: | :---: |
| <img src="docs/screenshots/library-light.png" alt="GameBox library in light simple mode" width="100%" /> | <img src="docs/screenshots/library-oled.png" alt="GameBox library in pure OLED black advanced mode with filters" width="100%" /> |
| <sub>Covers take center stage like a visual shelf.</sub> | <sub>Pure `#000000` black with platform, copy status, playtime, complexity, and filters visible.</sub> |

### Explore more screens

<details>
<summary><b>🎡 Unbiased tiebreak roulette &amp; turn-based elimination</b></summary>
<br />
<p>When several finalists tie near the top, the <b>"Can't decide?"</b> modal offers offline tiebreakers: an unbiased <b>roulette</b> (rejection sampling over <code>crypto.getRandomValues</code>) or <b>turn-based elimination</b> with undo.</p>
<p align="center">
  <img src="docs/screenshots/tiebreak-roulette.png" alt="GameBox tiebreak roulette displaying the winning pick" width="88%" />
</p>
</details>

<details>
<summary><b>📦 Game detail, expansions, 30-second rules &amp; official BGG badge</b></summary>
<br />
<p>Automatically merges expansions <b>available tonight</b> (excluding <code>wishlist</code>, <code>sold_lost</code>, and <code>lent_out</code>), displays quick rules as plain text (zero <code>{@html}</code>), tutorials, cross-play status, and the official <b>Powered by BGG</b> badge.</p>
<p align="center">
  <img src="docs/screenshots/game-detail.png" alt="Catan detail card showing description, Seafarers expansion, copy management and Powered by BGG" width="88%" />
</p>
</details>

<details>
<summary><b>👥 Friends, groups &amp; claimable ghost profiles</b></summary>
<br />
<p>Create groups with 50-bit invite codes (auto-rotated when a member is removed), bilateral blocks, and <b>ghost profiles</b> for family/friends without accounts—claimable later with single-use hashed codes.</p>
<p align="center">
  <img src="docs/screenshots/groups-social.png" alt="Groups and friends view with invite code and ghost profile" width="88%" />
</p>
</details>

<details>
<summary><b>📱 Mobile PWA in pure OLED black</b></summary>
<br />
<p>Mobile-first layout with full-bleed hero recommendations, automatic system theming, and offline installability.</p>
<p align="center">
  <img src="docs/screenshots/mobile-recommender-oled.png" alt="Mobile recommender in pure OLED black theme" width="320" />
</p>
</details>

<details>
<summary><b>🎲 Tabletop utilities, party games &amp; hangout expenses</b></summary>
<br />
<p>Tabletop tools, eight party games, and shared night-out expenses. Everything runs on a single phone <b>offline without an account</b>, or syncs live with a group.</p>
<p align="center">
  <img src="docs/screenshots/mobile-utilities.png" alt="GameBox tabletop utilities menu" width="30%" />
  <img src="docs/screenshots/mobile-pictionary-oled.png" alt="Pictionary canvas in pure OLED black theme" width="30%" />
  <img src="docs/screenshots/mobile-expenses.png" alt="Shared hangout expenses and fair settlement transfers" width="30%" />
</p>
</details>

> [!TIP]
> All tabletop utilities and party games (**Impostor**, **Taboo**, **Pictionary**, **Charades**, **Who Am I**, **Spy**, **Werewolf**, **Codenames**) work **offline on one phone with no signup required**—just open [danix29.github.io/GameBox](https://danix29.github.io/GameBox/).

---

## ✨ Key features

- **Accounts, privacy & social:** PKCE auth, granular `friends / group / private` scopes, bilateral blocks, shared group shelves, claimable ghost profiles, JSON export (`schema_version: 6`), and cascading deletion.
- **Unified catalog & importers:** 16 platforms (board games, PC, consoles, mobile, emulators), 12 copy states, cross-play matrix, BGG/Steam/IGDB/CSV/JSON/Playnite importers, and WebP covers (`<= 60 KB`).
- **Explainable recommender & Tinder rooms:** deterministic `O(n)` scoring with `age_tier` parental filtering (never exposes `birth_year`), plus secret-vote Realtime Tinder rooms (live, multi-day, or offline pass-the-phone).
- **Play logs, Elo, loans & native apps:** offline idempotent match logging, competitive Elo or casual family views, 29+ achievements, optional RFC 8291 Web Push, **Android (Capacitor 7 + Kotlin)** and **Desktop (Tauri v2 + Rust)** scanners with post-quantum signed updates (**ML-DSA-65, FIPS 204**, one shared vector suite for TypeScript, Rust and Kotlin), shelf photo scanner, and per-game soundtracks.

---

## 🏗️ Monorepo architecture

```mermaid
flowchart LR
  UI["packages/ui-web<br/>(Svelte 5 Runes + PWA + Dexie)"] --> CORE["packages/core<br/>(Pure Domain + Zod)"]
  UI -->|User JWT + RLS| DB[("Supabase<br/>Postgres + Auth + Storage + Realtime")]
  UI -->|Bearer JWT| W["services/worker-proxy<br/>(Cloudflare Worker)"]
  W -->|Secret Bearer| BGG["BGG XML API2"]
  W -->|Secret Keys| EXT["Steam · IGDB · DeepL"]
  A["apps/android<br/>(Capacitor 7 + Kotlin)"] --> UI
  T["apps/desktop-agent<br/>(Tauri v2 + Rust)"] --> UI
  UI -->|Bearer JWT| P["supabase/functions/push-dispatch<br/>(Edge Function)"]
  P --> DB
```

<details>
<summary><b>📚 Technical documentation (in Spanish)</b></summary>
<br />

- [`docs/CONTRACT.md`](docs/CONTRACT.md) — shared module contracts and API boundaries
- [`docs/SCHEMA.md`](docs/SCHEMA.md) — Postgres schema, RLS policies, and migrations `0001..0012`
- [`docs/PHASE_STATUS.md`](docs/PHASE_STATUS.md) — milestone status across Phases 0–7
- [`docs/NATIVE_RELEASES.md`](docs/NATIVE_RELEASES.md) — Android & desktop signed release flow
- [`docs/AUDIT_CHECKLIST.md`](docs/AUDIT_CHECKLIST.md) — security & architecture audit checklist

</details>

---

## 🚀 Local setup

```bash
pnpm install --frozen-lockfile
pnpm typecheck     # strict TypeScript + svelte-check
pnpm lint          # ESLint with architecture boundaries
pnpm test          # unit tests, PGlite RLS suite & speed benchmark
pnpm build         # production build (packages, PWA & worker dry-run)
pnpm check:bundle  # fails if initial JS exceeds 60 KB gzip
```

---

## 🎲 Credits & license

<p>
  <a href="https://boardgamegeek.com">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="packages/ui-web/src/lib/assets/powered-by-bgg-reversed.svg" />
      <img alt="Powered by BGG" src="packages/ui-web/src/lib/assets/powered-by-bgg.svg" height="40" />
    </picture>
  </a>
</p>

Licensed under the **[MIT License](LICENSE)**.
