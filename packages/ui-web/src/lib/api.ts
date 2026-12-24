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
import type { Session } from '@supabase/auth-js';
import * as z from 'zod/mini';
import { clearLocalData, networkFirst, readSnapshot } from './cache.ts';
import { forgetBrief } from './brief.ts';
import { UserError } from './errors.ts';
import { deleteAllCovers } from './library-api.ts';
import { check, rpc, supabase, unwrap } from './supabase.ts';
import { webLink } from './web-link.ts';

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
      emailRedirectTo: webLink(),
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
  await clearLocalData();
  if (error) throw error;
}

const myProfileSchema = z.array(profileSchema).check(z.length(1));

export async function getMyProfile(): Promise<Profile> {
  const rows = await networkFirst('profile', myProfileSchema, () => rpc('get_my_profile'));
  const [profile] = rows;
  if (!profile) throw new UserError('Tu cuenta no tiene perfil. Vuelve a registrarte.');
  return profile;
}

/** Last known profile, to open the app at once and without connection. */
export const getStoredProfile = async (): Promise<Profile | null> =>
  (await readSnapshot('profile', myProfileSchema))?.[0] ?? null;

export async function updateProfile(id: string, patch: ProfileUpdate): Promise<void> {
  await unwrap(supabase().rest.from('profiles').update(profileUpdateSchema.parse(patch)).eq('id', id));
}

export const exportMyData = () => rpc('export_my_data');

export async function deleteMyAccount(profileId: string): Promise<void> {
  // Storage files do not cascade with the account, and afterwards nobody could remove them.
  await deleteAllCovers(profileId);
  await rpc('delete_my_account');
  // The account no longer exists, so a server-side sign-out error is expected.
  await signOut().catch(() => undefined);
}

/** What was read a moment ago about people and groups is no longer true. */
const changing = <T>(change: PromiseLike<T>): Promise<T> => Promise.resolve(change).finally(forgetBrief);

// Friends -------------------------------------------------------------------

export const listConnections = () =>
  networkFirst('connections', z.array(connectionSchema), () => rpc('list_my_connections'));

export async function requestFriendship(username: string): Promise<'pending' | 'accepted'> {
  const found = z.array(profileCardSchema)
  .parse(await rpc('find_profile_by_username', { lookup_username: checkUsername(username) }));
  const [target] = found;
  if (!target) throw new UserError('No encontramos a nadie con ese nombre de usuario.');
  return z.enum(['pending', 'accepted'])
  .parse(await rpc('request_friendship', { target_profile_id: target.id }));
}

export const acceptFriendship = (id: string) => changing(rpc('accept_friendship', { friendship_id: id }));
export const blockProfile = (id: string) => changing(rpc('block_profile', { target_profile_id: id }));
export const removeFriendship = (id: string) =>
  changing(unwrap(supabase().rest.from('friendships').delete().eq('id', id)));

// Groups --------------------------------------------------------------------

export const listGroups = () =>
  networkFirst('groups', z.array(groupSchema), () =>
    unwrap(supabase().rest.from('groups').select('*').order('created_at')),
  );

export const listGroupMembers = (groupId: string) =>
  networkFirst(`members:${groupId}`, z.array(groupMemberCardSchema), () =>
    rpc('list_group_members', { target_group_id: groupId }),
  );

export const createGroup = (name: string) =>
  changing(rpc('create_group', {
    group_name: check(
      groupNameSchema,
      name,
      'El nombre del grupo debe tener entre 2 y 60 caracteres.',
    ),
  }));

export const joinGroup = (code: string) =>
  changing(rpc('join_group_by_code', {
    code: check(
      inviteCodeSchema,
      code,
      'El código tiene 10 letras y números. Revisa que esté completo.',
    ),
  }));

export const deleteGroup = (id: string) => changing(unwrap(supabase().rest.from('groups').delete().eq('id', id)));

export const removeGroupMember = (groupId: string, profileId: string) =>
  changing(unwrap(
    supabase().rest.from('group_members').delete().eq('group_id', groupId).eq('profile_id', profileId),
  ));

// Ghost profiles ------------------------------------------------------------

export const createGhost = (name: string, groupId: string) =>
  changing(rpc('create_ghost_profile', {
    ghost_display_name: checkDisplayName(name),
    target_group_id: groupId,
  }));

export const deleteGhost = (id: string) =>
  changing(unwrap(supabase().rest.from('profiles').delete().eq('id', id)));

export const createClaimCode = async (ghostId: string) =>
  claimCodeSchema.parse(await rpc('create_ghost_claim_code', { ghost_id: ghostId }));

export const claimGhost = (code: string) =>
  changing(rpc('claim_ghost_profile', {
    claim_code: check(claimCodeSchema, code, 'El código tiene 32 caracteres. Cópialo entero.'),
  }));
