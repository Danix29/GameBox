<script lang="ts">
  import { BORROW_NOTES_MAX, isLendable, isOpenBorrow, type LibraryItem } from '@gamebox/core';
  import { Action } from '../../lib/action.svelte.ts';
  import { activity } from '../../lib/activity.svelte.ts';
  import { librarySync } from '../../lib/library-sync.svelte.ts';
  import { requestBorrow } from '../../lib/plays-api.ts';

  const { item }: { item: LibraryItem } = $props();

  const today = new Date();
  const minDate = new Date(today.getTime() - today.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);

  let isAsking = $state(false);
  let dueDate = $state('');
  let notes = $state('');
  const asking = new Action();

  $effect(() => activity.connect());

  const isAsked = $derived(
    activity.loans?.some(
      (loan) => loan.library_item_id === item.id && !loan.is_lender && isOpenBorrow(loan),
    ) ?? false,
  );

  const ask = (event: SubmitEvent) => {
    event.preventDefault();
    return asking.run(async () => {
      await requestBorrow(item.id, dueDate || null, notes.trim() || null);
      await librarySync.request();
      isAsking = false;
    });
  };
</script>

{#if isAsked}
  <p role="status">
    Ya lo has pedido.
    <a class="font-semibold underline underline-offset-4" href="#/partidas?ver=prestamos">Ver cómo va</a>
  </p>
{:else if !isLendable(item)}
  <p class="hint">{item.status === 'lent_out' ? 'Ahora mismo está prestado.' : 'Esta copia no se puede prestar.'}</p>
{:else if isAsking}
  <form class="grid max-w-md gap-3" onsubmit={ask}>
    <label class="field">
      Hasta cuándo
      <input class="input" type="date" min={minDate} bind:value={dueDate} />
      <span class="hint">Si lo dejas vacío, lo habláis.</span>
    </label>
    <label class="field">
      Mensaje
      <input class="input" bind:value={notes} maxlength={BORROW_NOTES_MAX} autocomplete="off" />
    </label>
    {#if asking.error}<p class="text-danger" role="alert">{asking.error}</p>{/if}
    <div class="flex flex-wrap gap-3">
      <button class="btn" disabled={asking.busy}>Enviar petición</button>
      <button type="button" class="btn btn-quiet" onclick={() => (isAsking = false)}>Cancelar</button>
    </div>
  </form>
{:else}
  <button type="button" class="btn justify-self-start" onclick={() => (isAsking = true)}>Pedir prestado</button>
{/if}
