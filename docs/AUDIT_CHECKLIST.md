# AUDIT CHECKLIST

Lista para el agente auditor (Antigravity). Un fallo **BLOQUEANTE** impide el `PASS`; uno **ALTO** exige corrección o una excepción escrita en `PHASE_STATUS.md`.

## Gate 1: Security & Public Repo Hygiene (BLOQUEANTE)

- [ ] `git ls-files` no contiene `.env*` salvo `.env.example`.
- [ ] El historial está limpio: `git log --all -p | grep -nE "eyJ[A-Za-z0-9_-]{20,}|sb_secret_|service_role.*eyJ|gho_|ghp_|-----BEGIN"` no devuelve secretos.
- [ ] `.gitignore` bloquea `.env*`, `*.jks`, `*.keystore`, `*.pem`, `dist/`, `node_modules/`, `.wrangler/`, `.svelte-kit/`, `*.sqlite*` y `.supabase/`.
- [ ] `SUPABASE_SERVICE_ROLE_KEY` no aparece en código, workflows ni GitHub Secrets (`gh secret list`).
- [ ] El Worker rechaza con `403` los `Origin` fuera de `ALLOWED_ORIGINS` y nunca responde `*`.
- [ ] `wrangler.toml` no contiene secretos.
- [ ] Cero `{@html}`, `innerHTML` y `eval`.
- [ ] El `index.html` del build lleva CSP con `script-src 'self'`.
- [ ] Los workflows declaran `permissions` mínimos.

## Gate 2: Supabase RLS & Data Integrity (BLOQUEANTE)

Comprobar en la migración **y** en la base de datos viva.

- [ ] RLS activo en toda tabla: `select relname, relrowsecurity from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r';`
- [ ] Solo existen `profiles`, `friendships`, `groups` y `group_members` en `public`.
- [ ] `supabase/tests/0001_rls_verify.sql` termina con `RLS_VERIFY_OK` y no deja datos.
- [ ] La persona extraña no ve perfiles, amistades ni grupos ajenos.
- [ ] `private` oculta el perfil a amigos y miembros de grupo.
- [ ] `is_admin` y `auth_user_id` no se pueden modificar desde el cliente.
- [ ] `invite_code` no se puede enumerar; `join_group_by_code` es la única entrada.
- [ ] `claim_ghost_profile` exige un código válido, sin caducar y de un solo uso.
- [ ] `export_my_data` no incluye datos de terceros más allá de la tarjeta mínima.
- [ ] Toda función `SECURITY DEFINER` fija `search_path`, y `anon` solo ejecuta `keepalive`.
- [ ] Sin recursión infinita al leer `group_members`.

Aviso esperado del linter: "SECURITY DEFINER function executable by authenticated". Es intencionado en las RPC de `SCHEMA.md`.

## Gate 3: Architecture & Code Quality (ALTO)

- [ ] `packages/core` solo depende de `zod` y no usa DOM.
- [ ] Svelte 5 Runes en todos los componentes (`runes: true` en el compilador).
- [ ] Cero `any`, `@ts-ignore` y stores de Svelte 4.
- [ ] Los módulos de `src/modules/` no se importan entre sí.
- [ ] Las rutas usan `import()` y generan chunks separados.
- [ ] No hay tablas, RPC ni lógica de las Fases 1-6.

## Gate 4: Performance & UX (ALTO)

- [ ] `pnpm check:bundle` pasa: JS inicial <= 60 KB gzip.
- [ ] Las animaciones y transiciones solo tocan `transform` y `opacity`.
- [ ] `prefers-reduced-motion` respetado.
- [ ] En `oled` el fondo calculado es `rgb(0, 0, 0)`.
- [ ] Recargar con `dark` u `oled` no muestra un destello claro.
- [ ] Usable a 375 px y en escritorio horizontal, con foco de teclado visible.

## Gate 5: CI & Reproducibility (BLOQUEANTE)

- [ ] `pnpm install --frozen-lockfile` en un clon limpio.
- [ ] `pnpm typecheck`, `pnpm test`, `pnpm lint`, `pnpm build` y `pnpm check:bundle` pasan.
- [ ] `ci.yml` en verde en el PR.
- [ ] `supabase-keepalive.yml` válido, cada 4 días, con las claves leídas de GitHub Secrets.

## Resultado

| Gate | Resultado | Evidencia |
|---|---|---|
| 1 | | |
| 2 | | |
| 3 | | |
| 4 | | |
| 5 | | |

Veredicto final: `PASS` o `FAIL`.
