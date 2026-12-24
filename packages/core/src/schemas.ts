import { z } from 'zod';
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
export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  // It is shown with an at sign, so people copy it with one.
  .overwrite((name) => name.replace(/^@/, ''))
  .regex(/^[a-z0-9_]{3,24}$/);

/** Keyboards and people put spaces and hyphens into the codes. */
const joinCode = (code: string) => code.replace(/[\s-]/g, '');

/** Alphabet without 0, O, 1 and I, which are easy to confuse when read aloud. */
export const inviteCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .overwrite(joinCode)
  .regex(/^[A-HJ-NP-Z2-9]{10}$/);

export const claimCodeSchema = z
  .string()
  .trim()
  .toLowerCase()
  // A message cuts it in several lines. Hyphens stay: with them it is the id of something else.
  .overwrite((code) => code.replace(/\s/g, ''))
  .regex(/^[0-9a-f]{32}$/);

export const displayNameSchema = z.string().trim().min(1).max(DISPLAY_NAME_MAX);
export const groupNameSchema = z.string().trim().min(GROUP_NAME_MIN).max(GROUP_NAME_MAX);
export const birthYearSchema = z.number().int().min(BIRTH_YEAR_MIN).max(BIRTH_YEAR_MAX);
export const experienceLevelSchema = z.number().int().min(1).max(5);
export const avatarUrlSchema = z
  .url({ protocol: /^https$/ })
  .max(500);

const idSchema = z.uuid();
const timestampSchema = z.iso.datetime({ offset: true });

export const profileSchema = z
  .object({
    id: idSchema,
    auth_user_id: idSchema.nullable(),
    username: usernameSchema,
    display_name: displayNameSchema,
    avatar_url: avatarUrlSchema.nullable(),
    birth_year: birthYearSchema.nullable(),
    experience_level: experienceLevelSchema,
    ui_mode: uiModeSchema,
    theme: themeModeSchema,
    parental_filter_default: z.boolean(),
    is_admin: z.boolean(),
    is_ghost: z.boolean(),
    created_by_profile_id: idSchema.nullable(),
    privacy_default: visibilitySchema,
    created_at: timestampSchema,
    updated_at: timestampSchema,
  })
  .refine((profile) => profile.is_ghost === (profile.auth_user_id === null), {
    message: 'A ghost has no account and a regular profile always has one',
    path: ['is_ghost'],
  });

/** Fields that owners may change. Mirrors the column grants in the migration. */
export const profileUpdateSchema = z.strictObject({
  username: usernameSchema.optional(),
  display_name: displayNameSchema.optional(),
  avatar_url: avatarUrlSchema.nullable().optional(),
  birth_year: birthYearSchema.nullable().optional(),
  experience_level: experienceLevelSchema.optional(),
  ui_mode: uiModeSchema.optional(),
  theme: themeModeSchema.optional(),
  parental_filter_default: z.boolean().optional(),
  privacy_default: visibilitySchema.optional(),
});

export const friendshipSchema = z
  .object({
    id: idSchema,
    requester_id: idSchema,
    addressee_id: idSchema,
    status: friendshipStatusSchema,
    created_at: timestampSchema,
    updated_at: timestampSchema,
  })
  .refine((friendship) => friendship.requester_id !== friendship.addressee_id, {
    message: 'A friendship needs two different people',
    path: ['addressee_id'],
  });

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
  avatar_url: avatarUrlSchema.nullable(),
});

export const connectionSchema = profileCardSchema.extend({
  friendship_id: idSchema,
  status: friendshipStatusSchema,
  is_incoming: z.boolean(),
});

export const groupMemberCardSchema = profileCardSchema.extend({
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
