import * as z from 'zod/mini';
import {
  BIRTH_YEAR_MAX,
  BIRTH_YEAR_MIN,
  DISPLAY_NAME_MAX,
  FRIENDSHIP_STATUSES,
  GROUP_NAME_MAX,
  GROUP_NAME_MIN,
  GROUP_ROLES,
  THEME_MODES,
  UI_MODES,
  VISIBILITIES,
} from './constants.ts';

export const visibilitySchema = z.enum(VISIBILITIES);
export const themeModeSchema = z.enum(THEME_MODES);
export const uiModeSchema = z.enum(UI_MODES);
export const friendshipStatusSchema = z.enum(FRIENDSHIP_STATUSES);
export const groupRoleSchema = z.enum(GROUP_ROLES);

/** Normalizes user input before validating, so "  Ana_9 " becomes "ana_9". */
export const usernameSchema = z.string().check(
  z.trim(),
  z.toLowerCase(),
  // It is shown with an at sign, so people copy it with one.
  z.overwrite((name) => name.replace(/^@/, '')),
  z.regex(/^[a-z0-9_]{3,24}$/),
);

/** Keyboards and people put spaces and hyphens into the codes. */
const joinCode = (code: string) => code.replace(/[\s-]/g, '');

/** Alphabet without 0, O, 1 and I, which are easy to confuse when read aloud. */
export const inviteCodeSchema = z.string().check(
  z.trim(),
  z.toUpperCase(),
  z.overwrite(joinCode),
  z.regex(/^[A-HJ-NP-Z2-9]{10}$/),
);

export const claimCodeSchema = z.string().check(
  z.trim(),
  z.toLowerCase(),
  // A message cuts it in several lines. Hyphens stay: with them it is the id of something else.
  z.overwrite((code) => code.replace(/\s/g, '')),
  z.regex(/^[0-9a-f]{32}$/),
);

export const displayNameSchema = z.string().check(z.trim(), z.minLength(1), z.maxLength(DISPLAY_NAME_MAX));
export const groupNameSchema = z.string().check(z.trim(), z.minLength(GROUP_NAME_MIN), z.maxLength(GROUP_NAME_MAX));
export const birthYearSchema = z.int().check(z.gte(BIRTH_YEAR_MIN), z.lte(BIRTH_YEAR_MAX));
export const experienceLevelSchema = z.int().check(z.gte(1), z.lte(5));
export const avatarUrlSchema = z.url({ protocol: /^https$/ }).check(z.maxLength(500));

const idSchema = z.uuid();
const timestampSchema = z.iso.datetime({ offset: true });

export const profileSchema = z.object({
  id: idSchema,
  auth_user_id: z.nullable(idSchema),
  username: usernameSchema,
  display_name: displayNameSchema,
  avatar_url: z.nullable(avatarUrlSchema),
  birth_year: z.nullable(birthYearSchema),
  experience_level: experienceLevelSchema,
  ui_mode: uiModeSchema,
  theme: themeModeSchema,
  parental_filter_default: z.boolean(),
  is_admin: z.boolean(),
  is_ghost: z.boolean(),
  created_by_profile_id: z.nullable(idSchema),
  privacy_default: visibilitySchema,
  created_at: timestampSchema,
  updated_at: timestampSchema,
}).check(z.refine((profile) => profile.is_ghost === (profile.auth_user_id === null), {
  message: 'A ghost has no account and a regular profile always has one',
  path: ['is_ghost'],
}));

/** Fields that owners may change. Mirrors the column grants in the migration. */
export const profileUpdateSchema = z.strictObject({
  username: z.optional(usernameSchema),
  display_name: z.optional(displayNameSchema),
  avatar_url: z.optional(z.nullable(avatarUrlSchema)),
  birth_year: z.optional(z.nullable(birthYearSchema)),
  experience_level: z.optional(experienceLevelSchema),
  ui_mode: z.optional(uiModeSchema),
  theme: z.optional(themeModeSchema),
  parental_filter_default: z.optional(z.boolean()),
  privacy_default: z.optional(visibilitySchema),
});

export const friendshipSchema = z.object({
  id: idSchema,
  requester_id: idSchema,
  addressee_id: idSchema,
  status: friendshipStatusSchema,
  created_at: timestampSchema,
  updated_at: timestampSchema,
}).check(z.refine((friendship) => friendship.requester_id !== friendship.addressee_id, {
  message: 'A friendship needs two different people',
  path: ['addressee_id'],
}));

export const groupSchema = z.object({
  id: idSchema,
  name: groupNameSchema,
  invite_code: inviteCodeSchema,
  owner_id: idSchema,
  created_at: timestampSchema,
  updated_at: timestampSchema,
});

export const groupMemberSchema = z.object({
  group_id: idSchema,
  profile_id: idSchema,
  role: groupRoleSchema,
  joined_at: timestampSchema,
});

/** Minimal identity that other people may see. */
export const profileCardSchema = z.object({
  id: idSchema,
  username: usernameSchema,
  display_name: displayNameSchema,
  avatar_url: z.nullable(avatarUrlSchema),
});

export const connectionSchema = z.extend(profileCardSchema, {
  friendship_id: idSchema,
  status: friendshipStatusSchema,
  is_incoming: z.boolean(),
});

export const groupMemberCardSchema = z.extend(profileCardSchema, {
  is_ghost: z.boolean(),
  role: groupRoleSchema,
  is_my_ghost: z.boolean(),
});

export type Profile = z.infer<typeof profileSchema>;
export type ProfileUpdate = z.infer<typeof profileUpdateSchema>;
export type Friendship = z.infer<typeof friendshipSchema>;
export type Group = z.infer<typeof groupSchema>;
export type GroupMember = z.infer<typeof groupMemberSchema>;
export type ProfileCard = z.infer<typeof profileCardSchema>;
export type Connection = z.infer<typeof connectionSchema>;
export type GroupMemberCard = z.infer<typeof groupMemberCardSchema>;
