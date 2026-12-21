import {
  claimCodeSchema,
  connectionSchema,
  displayNameSchema,
  groupMemberCardSchema,
  groupNameSchema,
  groupSchema,
  inviteCodeSchema,
  profileCardSchema,
  profileSchema,
  profileUpdateSchema,
  usernameSchema,
  type Profile,
  type ProfileUpdate,
} from '@gamebox/core';
import { createClient, type Session } from '@supabase/supabase-js';
import { z } from 'zod';
import { AUTH_STORAGE_KEY } from './auth-storage.ts';
import { clearCache, networkFirst } from './cache.ts';
import { UserError } from './errors.ts';

// Zod compiles validators with `new Function`, which our CSP forbids.
z.config({ jitless: true });

const configSchema = z.object({
  VITE_SUPABASE_URL: z.url(),
  VITE_SUPABASE_ANON_KEY: z.string().min(1),
});

function connect() {
  const config = configSchema.safeParse(import.meta.env);
  if (!config.success) {
    throw new UserError('Falta configurar Supabase. Copia .env.example a .env.local y complétalo.');
  }
  return createClient(config.data.VITE_SUPABASE_URL, config.data.VITE_SUPABASE_ANON_KEY, {
    // PKCE returns ?code=, which does not clash with the hash router.
    auth: { flowType: 'pkce', storageKey: AUTH_STORAGE_KEY },
    // Built-in retries wait several seconds; offline we want the local copy right away.
    db: { retry: false },
  });
}

let client: ReturnType<typeof connect> | undefined;
const supabase = () => (client ??= connect());

interface Result {
  data: unknown;
  error: unknown;
}

async function unwrap(request: PromiseLike<Result>): Promise<unknown> {
  const { data, error } = await request;
  if (error) throw error;
  return data;
}

const rpc = (name: string, args?: Record<string, unknown>) => unwrap(supabase().rpc(name, args));

function check<T>(schema: z.ZodType<T>, value: unknown, message: string): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new UserError(message);
  return result.data;
}

const USERNAME_HELP = 'El usuario debe tener entre 3 y 24 letras minúsculas, números o guiones bajos.';
const NAME_HELP = 'El nombre debe tener entre 1 y 40 caracteres.';

export const checkUsername = (value: string) => check(usernameSchema, value, USERNAME_HELP);
export const checkDisplayName = (value: string) => check(displayNameSchema, value, NAME_HELP);

// Account -------------------------------------------------------------------

export async function getSession(): Promise<Session | null> {
  const { data, error } = await supabase().auth.getSession();
  if (error) throw error;
  return data.session;
}

/** The callback must not await other client calls: Supabase holds a lock while it runs. */
export function onSessionChange(callback: (signedIn: boolean) => void): void {
  supabase().auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_IN') callback(true);
    if (event === 'SIGNED_OUT') callback(false);
  });
}

export async function signUp(input: {
  email: string;
  password: string;
  username: string;
  displayName: string;
}): Promise<{ needsConfirmation: boolean }> {
  const { data, error } = await supabase().auth.signUp({
    email: input.email,
    password: input.password,
    options: {
      emailRedirectTo: location.origin,
      data: {
        username: checkUsername(input.username),
        display_name: checkDisplayName(input.displayName),
      },
    },
  });
  if (error) throw error;
  return { needsConfirmation: data.session === null };
}

export async function signIn(email: string, password: string): Promise<void> {
  await unwrap(supabase().auth.signInWithPassword({ email, password }));
}

export async function signOut(): Promise<void> {
  const { error } = await supabase().auth.signOut({ scope: 'local' });
  await clearCache();
  if (error) throw error;
}

export async function getMyProfile(): Promise<Profile> {
  const rows = await networkFirst('profile', z.array(profileSchema).length(1), () =>
    rpc('get_my_profile'),
  );
  const [profile] = rows;
  if (!profile) throw new UserError('Tu cuenta no tiene perfil. Vuelve a registrarte.');
  return profile;
}

export async function updateProfile(id: string, patch: ProfileUpdate): Promise<void> {
  await unwrap(supabase().from('profiles').update(profileUpdateSchema.parse(patch)).eq('id', id));
}

export const exportMyData = () => rpc('export_my_data');

export async function deleteMyAccount(): Promise<void> {
  await rpc('delete_my_account');
  // The account no longer exists, so a server-side sign-out error is expected.
  await signOut().catch(() => undefined);
}

// Friends -------------------------------------------------------------------

export const listConnections = () =>
  networkFirst('connections', z.array(connectionSchema), () => rpc('list_my_connections'));

export async function requestFriendship(username: string): Promise<'pending' | 'accepted'> {
  const found = z
    .array(profileCardSchema)
    .parse(await rpc('find_profile_by_username', { lookup_username: checkUsername(username) }));
  const [target] = found;
  if (!target) throw new UserError('No encontramos a nadie con ese nombre de usuario.');
  return z
    .enum(['pending', 'accepted'])
    .parse(await rpc('request_friendship', { target_profile_id: target.id }));
}

export const acceptFriendship = (id: string) => rpc('accept_friendship', { friendship_id: id });
export const blockProfile = (id: string) => rpc('block_profile', { target_profile_id: id });
export const removeFriendship = (id: string) =>
  unwrap(supabase().from('friendships').delete().eq('id', id));

// Groups --------------------------------------------------------------------

export const listGroups = () =>
  networkFirst('groups', z.array(groupSchema), () =>
    unwrap(supabase().from('groups').select('*').order('created_at')),
  );

export const listGroupMembers = (groupId: string) =>
  networkFirst(`members:${groupId}`, z.array(groupMemberCardSchema), () =>
    rpc('list_group_members', { target_group_id: groupId }),
  );

export const createGroup = (name: string) =>
  rpc('create_group', {
    group_name: check(
      groupNameSchema,
      name,
      'El nombre del grupo debe tener entre 2 y 60 caracteres.',
    ),
  });

export const joinGroup = (code: string) =>
  rpc('join_group_by_code', {
    code: check(
      inviteCodeSchema,
      code,
      'El código tiene 10 letras y números. Revisa que esté completo.',
    ),
  });

export const deleteGroup = (id: string) => unwrap(supabase().from('groups').delete().eq('id', id));

export const removeGroupMember = (groupId: string, profileId: string) =>
  unwrap(
    supabase().from('group_members').delete().eq('group_id', groupId).eq('profile_id', profileId),
  );

// Ghost profiles ------------------------------------------------------------

export const createGhost = (name: string, groupId: string) =>
  rpc('create_ghost_profile', {
    ghost_display_name: checkDisplayName(name),
    target_group_id: groupId,
  });

export const deleteGhost = (id: string) =>
  unwrap(supabase().from('profiles').delete().eq('id', id));

export const createClaimCode = async (ghostId: string) =>
  claimCodeSchema.parse(await rpc('create_ghost_claim_code', { ghost_id: ghostId }));

export const claimGhost = (code: string) =>
  rpc('claim_ghost_profile', {
    claim_code: check(claimCodeSchema, code, 'El código tiene 32 caracteres. Cópialo entero.'),
  });
