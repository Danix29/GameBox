import * as api from './api.ts';

export interface Person {
  id: string;
  name: string;
  isGhost: boolean;
}

export interface Circle {
  /** Friends and people from my groups, each once, by name. */
  people: Person[];
  groups: { id: string; name: string; memberIds: string[] }[];
}

/** Everyone I can play with. */
export async function loadCircle(myId: string): Promise<Circle> {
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
  return {
    people: [...people.values()].sort((a, b) => a.name.localeCompare(b.name, 'es')),
    groups: groups.map(({ id, name }, index) => ({
      id,
      name,
      memberIds: members[index]?.map((member) => member.id) ?? [],
    })),
  };
}

export const loadPeople = async (myId: string): Promise<Person[]> =>
  (await loadCircle(myId)).people;
