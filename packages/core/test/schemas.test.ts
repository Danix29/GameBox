import { describe, expect, it } from 'vitest';
import {
  avatarUrlSchema,
  birthYearSchema,
  claimCodeSchema,
  friendshipSchema,
  groupMemberSchema,
  groupNameSchema,
  groupSchema,
  inviteCodeSchema,
  isThemeMode,
  isUiMode,
  profileSchema,
  profileUpdateSchema,
  usernameSchema,
  type Profile,
} from '../src/index.ts';

const ID_A = '3f0c5a52-6a53-4c39-9a7f-0d8f0f4b1a01';
const ID_B = '3f0c5a52-6a53-4c39-9a7f-0d8f0f4b1a02';
const NOW = '2026-12-21T19:00:00.123456+00:00';

const profile: Profile = {
  id: ID_A,
  auth_user_id: ID_B,
  username: 'ana_9',
  display_name: 'Ana',
  avatar_url: null,
  birth_year: 1990,
  experience_level: 3,
  ui_mode: 'simple',
  theme: 'light',
  parental_filter_default: false,
  is_admin: false,
  is_ghost: false,
  created_by_profile_id: null,
  privacy_default: 'friends',
  created_at: NOW,
  updated_at: NOW,
};

describe('usernameSchema', () => {
  it.each(['abc', 'a_1', 'x'.repeat(24)])('accepts %s', (value) => {
    expect(usernameSchema.parse(value)).toBe(value);
  });
  it('normalizes case and surrounding spaces', () => {
    expect(usernameSchema.parse('  Ana_9 ')).toBe('ana_9');
    expect(usernameSchema.parse(' @Ana_9')).toBe('ana_9');
    expect(usernameSchema.safeParse('@@ana').success).toBe(false);
  });
  it.each(['', 'ab', 'x'.repeat(25), 'con espacio', 'ñandu', 'a-b-c', 'abc\n1', '<b>'])(
    'rejects %j',
    (value) => {
      expect(usernameSchema.safeParse(value).success).toBe(false);
    },
  );
});

describe('inviteCodeSchema', () => {
  it('normalizes a pasted code', () => {
    expect(inviteCodeSchema.parse(' abcdefgh23 ')).toBe('ABCDEFGH23');
    expect(inviteCodeSchema.parse('abcde-fgh 23')).toBe('ABCDEFGH23');
  });
  it.each(['ABCDEFGH2', 'ABCDEFGH234', 'ABCDEFGH20', 'ABCDEFGHO2', 'ABCDEFGHI2', 'ABCDEFGH12'])(
    'rejects %s',
    (value) => {
      expect(inviteCodeSchema.safeParse(value).success).toBe(false);
    },
  );
});

describe('claimCodeSchema', () => {
  it('accepts 32 hex characters only', () => {
    expect(claimCodeSchema.parse('AB'.repeat(16))).toBe('ab'.repeat(16));
    expect(claimCodeSchema.parse(`${'ab'.repeat(8)}\n${'ab'.repeat(8)}`)).toBe('ab'.repeat(16));
    expect(claimCodeSchema.safeParse(ID_A).success).toBe(false);
  });
});

describe('profileSchema', () => {
  it('accepts a row as Postgres returns it', () => {
    expect(profileSchema.parse(profile)).toEqual(profile);
  });
  it('accepts a ghost without account', () => {
    const ghost = { ...profile, auth_user_id: null, is_ghost: true, created_by_profile_id: ID_B };
    expect(profileSchema.safeParse(ghost).success).toBe(true);
  });
  it.each([
    { is_ghost: true },
    { auth_user_id: null },
    { experience_level: 0 },
    { experience_level: 6 },
    { theme: 'sepia' },
    { privacy_default: 'public' },
    { username: 'NO VALE' },
  ])('rejects %j', (override) => {
    expect(profileSchema.safeParse({ ...profile, ...override }).success).toBe(false);
  });
});

describe('profileUpdateSchema', () => {
  it('accepts a partial change', () => {
    expect(profileUpdateSchema.parse({ theme: 'oled' })).toEqual({ theme: 'oled' });
  });
  it.each([{ is_admin: true }, { auth_user_id: ID_A }, { is_ghost: true }, { id: ID_B }])(
    'rejects protected field %j',
    (value) => {
      expect(profileUpdateSchema.safeParse(value).success).toBe(false);
    },
  );
});

describe('field limits', () => {
  it('bounds the birth year', () => {
    expect([1919, 1920, 2025, 2026, 1990.5].map((y) => birthYearSchema.safeParse(y).success)).toEqual(
      [false, true, true, false, false],
    );
  });
  it('bounds the group name after trimming', () => {
    expect(groupNameSchema.safeParse(' a ').success).toBe(false);
    expect(groupNameSchema.parse(' Los martes ')).toBe('Los martes');
    expect(groupNameSchema.safeParse('x'.repeat(61)).success).toBe(false);
  });
  it('only allows https avatars', () => {
    expect(avatarUrlSchema.safeParse('https://example.com/a.png').success).toBe(true);
    expect(avatarUrlSchema.safeParse('http://example.com/a.png').success).toBe(false);
    expect(avatarUrlSchema.safeParse('javascript:alert(1)').success).toBe(false);
  });
});

describe('social schemas', () => {
  const friendship = {
    id: ID_A,
    requester_id: ID_A,
    addressee_id: ID_B,
    status: 'pending',
    created_at: NOW,
    updated_at: NOW,
  };
  it('rejects a friendship with oneself', () => {
    expect(friendshipSchema.safeParse(friendship).success).toBe(true);
    expect(friendshipSchema.safeParse({ ...friendship, addressee_id: ID_A }).success).toBe(false);
  });
  it('validates groups and members', () => {
    const group = {
      id: ID_A,
      name: 'Mesa',
      invite_code: 'ABCDEFGH23',
      owner_id: ID_B,
      created_at: NOW,
      updated_at: NOW,
    };
    expect(groupSchema.safeParse(group).success).toBe(true);
    const member = { group_id: ID_A, profile_id: ID_B, role: 'member', joined_at: NOW };
    expect(groupMemberSchema.safeParse(member).success).toBe(true);
    expect(groupMemberSchema.safeParse({ ...member, role: 'root' }).success).toBe(false);
  });
});

describe('preference guards', () => {
  it('recognizes known values only', () => {
    expect(isThemeMode('oled')).toBe(true);
    expect(isThemeMode('OLED')).toBe(false);
    expect(isThemeMode(null)).toBe(false);
    expect(isUiMode('advanced')).toBe(true);
    expect(isUiMode('expert')).toBe(false);
  });
});
