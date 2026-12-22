<script lang="ts">
  import { majorityNeeded, type TinderFilterProposal } from '@gamebox/core';
  import { Action } from '../../lib/action.svelte.ts';
  import { describePatch } from './filters.ts';
  import type { OnlineRoom } from './room.svelte.ts';

  const { room }: { room: OnlineRoom } = $props();

  const action = new Action();
  const proposals = $derived(room.view?.proposals ?? []);
  const needed = $derived(majorityNeeded(room.voters));
  const share = (count: number) => Math.min(1, count / needed);

  const authorOf = ({ proposer_profile_id }: TinderFilterProposal) =>
    room.view?.participants.find(({ profile_id }) => profile_id === proposer_profile_id)?.name ??
    'Alguien';

  const vote = (id: string, approve: boolean) =>
    void action.run(() => room.voteProposal(id, approve));
</script>

{#each proposals as proposal (proposal.id)}
  <section class="proposal" aria-label="Cambio de filtro propuesto por {authorOf(proposal)}">
    <div>
      <p class="text-sm">{authorOf(proposal)} propone</p>
      <p class="font-display text-lg leading-snug font-semibold">
        {describePatch(proposal.proposed_patch).join(', ')}
      </p>
    </div>
    <div
      class="track"
      role="progressbar"
      aria-label="Votos a favor"
      aria-valuemin="0"
      aria-valuemax={needed}
      aria-valuenow={proposal.approve_count}
      aria-valuetext="{proposal.approve_count} de {needed} votos a favor"
    >
      <span class="bar" style:transform="scaleX({share(proposal.approve_count)})"></span>
    </div>
    <p class="text-sm">
      {proposal.approve_count} a favor y {proposal.reject_count} en contra. Hacen falta {needed}.
    </p>
    <div class="flex flex-wrap gap-3">
      <button
        type="button"
        class="btn [--face:var(--green)]"
        aria-pressed={proposal.my_vote === true}
        disabled={action.busy || proposal.my_vote === true}
        onclick={() => vote(proposal.id, true)}
      >
        A favor
      </button>
      <button
        type="button"
        class="btn btn-danger"
        aria-pressed={proposal.my_vote === false}
        disabled={action.busy || proposal.my_vote === false}
        onclick={() => vote(proposal.id, false)}
      >
        En contra
      </button>
    </div>
  </section>
{/each}
{#if action.error}<p class="text-danger" role="alert">{action.error}</p>{/if}

<style>
  .proposal {
    display: grid;
    gap: 0.625rem;
    padding: 1rem;
    border: 3px solid var(--yellow);
    border-radius: 1.25rem;
    background: var(--surface);
    animation: arrive 260ms cubic-bezier(0.2, 0.9, 0.3, 1.2);
  }

  .track {
    height: 0.75rem;
    overflow: hidden;
    border-radius: 999px;
    background: var(--line);
  }

  .bar {
    display: block;
    height: 100%;
    background: var(--green);
    transform-origin: 0 50%;
    transition: transform 240ms ease-out;
  }

  @keyframes arrive {
    from {
      opacity: 0;
      transform: translateY(-0.75rem);
    }
  }
</style>
