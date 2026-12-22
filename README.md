# GameBox

Local-first, zero-cost organizer for board games, video games and party utilities. Early stage: accounts, friends, groups, an offline-first game library with imports from Steam, BoardGameGeek, IGDB and CSV files, a recommender that explains what to play tonight and why, and Tinder-style rooms to agree on a game live, over several days or on a single phone without connection. The interface is in Spanish.

## Structure

| Path | Content |
|---|---|
| `packages/core` | Pure domain: schemas, visibility, cross-play, library view, recommender, Tinder rooms and file importer |
| `packages/ui-web` | Svelte 5 PWA |
| `services/worker-proxy` | Cloudflare Worker for third-party APIs |
| `supabase` | Postgres migrations and RLS tests |
| `docs` | Contract, schema, audit checklist and phase status |

## Development

Requires Node 22 or later and pnpm 9 or later.

```sh
pnpm install
cp packages/ui-web/.env.example packages/ui-web/.env.local  # then fill it in
pnpm dev
```

The external providers are optional: set `VITE_PROXY_URL` and the Worker secrets listed in `services/worker-proxy/.env.example`.

| Command | Purpose |
|---|---|
| `pnpm typecheck` | Strict TypeScript and Svelte checks |
| `pnpm lint` | ESLint, including module boundaries |
| `pnpm test` | Unit tests, plus the migration and RLS checks on an embedded Postgres |
| `pnpm build` | Production build |
| `pnpm check:bundle` | Fails if the initial JavaScript exceeds 60 KB gzip |

## Board game data

Board game data comes from the [BoardGameGeek](https://boardgamegeek.com) XML API2, under a non-commercial license. GameBox is not affiliated with BoardGameGeek.
