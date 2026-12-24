import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { emptyModule, slimAuthPlugin, UNUSED } from '../build/slim-auth.ts';

const AUTH = dirname(createRequire(import.meta.url).resolve('@supabase/auth-js/package.json'));
const client = readFileSync(join(AUTH, 'dist/module/GoTrueClient.js'), 'utf8');

describe('auth without passkeys nor wallets', () => {
  it.each(Object.entries(UNUSED))('gives the library every name it takes from %s', (path, names) => {
    const taken = client.match(new RegExp(`import \\{([^}]+)\\} from '${path}'`))?.[1];
    const wanted = taken?.split(',').map((name) => name.trim()).filter(Boolean);
    expect(wanted?.toSorted()).toEqual([...names].sort());
  });

  it('keeps what signing out needs', () => {
    expect(client).toContain('this.admin.signOut(');
    expect(Object.keys(UNUSED)).not.toContain('./GoTrueAdminApi');
  });

  it('only touches the imports of that library', () => {
    const { resolveId } = slimAuthPlugin();
    const resolve = resolveId as (source: string, importer?: string) => string | null;
    const inside = '/x/node_modules/@supabase/auth-js/dist/module/GoTrueClient.js';
    expect(resolve('./lib/webauthn', inside)).toContain('webauthn');
    expect(resolve('./lib/errors', inside)).toBeNull();
    expect(resolve('./lib/webauthn', '/x/src/main.ts')).toBeNull();
    expect(resolve('./lib/webauthn')).toBeNull();
  });

  it('leaves something that can be built with new', () => {
    expect(emptyModule(['A', 'B'])).toBe('export function A() {}\nexport function B() {}');
  });
});
