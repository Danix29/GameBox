<script lang="ts">
  import Icon from '../../lib/components/Icon.svelte';
  import { WHEEL_COLORS } from '../../lib/tiebreak.ts';
  import type { OnlineRoom } from './room.svelte.ts';

  const {
    room,
    onremove,
  }: { room: OnlineRoom; onremove?: (id: string, name: string) => void } = $props();

  const view = $derived(room.view);
  const total = $derived(room.deck.length);
  const votedBy = $derived(
    new Map(room.progress?.people.map(({ participant_id, voted_count }) => [participant_id, voted_count])),
  );
</script>

<ul class="grid gap-2" aria-label="Participantes">
  {#each view?.participants ?? [] as person, seat (person.id)}
    <li class="flex min-w-0 items-center gap-3">
      <span class="token" style:color={WHEEL_COLORS[seat % WHEEL_COLORS.length]?.face}>
        <Icon name="meeple" size={30} />
        {#if room.present.includes(person.id)}<span class="dot"></span>{/if}
      </span>
      <div class="min-w-0 flex-1">
        <p class="truncate font-semibold">
          {person.name}{person.id === view?.my_participant_id ? ' (tú)' : ''}
        </p>
        <p class="hint">
          {#if person.profile_id === null}
            Sin cuenta, no vota
          {:else if room.status === 'swiping' && total > 0}
            {Math.min(total, votedBy.get(person.id) ?? 0)} de {total} cartas
          {:else}
            {room.present.includes(person.id) ? 'Aquí ahora' : 'No está mirando'}
          {/if}
        </p>
      </div>
      {#if onremove && view?.is_host && !person.is_host && person.profile_id !== null}
        <button type="button" class="btn btn-quiet px-3" aria-label="Sacar a {person.name}" onclick={() => onremove(person.id, person.name)}>
          <Icon name="close" size={14} />
        </button>
      {/if}
    </li>
  {/each}
</ul>

<style>
  .token {
    position: relative;
    flex: none;
  }

  .dot {
    position: absolute;
    right: -0.125rem;
    bottom: 0;
    width: 0.75rem;
    height: 0.75rem;
    border: 2px solid var(--surface);
    border-radius: 50%;
    background: var(--green);
  }
</style>
