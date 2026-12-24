import * as z from 'zod/mini';

const idSchema = z.string().check(z.minLength(1), z.maxLength(40));
export const WEREWOLF_ROLES = ['wolf', 'villager', 'seer', 'guard', 'witch'] as const;
export const CODENAMES_COLORS = ['red', 'blue', 'neutral', 'assassin'] as const;
export const CODENAMES_TEAMS = ['red', 'blue'] as const;
export type WerewolfRole = (typeof WEREWOLF_ROLES)[number];
export type CodenamesColor = (typeof CODENAMES_COLORS)[number];
export type CodenamesTeam = (typeof CODENAMES_TEAMS)[number];

const werewolfRoleSchema = z.enum(WEREWOLF_ROLES);
export const codenamesKeySchema = z.array(z.enum(CODENAMES_COLORS)).check(z.length(25));

/** What only one person may know. deal_table_round() writes the same shapes. */
export const secretSchema = z.union([
  z.object({ game: z.literal('impostor'), role: z.literal('impostor'), hint: z.nullable(z.string()) }),
  z.object({ game: z.literal('impostor'), role: z.literal('crew'), word: z.string() }),
  z.object({ game: z.literal('espia'), role: z.literal('spy') }),
  z.object({
    game: z.literal('espia'),
    role: z.literal('guest'),
    place: z.string(),
    job: z.nullable(z.string()),
  }),
  z.object({ game: z.literal('hombres_lobo'), role: werewolfRoleSchema, partners: z.array(idSchema) }),
  z.object({
    game: z.literal('hombres_lobo'),
    role: z.literal('narrator'),
    roles: z.record(idSchema, werewolfRoleSchema),
  }),
  /** Who the others are. My own name is what I have to guess. */
  z.object({ game: z.literal('quien_soy'), others: z.record(idSchema, z.string()) }),
  z.object({
    game: z.literal('codenames'),
    role: z.literal('spymaster'),
    team: z.enum(CODENAMES_TEAMS),
    key: codenamesKeySchema,
  }),
  z.object({ game: z.literal('codenames'), role: z.literal('agent'), team: z.enum(CODENAMES_TEAMS) }),
]);
export type Secret = z.infer<typeof secretSchema>;
