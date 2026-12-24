<script lang="ts">
  import Fold from '../../lib/components/Fold.svelte';
  import type { RecommenderFilters } from '@gamebox/core';
  import { untrack } from 'svelte';
  import { Action } from '../../lib/action.svelte.ts';
  import AdvancedFilters from '../../lib/components/AdvancedFilters.svelte';
  import Modal from '../../lib/components/Modal.svelte';
  import MoodFilters from '../../lib/components/MoodFilters.svelte';
  import Switch from '../../lib/components/Switch.svelte';
  import { describePatch, diffFilters } from './filters.ts';
  import type { OnlineRoom } from './room.svelte.ts';

  const {
    room,
    filters,
    onclose,
  }: { room: OnlineRoom; filters: RecommenderFilters; onclose: () => void } = $props();

  const action = new Action();
  let draft = $state.raw(untrack(() => filters));
  // Against what the room has now, which may have changed while this was open.
  const patch = $derived(diffFilters(filters, draft));
  const changes = $derived(describePatch(patch));
  const canTurnParentalOff = $derived(!room.view?.has_minor || room.view.is_host);

  const change = (next: Partial<RecommenderFilters>) => (draft = { ...draft, ...next });

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (await action.run(() => room.propose(patch))) onclose();
  }
</script>

<Modal title="Proponer un cambio" {onclose}>
  <form class="grid gap-5" onsubmit={submit}>
    <p class="text-muted">Se aplica cuando lo apruebe más de la mitad de la sala.</p>
    <MoodFilters filters={draft} onfilter={change} />
    <Switch
      label="Filtro parental"
      hint={canTurnParentalOff
        ? 'Quita los juegos para mayores de 16.'
        : 'Juega alguien menor de 16: solo puede proponer quitarlo quien creó la sala.'}
      checked={draft.parentalFilter ?? false}
      onchange={(parentalFilter) => {
        if (parentalFilter || canTurnParentalOff) change({ parentalFilter });
      }}
    />
    <Fold label="Más filtros" summaryClass="btn btn-quiet w-fit">
      <div class="mt-3"><AdvancedFilters filters={draft} onfilter={change} /></div>
    </Fold>
    <p role="status">
      {changes.length > 0 ? `Propones: ${changes.join(', ')}.` : 'Cambia algún filtro para proponerlo.'}
    </p>
    {#if action.error}<p class="text-danger" role="alert">{action.error}</p>{/if}
    <button class="btn justify-self-start" disabled={changes.length === 0 || action.busy}>Proponer</button>
  </form>
</Modal>
