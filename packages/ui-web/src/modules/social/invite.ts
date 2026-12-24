import { inviteCodeSchema } from '@gamebox/core';
import { webLink } from '../../lib/web-link.ts';

const PARAM = 'codigo';

/** Opens the section with the code already typed. Joining still takes a tap. */
export const groupInvite = (code: string): string => webLink(`#/grupos?${PARAM}=${code}`);

/** The code that an invitation link brings. Empty when there is none or it cannot be one. */
export const invitedTo = (hash: string): string =>
  inviteCodeSchema.safeParse(new URLSearchParams(hash.split('?')[1] ?? '').get(PARAM)).data ?? '';
