import * as api from '../../lib/api.ts';

export interface Person {
  id: string;
  name: string;
  isGhost: boolean;
}

/** Friends and people from my groups, each once, by name. */
export async function loadPeople(myId: string): Promise<Person[]> {
  const [connections, groups] = await Promise.all([api.listConnections(), api.listGroups()]);
  const members = await Promise.all(groups.map((group) => api.listGroupMembers(group.id)));
  const people = new Map<string, Person>();
  for (const friend of connections) {
    if (friend.status !== 'accepted') continue;
    people.set(friend.id, { id: friend.id, name: friend.display_name, isGhost: false });
  }
  for (const member of members.flat()) {
    if (member.id === myId || people.has(member.id)) continue;
    people.set(member.id, { id: member.id, name: member.display_name, isGhost: member.is_ghost });
  }
  return [...people.values()].sort((a, b) => a.name.localeCompare(b.name, 'es'));
}
