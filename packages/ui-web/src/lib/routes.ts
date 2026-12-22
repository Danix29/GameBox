import type { Component } from 'svelte';
import type { IconName } from './icons.ts';

export interface Route {
  path: string;
  label: string;
  /** For the phone tab bar when the label does not fit. */
  shortLabel?: string;
  icon: IconName;
  /** Background and text of the section color. */
  color: string;
  ink: string;
  requiresAccount: boolean;
  load: () => Promise<{ default: Component }>;
}

const WHITE = '#ffffff';
const NAVY = '#1b1f4b';

export const HOME: Route = {
  path: '/biblioteca',
  label: 'Biblioteca',
  icon: 'shelf',
  color: 'var(--red)',
  ink: WHITE,
  requiresAccount: false,
  load: () => import('../modules/catalog/LibraryPage.svelte'),
};

export const SECTIONS: readonly Route[] = [
  HOME,
  {
    path: '/recomendador',
    label: 'Recomendador',
    shortLabel: 'Elegir',
    icon: 'die',
    color: 'var(--yellow)',
    ink: NAVY,
    requiresAccount: false,
    load: () => import('../modules/recommender/RecommenderPage.svelte'),
  },
  {
    path: '/tinder',
    label: 'Tinder',
    icon: 'cards',
    color: 'var(--purple)',
    ink: WHITE,
    requiresAccount: false,
    load: () => import('../modules/tinder/TinderPage.svelte'),
  },
  {
    path: '/partidas',
    label: 'Partidas',
    icon: 'trophy',
    color: 'var(--orange)',
    ink: WHITE,
    requiresAccount: false,
    load: () => import('../modules/stats/StatsPage.svelte'),
  },
  {
    path: '/grupos',
    label: 'Grupos',
    icon: 'people',
    color: 'var(--green)',
    ink: WHITE,
    requiresAccount: true,
    load: () => import('../modules/social/SocialPage.svelte'),
  },
  {
    path: '/utilitarios',
    label: 'Utilitarios',
    icon: 'hourglass',
    color: 'var(--blue)',
    ink: WHITE,
    requiresAccount: false,
    load: () => import('../modules/utilities/UtilitiesPage.svelte'),
  },
];

export const ACCOUNT: Route = {
  path: '/perfil',
  label: 'Perfil',
  icon: 'meeple',
  color: 'var(--surface)',
  ink: 'var(--ink)',
  requiresAccount: true,
  load: () => import('../modules/account/ProfilePage.svelte'),
};

export const DEVICES: Route = {
  path: '/dispositivos',
  label: 'Dispositivos',
  icon: 'shelf',
  color: 'var(--surface)',
  ink: 'var(--ink)',
  requiresAccount: false,
  load: () => import('../modules/devices/DevicesPage.svelte'),
};

const ALL = [...SECTIONS, ACCOUNT, DEVICES];

/** Hash routing works on any static host and inside a native shell without rewrites. */
export function matchRoute(hash: string): Route {
  const path = hash.replace(/^#/, '').split('?')[0]?.replace(/\/+$/, '');
  return ALL.find((route) => route.path === path) ?? HOME;
}
