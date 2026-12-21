import { describe, expect, it } from 'vitest';
import { canView, VISIBILITIES, type ViewerRelation } from '../src/index.ts';

const stranger: ViewerRelation = {
  isOwner: false,
  isFriend: false,
  sharesGroup: false,
  isBlocked: false,
};

describe('canView', () => {
  it('always lets the owner in and keeps strangers out', () => {
    for (const visibility of VISIBILITIES) {
      expect(canView(visibility, { ...stranger, isOwner: true })).toBe(true);
      expect(canView(visibility, stranger)).toBe(false);
    }
  });
  it('private overrides friendship and shared groups', () => {
    expect(canView('private', { ...stranger, isFriend: true, sharesGroup: true })).toBe(false);
  });
  it('friends and group do not imply each other', () => {
    expect(canView('friends', { ...stranger, isFriend: true })).toBe(true);
    expect(canView('friends', { ...stranger, sharesGroup: true })).toBe(false);
    expect(canView('group', { ...stranger, sharesGroup: true })).toBe(true);
    expect(canView('group', { ...stranger, isFriend: true })).toBe(false);
  });
  it('a block overrides every relationship', () => {
    const blocked = { ...stranger, isFriend: true, sharesGroup: true, isBlocked: true };
    expect(canView('friends', blocked)).toBe(false);
    expect(canView('group', blocked)).toBe(false);
  });
});
