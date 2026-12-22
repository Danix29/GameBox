import { personKey, type PersonRef } from '@gamebox/core/hangouts/expenses';
import { listGroupMembers } from '../../lib/api.ts';
import { DEVICE_SCOPE } from '../../lib/db.ts';
import { readNames } from '../../lib/names.ts';

/** Two people with the same guest name would be the same one in the accounts. */
export const uniquePeople = (people: readonly PersonRef[]): PersonRef[] => [
  ...new Map(people.map((person) => [personKey(person), person])).values(),
];

export const guest = (name: string): PersonRef => ({ profile_id: null, name: name.trim().slice(0, 40) });

/** Who may take part: the people of the group, or whoever was last at this table. */
export async function loadCrowd(scope: string, me: PersonRef): Promise<PersonRef[]> {
  if (scope === DEVICE_SCOPE) {
    const names = (await readNames()).map(guest).filter(({ name }) => name !== '');
    return uniquePeople(me.profile_id === null ? names : [guest(me.name), ...names]);
  }
  const members = await listGroupMembers(scope);
  return uniquePeople([me, ...members.map(({ id, display_name }) => ({ profile_id: id, name: display_name.slice(0, 40) }))]);
}
