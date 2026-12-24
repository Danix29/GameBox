<script lang="ts">
  import { ACHIEVEMENT_TIERS, compareNames, RULE_CHILDREN_MAX, type AchievementMetric } from '@gamebox/core';
  import { Action } from '../../lib/action.svelte.ts';
  import { loadGroups } from '../../lib/people.ts';
  import Chip from '../../lib/components/Chip.svelte';
  import Icon from '../../lib/components/Icon.svelte';
  import Medal from '../../lib/components/Medal.svelte';
  import Modal from '../../lib/components/Modal.svelte';
  import { options } from '../../lib/labels.ts';
  import { librarySync } from '../../lib/library-sync.svelte.ts';
  import { library } from '../../lib/library.svelte.ts';
  import { createAchievement, evaluateAchievements } from '../../lib/plays-api.ts';
  import {
    describeRule,
    metricsFor,
    OPERATOR_LABELS,
    TIER_LABELS,
    toAchievementInput,
    type AchievementDraft,
    type Condition,
  } from './rules.ts';

  const ICONS = ['🏆', '🎯', '🔥', '🐉', '🏝️', '🧠', '⚔️', '🚀', '👻', '🎻', '🍕', '🐸'];

  const { onclose }: { onclose: () => void } = $props();

  let draft = $state<AchievementDraft>({
    title: '',
    icon: '🏆',
    tier: 'bronze',
    gameId: '',
    groupId: '',
    match: 'all',
    conditions: [],
  });
  let groups = $state.raw<readonly { id: string; name: string }[]>([]);
  const saving = new Action();

  const games = $derived(
    [...library.catalog.games.values()]
      .filter(({ parent_game_id }) => parent_game_id === null)
      .sort((a, b) => compareNames(a.title, b.title)),
  );
  const metrics = $derived(options(metricsFor(draft) as Record<AchievementMetric, string>));

  loadGroups().then(
    (list) => (groups = list),
    (error: unknown) => console.warn('No groups to choose from', error),
  );

  function addCondition() {
    const [first] = metrics;
    if (!first) return;
    draft.conditions.push({ key: crypto.randomUUID(), metric: first[0], op: '>=', value: 5 });
  }

  /** What was being measured may make no sense for the new game or group. */
  function onTarget() {
    const allowed = metricsFor(draft);
    draft.conditions = draft.conditions.filter(({ metric }: Condition) => metric in allowed);
    if (draft.conditions.length === 0) addCondition();
  }

  const save = async (event: SubmitEvent) => {
    event.preventDefault();
    const isSaved = await saving.run(async () => {
      await createAchievement(toAchievementInput($state.snapshot(draft) as AchievementDraft));
      // Matches already played count too.
      const unlocked = await evaluateAchievements();
      await librarySync.request();
      librarySync.unlocked = [...librarySync.unlocked, ...unlocked];
    });
    if (isSaved) onclose();
  };
</script>

<Modal title="Crear un logro" {onclose}>
  <form class="grid gap-5" onsubmit={save}>
    <div class="flex items-end gap-4">
      <Medal icon={draft.icon} tier={draft.tier} />
      <label class="field flex-1">
        Nombre
        <input class="input" bind:value={draft.title} maxlength="60" autocomplete="off" required />
      </label>
    </div>
    <fieldset>
      <legend class="mb-2 font-semibold">Dibujo</legend>
      <div class="flex flex-wrap gap-2">
        {#each ICONS as icon (icon)}
          <Chip pressed={draft.icon === icon} onclick={() => (draft.icon = icon)}>{icon}</Chip>
        {/each}
      </div>
    </fieldset>
    <fieldset>
      <legend class="mb-2 font-semibold">Medalla</legend>
      <div class="flex flex-wrap gap-2">
        {#each ACHIEVEMENT_TIERS as tier (tier)}
          <Chip pressed={draft.tier === tier} onclick={() => (draft.tier = tier)}>{TIER_LABELS[tier]}</Chip>
        {/each}
      </div>
    </fieldset>
    <div class="grid gap-4 sm:grid-cols-2">
      <label class="field">
        De qué juego
        <select class="input" bind:value={draft.gameId} onchange={onTarget}>
          <option value="">Cualquiera</option>
          {#each games as { id, title } (id)}<option value={id}>{title}</option>{/each}
        </select>
      </label>
      <label class="field">
        Para qué grupo
        <select class="input" bind:value={draft.groupId} onchange={onTarget}>
          <option value="">Solo para mí</option>
          {#each groups as { id, name } (id)}<option value={id}>{name}</option>{/each}
        </select>
        <span class="hint">En un grupo lo puede ganar todo el mundo, con partidas del grupo.</span>
      </label>
    </div>

    {#if metrics.length === 0}
      <p class="hint">Elige un juego o un grupo para poner las condiciones.</p>
    {:else}
      <fieldset class="grid gap-3">
        <legend class="mb-2 font-semibold">Cómo se consigue</legend>
        {#if draft.conditions.length > 1}
          <div class="flex flex-wrap gap-2">
            <Chip pressed={draft.match === 'all'} onclick={() => (draft.match = 'all')}>Cumplir todo</Chip>
            <Chip pressed={draft.match === 'any'} onclick={() => (draft.match = 'any')}>Basta con una</Chip>
          </div>
        {/if}
        {#each draft.conditions as condition, index (condition.key)}
          <div class="condition" role="group" aria-label="Condición {index + 1}">
            <select class="input" aria-label="Qué se cuenta" bind:value={condition.metric}>
              {#each metrics as [metric, label] (metric)}<option value={metric}>{label}</option>{/each}
            </select>
            <select class="input" aria-label="Comparación" bind:value={condition.op}>
              {#each options(OPERATOR_LABELS) as [op, label] (op)}<option value={op}>{label}</option>{/each}
            </select>
            <input class="input" aria-label="Cantidad" type="number" min="0" max="999999" step="1" bind:value={condition.value} required />
            <button
              type="button"
              class="btn btn-quiet px-3"
              aria-label="Quitar la condición {index + 1}"
              disabled={draft.conditions.length === 1}
              onclick={() => draft.conditions.splice(index, 1)}
            >
              <Icon name="close" size={14} />
            </button>
          </div>
        {/each}
        {#if draft.conditions.length < RULE_CHILDREN_MAX}
          <button type="button" class="btn btn-quiet justify-self-start" onclick={addCondition}>
            <Icon name="plus" size={14} />Otra condición
          </button>
        {/if}
        <p class="hint" role="status">{describeRule(draft)}</p>
      </fieldset>
    {/if}

    {#if saving.error}<p class="text-danger" role="alert">{saving.error}</p>{/if}
    <button class="btn justify-self-start" disabled={saving.busy || metrics.length === 0}>Crear logro</button>
  </form>
</Modal>

<style>
  .condition {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 4.75rem auto;
    gap: 0.5rem;
  }

  .condition > :first-child {
    grid-column: 1 / -1;
  }

  @media (min-width: 640px) {
    .condition {
      grid-template-columns: minmax(0, 1fr) 9.5rem 6rem auto;
    }

    .condition > :first-child {
      grid-column: auto;
    }
  }
</style>
