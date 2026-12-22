<script lang="ts">
  import { evaluateAchievements, type Achievement } from '@gamebox/core';
  import { activity } from '../../lib/activity.svelte.ts';
  import Chip from '../../lib/components/Chip.svelte';
  import ConfirmDialog from '../../lib/components/ConfirmDialog.svelte';
  import Icon from '../../lib/components/Icon.svelte';
  import Medal from '../../lib/components/Medal.svelte';
  import { librarySync } from '../../lib/library-sync.svelte.ts';
  import { deleteAchievement } from '../../lib/plays-api.ts';
  import { TIER_LABELS } from './rules.ts';

  const FILTERS = [
    { id: 'all', label: 'Todos' },
    { id: 'board', label: 'Juegos de mesa' },
    { id: 'video', label: 'Videojuegos' },
    { id: 'game', label: 'Por juego' },
  ] as const;
  type FilterId = (typeof FILTERS)[number]['id'];

  let filter = $state<FilterId>('all');
  let isBuilding = $state(false);
  let deleting = $state.raw<Achievement | null>(null);

  const day = new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short', year: 'numeric' });
  const wonAt = $derived(
    new Map(activity.unlocked.map(({ achievement_id, unlocked_at }) => [achievement_id, unlocked_at])),
  );
  const { progress } = $derived(
    evaluateAchievements(
      activity.achievements.map(({ id, rule_json, metrics }) => ({ id, rule: rule_json, metrics })),
      { metrics: activity.metrics, unlockedIds: new Set(wonAt.keys()) },
    ),
  );
  const matches = ({ scope, game_kind }: Achievement): boolean => {
    if (filter === 'all') return true;
    if (filter === 'game') return scope === 'game_specific';
    return scope === filter || (scope === 'game_specific' && game_kind === filter);
  };
  /** Won first, then the closest ones. */
  const shown = $derived(
    activity.achievements
      .filter(matches)
      .toSorted(
        (a, b) =>
          Number(wonAt.has(b.id)) - Number(wonAt.has(a.id)) ||
          (progress.get(b.id)?.percent ?? 100) - (progress.get(a.id)?.percent ?? 100) ||
          a.title.localeCompare(b.title, 'es'),
      ),
  );
  const won = $derived(shown.filter(({ id }) => wonAt.has(id)).length);
  const about = ({ game_title, group_name }: Achievement) =>
    [game_title, group_name && `en ${group_name}`].filter(Boolean).join(' ');

  async function remove() {
    if (!deleting) return;
    await deleteAchievement(deleting.id);
    await librarySync.request();
  }
</script>

<div class="mb-4 flex flex-wrap items-center justify-between gap-3">
  <div class="flex flex-wrap gap-2" role="group" aria-label="Qué logros">
    {#each FILTERS as { id, label } (id)}
      <Chip pressed={filter === id} onclick={() => (filter = id)}>{label}</Chip>
    {/each}
  </div>
  <button type="button" class="btn btn-quiet" onclick={() => (isBuilding = true)}>
    <Icon name="plus" size={14} />Crear un logro
  </button>
</div>

{#if activity.achievements.length === 0}
  <p class="text-muted" role="status">Los logros aparecerán la primera vez que haya conexión.</p>
{:else}
  <p class="hint mb-3" role="status">{won} de {shown.length} conseguidos</p>
  <ul class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
    {#each shown as achievement (achievement.id)}
      <li class="panel flex gap-3.5">
        <Medal icon={achievement.icon} tier={achievement.tier} isLocked={!wonAt.has(achievement.id)} />
        <div class="grid min-w-0 flex-1 content-start gap-1">
          <h3 class="break-words">{achievement.title}</h3>
          <p class="text-sm break-words">{achievement.description}</p>
          <p class="hint">{[TIER_LABELS[achievement.tier], about(achievement)].filter(Boolean).join(', ')}</p>
          {#if wonAt.has(achievement.id)}
            <p class="hint font-semibold">Conseguido el {day.format(new Date(wonAt.get(achievement.id) ?? 0))}</p>
          {:else}
            <div class="flex items-center gap-2">
              <progress max="100" value={progress.get(achievement.id)?.percent ?? 0} aria-label="Progreso de {achievement.title}"></progress>
              <span class="hint tabular-nums">
                {progress.get(achievement.id)?.current ?? 0} de {progress.get(achievement.id)?.target ?? 0}
              </span>
            </div>
          {/if}
          {#if achievement.is_mine && !achievement.is_builtin}
            <button
              type="button"
              class="min-h-10 w-fit cursor-pointer text-sm font-semibold underline underline-offset-4"
              onclick={() => (deleting = achievement)}
            >
              Borrar<span class="sr-only"> {achievement.title}</span>
            </button>
          {/if}
        </div>
      </li>
    {/each}
  </ul>
{/if}

{#if isBuilding}
  {#await import('./AchievementBuilder.svelte') then { default: AchievementBuilder }}
    <AchievementBuilder onclose={() => (isBuilding = false)} />
  {/await}
{/if}
{#if deleting}
  <ConfirmDialog
    title="Borrar «{deleting.title}»"
    body="Lo perderán también quienes ya lo hayan conseguido."
    confirmLabel="Borrar logro"
    onconfirm={remove}
    onclose={() => (deleting = null)}
  />
{/if}

<style>
  progress {
    flex: 1;
    min-width: 0;
    height: 0.625rem;
    overflow: hidden;
    border: 0;
    border-radius: 0.25rem;
    background: color-mix(in srgb, var(--data) 22%, var(--surface));
    appearance: none;
  }

  progress::-webkit-progress-bar {
    background: none;
  }

  progress::-webkit-progress-value {
    border-radius: 0 0.25rem 0.25rem 0;
    background: var(--data);
  }

  progress::-moz-progress-bar {
    background: var(--data);
  }
</style>
