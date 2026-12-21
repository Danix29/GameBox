import type { Visibility } from './constants.ts';

export interface ViewerRelation {
  isOwner: boolean;
  isFriend: boolean;
  sharesGroup: boolean;
  isBlocked: boolean;
}

/** Client-side mirror of `public.can_view_resource`, for local data. The database decides. */
export function canView(visibility: Visibility, relation: ViewerRelation): boolean {
  if (relation.isOwner) return true;
  if (relation.isBlocked) return false;
  switch (visibility) {
    case 'private':
      return false;
    case 'friends':
      return relation.isFriend;
    case 'group':
      return relation.sharesGroup;
  }
}
