<script lang="ts">
  import type { BuiltinSlug } from '@gamebox/core/constants';
  import { BUILTIN_PARTY_GAMES, builtinSlugOf } from '@gamebox/core/party/games';
  import { isTierAllowed } from '@gamebox/core/party/packs';
  import { maxImpostors } from '@gamebox/core/party/secret-round';
  import { PACK_TIERS, PARTY_RULES, type PackCard } from '@gamebox/core/party/types';
  import type { Seat } from '@gamebox/core/table/seats';
  import type { Snippet } from 'svelte';
  import Chip from '../../lib/components/Chip.svelte';
  import Switch from '../../lib/components/Switch.svelte';
  import { toUserMessage } from '../../lib/errors.ts';
  import { toolboxHash } from '../../lib/toolbox-view.ts';
  import {
    fitTeams,
    listPacksFor,
    maxTeams,
    MINUTES,
    problemOf,
    SECONDS,
    SKIPS,
    TIER_LABELS,
    TURNS,
    withinReach,
    type Choices,
    type Company,
  } from './choices.ts';
  import { loadCards } from './deck.ts';
  import { packs } from './packs.svelte.ts';
  import TeamPicker from './TeamPicker.svelte';

  const {
    game,
    players,
    choices: saved,
    company,
    busy = false,
    error = '',
    children,
    onchange,
    onstart,
  }: {
    game: BuiltinSlug;
    players: readonly Seat[];
    choices: Choices;
    company: Company;
    busy?: boolean;
    error?: string;
    /** Who plays: names to type, or the people of the room. */
    children: Snippet;
    onchange: (choices: Choices) => void;
    onstart: (cards: readonly PackCard[], choices: Choices) => void;
  } = $props();

  const rules = $derived(BUILTIN_PARTY_GAMES.find((sheet) => builtinSlugOf(sheet) === game)?.quick_rules_md ?? '');
  const usesTeams = $derived(PARTY_RULES[game].usesTeams);
  const hasTurns = $derived(usesTeams && game !== 'codenames');
  const isSecret = $derived(game === 'impostor' || game === 'espia');
  const max = $derived(maxTeams(game, players.length));
  const allowed = $derived(withinReach(saved, company));
  const teams = $derived(
    usesTeams ? fitTeams(allowed.teams, players.map(({ id }) => id), Math.min(max, Math.max(2, allowed.teams.length))) : [],
  );
  const choices = $derived<Choices>({ ...allowed, teams });
  const options = $derived(listPacksFor(packs.rows ?? [], game, choices.tier, company));

  let cards = $state.raw<readonly PackCard[] | null>(null);
  let loadError = $state('');
  $effect(() => {
    const rows = packs.rows;
    if (rows === null) return;
    let isCurrent = true;
    loadCards(game, { ...saved }, rows, company).then(
      (loaded) => {
        if (isCurrent) [cards, loadError] = [loaded, ''];
      },
      (reason: unknown) => {
        if (isCurrent) loadError = toUserMessage(reason);
      },
    );
    return () => (isCurrent = false);
  });
  const problem = $derived(cards ? problemOf(game, players, teams, cards) : '');
  const change = (patch: Partial<Choices>) => onchange({ ...choices, ...patch });
</script>

{#snippet group<T>(label: string, values: readonly (readonly [T, string])[], value: T, pick: (value: T) => void)}
  <div role="group" aria-label={label}>
    <h3 class="mb-2 text-base">{label}</h3>
    <div class="flex flex-wrap gap-2">
      {#each values as [option, text] (text)}<Chip pressed={value === option} onclick={() => pick(option)}>{text}</Chip>{/each}
    </div>
  </div>
{/snippet}

<p class="mb-5 max-w-prose text-lg">{rules}</p>

<div class="grid gap-4 lg:grid-cols-2 lg:items-start">
  <section class="panel grid gap-6" aria-label="Quién juega">
    {@render children()}
    {#if usesTeams && players.length >= PARTY_RULES[game].minPlayers}
      <TeamPicker
        {players}
        {teams}
        {max}
        hasSpymaster={game === 'codenames'}
        onchange={(next, count) => change({ teams: fitTeams(next, players.map(({ id }) => id), count) })}
      />
    {/if}
  </section>

  <section class="panel grid gap-6" aria-label="Con qué palabras">
    {@render group(
      'Para quién',
      PACK_TIERS.filter((tier) => isTierAllowed(tier, company)).map((tier) => [tier, TIER_LABELS[tier]] as const),
      choices.tier,
      (tier) => change({ tier, packId: null }),
    )}
    {#if !isTierAllowed('adult', company)}
      <p class="hint -mt-4">
        {company.parentalFilter
          ? 'Con el filtro parental puesto no hay packs para adultos.'
          : 'Juega gente menor de 18: no hay packs para adultos.'}
      </p>
    {/if}
    <div class="grid gap-3">
      <label class="field">
        Pack de {game === 'hombres_lobo' ? 'frases del narrador' : 'palabras'}
        <select
          class="input"
          value={choices.packId ?? ''}
          onchange={(event) => change({ packId: event.currentTarget.value || null })}
        >
          <option value="">El de GameBox</option>
          {#each options as pack (pack.id)}<option value={pack.id}>{pack.title}{pack.owner_name ? `, de ${pack.owner_name}` : ''}</option>{/each}
        </select>
      </label>
      <a class="btn btn-quiet justify-self-start" href={toolboxHash({ name: 'packs', game })}>Crear o importar packs</a>
    </div>

    {#if isSecret}
      {@render group('Minutos para hablar', MINUTES.map((value) => [value, String(value)] as const), choices.minutes, (minutes) => change({ minutes }))}
    {/if}
    {#if game === 'impostor'}
      {#if maxImpostors(players.length) > 1}
        {@render group('Impostores', [[1, 'Uno'], [2, 'Dos']] as const, choices.impostors, (impostors) => change({ impostors }))}
      {/if}
      <Switch label="Dar una pista al impostor" hint="Para que pueda disimular mejor." checked={choices.showsHint} onchange={(showsHint) => change({ showsHint })} />
    {/if}
    {#if hasTurns}
      {@render group('Segundos por turno', SECONDS.map((value) => [value, String(value)] as const), choices.seconds, (seconds) => change({ seconds }))}
      {@render group('Rondas', TURNS.map((value) => [value, String(value)] as const), choices.rounds, (rounds) => change({ rounds }))}
      {@render group('Palabras que se pueden pasar', SKIPS, choices.maxSkips, (maxSkips) => change({ maxSkips }))}
    {/if}
  </section>
</div>

<div class="mt-5 grid justify-items-start gap-3">
  {#if problem || loadError || error}<p class={problem ? '' : 'text-danger'} role={problem ? 'status' : 'alert'}>{problem || loadError || error}</p>{/if}
  <button
    type="button"
    class="btn min-h-14 w-full text-lg sm:w-auto sm:px-10"
    disabled={cards === null || problem !== '' || busy}
    onclick={() => cards && onstart(cards, choices)}
  >
    Empezar
  </button>
</div>
