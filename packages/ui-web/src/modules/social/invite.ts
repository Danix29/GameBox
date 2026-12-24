import { inviteCodeSchema, usernameSchema } from '@gamebox/core';
import { webLink } from '../../lib/web-link.ts';

const PARAM = 'codigo';
const FRIEND = 'amigo';

/** Opens the section with the code already typed. Joining still takes a tap. */
export const groupInvite = (code: string): string => webLink(`#/grupos?${PARAM}=${code}`);

/** The code that an invitation link brings. Empty when there is none or it cannot be one. */
export const invitedTo = (hash: string): string =>
  inviteCodeSchema.safeParse(new URLSearchParams(hash.split('?')[1] ?? '').get(PARAM)).data ?? '';

/** Opens the section with the user already typed. Asking still takes a tap. */
export const friendInvite = (username: string): string => webLink(`#/grupos?${FRIEND}=${username}`);

/** The user that a link brings. Empty when there is none or it cannot be one. */
export const invitedBy = (hash: string): string =>
  usernameSchema.safeParse(new URLSearchParams(hash.split('?')[1] ?? '').get(FRIEND)).data ?? '';
